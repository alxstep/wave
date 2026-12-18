import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bs,iv,summary,payoff} from '../src/finance.ts'
const c={strike:100,bid:4.9,ask:5,multiplier:100,right:'C'}
test('European reference, parity, implied volatility and sensitivity',()=>{
 const f=(s,right='C')=>bs(s,100,1,.2,.05,0,right)
 const {price,delta}=f(100)
 assert.ok(Math.abs(price-10.45058)<.0001)
 assert.ok(Math.abs(price-f(100,'P').price-100+100*Math.exp(-.05))<1e-6)
 assert.ok(Math.abs(delta-(f(100.01).price-f(99.99).price)/.02)<.0001)
 assert.ok(Math.abs(iv(100,{...c,ask:price,bid:price},1,.05,0)-.2)<1e-6)
 assert.equal(iv(100,{...c,ask:2,bid:20},1,.05,0),null)
})
test('width, premiums and fees',()=>{
 const legs=[{c,n:1},{c:{...c,strike:110,bid:2},n:-1}]
 assert.deepEqual(summary(legs,1),{cost:302,loss:302,profit:698,roots:[103.02]})
 assert.equal(summary(legs.slice(1),1).loss,Infinity)
 assert.equal(payoff(legs,130,1),698)
})
import {equity,validate,liquidation} from '../src/ledger.ts'
test('risk limits, halt and opposite side execution',()=>{
 const contract={...c,contract:'c',quality:'ok',expiration:'2099-01-16'}
 const legs=[{c:contract,n:1}]
 assert.equal(validate(legs,1,10000,600,false),'')
 assert.ok(validate(legs,1,10000,600,true))
 assert.ok(validate(legs,1,500,600,false))
 assert.ok(validate(legs,1,10000,400,false))
 assert.equal(liquidation({legs,fee:1,cost:501},[contract]).result,-12)
 assert.equal(equity([{risk:501},{closed:true,result:-12}],5000).free,4487)
})
import {backtest,rules,calls} from '../src/research.ts'
test('signal at close, fill at next open, no leakage',()=>{
 const b=[10,15,20,25].map((x,i)=>({open:x,close:x+1,event_at:'2025-01-0'+(i+1)}))
 const result=backtest(b,[false,true,false,true],1000,0)
 assert.deepEqual(result.orders.map(x=>x.price),[20,25])
 assert.equal(result.net,250)
 assert.deepEqual(rules([1,2,3,4],1,2),rules([1,2,3,4,-100],1,2).slice(0,4))
 assert.equal(calls(b,[true,false,false,false],20000,5,20,4,0,.65).orders[0].i,1)
})
import {parse,regime} from '../src/regime.ts'
test('report chronology and regimes',()=>{
 const header='market,asof,published,group,long,short,oi\n'
 assert.throws(()=>parse(header+'TEST,2025-01-10,2025-01-09T12:00Z,G,100,0,120'))
 assert.equal(parse(header+'TEST,2025-01-10,2025-01-11T12:00Z,G,100,0,120')[0].long,100)
 assert.equal(regime([...Array(59).fill(100),75]).label,'Deep drawdown')
})
import {train,simulate} from '../src/learn.ts'
test('online labels cannot leak into the past',()=>{
 const bars=Array.from({length:160},(_,i)=>({open:100+i,close:101+i,event_at:new Date(1700000000000+i*86400000).toISOString()}))
 assert.deepEqual(train(bars,60).probs.slice(0,90),train(bars.slice(0,90),60).probs)
 const p={capital:25000,threshold:53,warm:60,mode:'option',vol:25,bps:2,allocation:10,limit:1200,fee:.65,rate:4,div:0}
 const x=simulate(bars,p)
 assert.ok(x.result.orders[0].i>60)
 assert.ok(x.result.curve.every(Number.isFinite))
 assert.equal(simulate(bars,{...p,limit:1}).result.orders.length,0)
})
import {csvText} from '../src/export.ts'
test('export escapes quotes and protects spreadsheet formulas',()=>{
 const text=csvText([{symbol:'a"b',value:-9,test:'=1+1'}])
 assert.equal(text,'"symbol","value","test"\r\n"a""b","-9","\'=1+1"')
})
import {windowParams,batch,labelFrame,fast,frameTime} from '../src/frames.ts'
test('recent history pages use bounded reverse offsets',()=>{
 assert.deepEqual(windowParams(batch+1,150),{limit:"151",tail:"true",offset:"150"})
 assert.equal(labelFrame('15m'),'15 min')
 assert.equal(labelFrame('1M'),'1 month')
 assert.equal(fast('1t'),true)
 assert.equal(frameTime("2025-02-03T14:40:21.123456789Z","1t"),"14:40:21.123456789")
})
import {unsupportedVix,jobOutcome} from '../src/availability.ts'
test('cash VIX is distinct from securities and broker-specific symbols',()=>{
 for(const symbol of ['VIX','$VIX','^VIX',' vix ']) assert.ok(unsupportedVix('alpaca',symbol))
 for(const symbol of ['SPY','VIXY','VXX','UVIX'])assert.equal(unsupportedVix('alpaca',symbol),false)
 assert.equal(unsupportedVix('schwab','$VIX'),false)
})
test('legacy empty downloads, new empty results and real successful downloads',()=>{
 const result=(symbol,state,fetched,error)=>jobOutcome({request:{source:'alpaca',symbol},state,fetched,error})
 for(const state of ['done','no_data']){
  assert.match(result('VIX',state,0).status,/unavailable/)
  assert.equal(result('SPY',state,0).status,'No data for this period')
 }
 assert.equal(result('SPY','done',96666).status,'Completed')
 assert.equal(result('VIX','failed',0,'HTTP 403').status,'HTTP 403')
 assert.equal(result('VIX','running',0).status,'Running')
})

