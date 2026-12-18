from datetime import date, timedelta
from pathlib import Path
import os
import tempfile
import unittest
from urllib.parse import urlsplit,parse_qs,urlencode
from unittest.mock import patch,Mock
import httpx
from fastapi.testclient import TestClient

from app.api import create_app
from app.alpaca_auth import AlpacaSession
from app.schwab_auth import SchwabSession,DEFAULT
from app.keyfile import key_path
from app.catalog import Catalog
from app.domain import Request
from app.providers import Demo,bar,midnight
from app.worker import run_one
from app.storage import DataService
from app.locations import resolve_data
from tests.test_schwab import mock


class WaveTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        env=patch.dict(os.environ,{"XDG_CONFIG_HOME":tmp.name+"/config",
                             "XDG_DATA_HOME":tmp.name+"/local"},clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.cat=Catalog(self.root/'Volna-v1.3.1/server/data')
        self.store=DataService(self.cat)

    def req(self,f,source='demo',start='2025-03-03',end='2025-03-03'):
        return Request(kind='bars',symbol='SPY',source=source,frame=f,start=start,end=end)

    def load(self,req,adapter):
        jid=self.cat.submit(req)
        run_one(self.cat,{req.source:adapter})
        result=self.cat.jobs(jid)[0]
        self.assertEqual(result['state'],'done',result)
        return result

    def test_reuse_and_counts(self):
        adapter=Mock(wraps=Demo())
        for frame,n in [('1m',390),('5m',78),('15m',26),('1h',7),('4h',2),('1m',390)]:
            with self.subTest(frame=frame):
                job=self.load(self.req(frame),adapter)
                self.assertEqual(job['output_count'],n)
        self.assertEqual(adapter.fetch.call_count,1)
        self.assertEqual(job['fetched'],0)
        self.assertEqual(job['local_days'],1)

    def test_middle_only_missing(self):
        agent=Mock(wraps=Demo())
        self.load(self.req("1m"),agent)
        self.load(self.req("1m",start="2025-03-05",end="2025-03-05"),agent)
        agent.reset_mock()
        job=self.load(self.req("15m",end="2025-03-05"),agent)
        self.assertEqual((job['output_count'],job['local_days']),(78,2))
        agent.fetch.assert_called_once()
        part=agent.fetch.call_args.args[0]
        self.assertEqual(part.start,part.end)
        self.assertEqual(part.start,date(2025,3,4))

    def test_hour_from_native_quarters(self):
        class Fake:
            def fetch(self,r):
                t=midnight(r.start)+timedelta(minutes=570)
                return [bar(t+timedelta(minutes=15*i),'15m',101+i,103+i,100+i,102+i,5) for i in range(26)]
        self.load(self.req("15m","alpaca"),Fake())
        job=self.load(self.req("1h","alpaca"),{})
        self.assertEqual((job['output_count'],job['fetched']),(7,0))
        rows=self.store.history('alpaca','SPY','1h',date(2025,3,3),date(2025,3,3))
        self.assertEqual([r["volume"] for r in rows],[20]*6+[10])
        self.assertEqual([rows[0][x] for x in ('open','high','low','close')],[101,106,100,105])
        with TestClient(create_app(self.cat.root,background=False),base_url="http://localhost") as c:
            q=self.req("1h","alpaca").model_dump(mode="json")
            self.assertEqual(c.post('/v1/jobs',json=q).status_code,202)
            info=c.get('/v1/bars',params={k:q[k] for k in ('source','symbol','frame','start','end')}).json()
            self.assertEqual(info['base_frames'],['15m'])
            self.assertEqual(info['base_frame'],'15m')
            q.update(frame='1m')
            self.assertEqual(c.post('/v1/jobs',json=q).status_code,409)

    def test_mixed_storage(self):
        a,b=date(2025,3,3),date(2025,3,4)
        for f,day in [('1m',a),('15m',a),('1m',b)]:
            n=int(f[:-1])
            r=self.req(f,"alpaca",day,day)
            t=midnight(day)+timedelta(minutes=570)
            candles=[bar(t+timedelta(minutes=i),f,10,10,10,10,n) for i in range(0,390,n)]
            self.store.publish(r,candles)
        for f,n in [('15m',52),('1h',14)]:
            result=self.store.history("alpaca","SPY",f,a,b)
            self.assertEqual(len(result),n)
            self.assertEqual(sum(r['volume'] for r in result),780)

    def test_upgrade_and_delete_isolation(self):
        self.load(self.req("1m"),Demo())
        self.load(self.req("1d"),Demo())
        target=resolve_data(self.root/'Wave-v1.4.0/server')
        self.assertEqual(target,resolve_data(self.root/'Wave-v1.5.0/server'))
        self.assertNotEqual(target,self.cat.root)
        app=create_app(target,background=False)
        with TestClient(app,base_url="http://localhost") as c:
            entries=c.get('/v1/storage').json()['series']
            self.assertEqual(len(entries),2)
            row=next(r for r in entries if r['frame']=='1m')
            payload={k:row[k] for k in ('source','symbol','frame','kind','revision')}
            h={"X-Volna-UI":"1"}
            uri='/v1/storage/delete'
            self.assertEqual(c.post(uri,json=payload).status_code,403)
            self.assertEqual(c.post(uri,json={**payload,'revision':-1},headers=h).status_code,409)
            self.assertEqual(c.post(uri,json=payload,headers=h).status_code,200)
            self.assertEqual(c.get('/v1/storage').json()['series'][0]['frame'],'1d')
            self.assertEqual(len(c.get('/v1/storage').json()['series']),1)
            self.assertEqual(len(self.store.inventory()['series']),2)
            self.assertFalse(Catalog(target).files('demo','SPY','bars','1m'))
            self.assertEqual(len(list((target/'market').rglob("*.parquet"))),1)
            self.assertTrue(all((self.cat.root/r['path']).exists() for r in self.cat.files("demo","SPY","bars","1m")))

    def test_passwordless_schwab(self):
        transport=httpx.MockTransport(mock)
        auth=SchwabSession(self.root,transport)
        url=auth.action("begin",dict(key="sample-app",secret="sample-secret",callback=DEFAULT,remember=True))["url"]
        state=parse_qs(urlsplit(url).query)["state"][0]
        auth.action('complete',dict(redirect=DEFAULT+'/?'+urlencode(dict(code="abc+/=",state=state))))
        fresh=SchwabSession(self.root,transport)
        self.assertTrue(fresh.status()['connected'])
        self.assertEqual(fresh.action("test",{})['verified']['count'],1)
        self.assertNotIn(b"sample-secret",fresh.file.read_bytes())

    def test_passwordless_alpaca_and_legacy(self):
        for legacy in [False,True]:
            a=AlpacaSession(self.root)
            data=dict(key="abc",secret="test-private-secret",remember=True)
            if legacy:data["password"]="not-an-actual-password"
            with patch.object(a,'probe',return_value={'count':10}):
                a.action('connect',data)
            b=AlpacaSession(self.root)
            if legacy:
                self.assertTrue(b.status()['locked'])
                b.action('unlock',{**data,'migrate':True})
                b=AlpacaSession(self.root)
            self.assertTrue(b.status()['connected'])
            self.assertNotIn(data['secret'].encode(),b.file.read_bytes())
            self.assertEqual(key_path().stat().st_mode & 0o777,0o600)
            b.action('disconnect',{})