import {lines,defaults} from '../src/analysis.ts'
test('chart indicators use the requested rolling interval',()=>{
 const bars=[1,2,3,4,5].map(x=>({close:x,high:x+1,low:x-.5,volume:x}))
 assert.equal(defaults.EMA,50)
 assert.equal(defaults.SMA,20)
 assert.deepEqual(lines(bars,'SMA',3),[[2,3,4]])
 assert.deepEqual(lines(bars,'EMA',3),[[2,3,4]])
 assert.deepEqual(lines(bars,'Donchian',3),[[2.25,3.25,4.25],[4,5,6],[.5,1.5,2.5]])
 assert.equal(lines(bars,'VWMA',3)[0][0],14/6)
 assert.ok(Math.abs(lines(bars,'Bollinger',3)[1][0]-2-2*Math.sqrt(2/3))<1e-9)
 assert.deepEqual(lines(bars,'RSI',3),[[100,100]])
 assert.deepEqual(lines(bars,'Level',5.5),[[5.5,5.5,5.5,5.5,5.5]])
})
test('cached bars are distinct from an empty response',()=>{
 const r=jobOutcome({state:'done',request:{source:'alpaca',symbol:'SPY'},output_count:26,fetched:0})
 assert.equal(r.warn,false)
 assert.equal(r.status,'From storage')
})

import {supportedLanguage, workspaceLabel, tr, message} from '../src/i18n.ts'
import {russian} from '../src/locales/ru.ts'
import {readFileSync, readdirSync} from 'node:fs'
test('English is the default, including an invalid preference or old saved workspace',()=>{
 for(const value of ['en','fr',null,undefined,'']) assert.equal(supportedLanguage(value),'en')
 assert.equal(supportedLanguage('ru'),'ru')
 assert.equal(tr('Market'),'Market')
 assert.equal(workspaceLabel(russian.Main),'Main')
 assert.equal(workspaceLabel('My personal desk'),'My personal desk')
 assert.equal(message(russian['Connect Schwab in Wave settings.']),'Connect Schwab in Wave settings.')
})
test('English source strings have translations in the separate language pack',()=>{
 const dir=new URL('../src/',import.meta.url)
 let n=0
 for (const f of readdirSync(dir).filter(f=>/\.tsx?$/.test(f))) {
   const text=readFileSync(new URL(f,dir),'utf8')
   assert.doesNotMatch(text,/\p{Script=Cyrillic}/u,f)
   for (const m of text.matchAll(/\btr\(\s*("(?:[^"\\]|\\.)*")/g)) {
     const key=JSON.parse(m[1])
     assert.ok(Object.hasOwn(russian,key),f+' missing '+key)
     n++
   }
 }
 assert.ok(n>500)
})

test('legacy dynamic provider messages keep the symbol or status code',()=>{
 for (const [key, token, value] of [
   ["Schwab OAuth HTTP {r.status_code}. Check the keys and Callback URL, then sign in again.", "{r.status_code}", "403"],
   ["{symbol} is not in the demo dataset. Choose a symbol from the demo list.", "{symbol}", "ZZZZ"]
 ]) assert.equal(message(russian[key].replace(token,value)),key.replace(token,value))
})
