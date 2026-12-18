import os,shutil,signal,time,pathlib,subprocess as sp,zipfile,tempfile,contextlib,sys,socket
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1]
if len(sys.argv)!=2:
 raise SystemExit("python qa/upgrade.py /path/to/Volna-v1.3.1.zip")
for port in (8765,8770):
 with socket.socket() as sock:
  assert sock.connect_ex(('127.0.0.1',port))!=0
@contextlib.contextmanager
def run(cmd,cwd):
 with open('qa.log','a') as log:
  p=sp.Popen(cmd,cwd=cwd,stderr=log,stdout=log)
  try:yield
  finally:
   p.send_signal(signal.SIGINT)
   p.wait(10)
with tempfile.TemporaryDirectory() as td:
 d=pathlib.Path(td)
 with zipfile.ZipFile(sys.argv[1]) as z:z.extractall(d)
 old=d/'Volna-v1.3.1/server'
 new=d/'Wave-v1.4.0'
 shutil.copytree(root,new,ignore=shutil.ignore_patterns("node_modules",".qa","__pycache__",".venv","data",".git","*.enc","*.key","*.log","*.sqlite3*"))
 py=sys.executable
 for k in ['WAVE_DATA','VOLNA_DATA','SCHWAB_ACCESS_TOKEN','APCA_API_KEY_ID','APCA_API_SECRET_KEY']:os.environ.pop(k,None)
 os.environ.update(XDG_CONFIG_HOME=td+'/cfg',XDG_DATA_HOME=td+'/data')
 sp.run([py,'-c','''from app.catalog import Catalog
from app.domain import Request
from app.providers import Demo
from app.worker import run_one
cat=Catalog("data")
jid=cat.submit(Request(source="demo",symbol="SPY",frame="1m",start="2025-03-03",end="2025-03-04",kind="bars"))
run_one(cat,{"demo":Demo()})
print(cat.jobs(jid))
assert cat.jobs(jid)[0]["fetched"]==780'''],cwd=old,check=True)
 with run([py,'start.py'],new/'server'),run(['bash','start.sh'],new),sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
  p=browser.new_page(viewport={'width':1480,'height':1020})
  p.set_default_timeout(6500)
  errs=[]
  p.on('pageerror',lambda e:errs.append(str(e)))
  time.sleep(1.5)
  url='http://127.0.0.1:8770'
  inventory=lambda:p.request.get(url+'/v1/storage').json()['series']
  print(inventory())
  assert inventory()[0]['stored']==780
  for f,n in [('15m',52),('1h',14)]:
   r=p.request.post(url+'/v1/jobs',data=dict(symbol='SPY',kind='bars',source='demo',frame=f,start='2025-03-03',end='2025-03-04'))
   jid=r.json()['id']
   for _ in range(40):
    j=p.request.get(url+'/v1/jobs/'+jid).json()
    if j['state']=='done':break
    time.sleep(.15)
   print(j)
   assert j['fetched']==0 and j['output_count']==n
  p.goto(url+'/#data')
  p.locator('.stored tbody button').first.click()
  chart=p.locator('.chart').first
  settle=lambda:p.wait_for_timeout(360)
  chart.wait_for()
  settle()
  assert p.locator('.charttools').count()
  def screen():p.screenshot(path=d/'market.png')
  def span():return chart.get_attribute('aria-label')
  def drag(older):
   chart.scroll_into_view_if_needed()
   r=chart.bounding_box()
   x0=r['x']+50
   x1=r['x']+r['width']-110
   y=r['y']+90
   if not older:x0,x1=x1,x0
   p.mouse.move(x0,y)
   p.mouse.down()
   p.mouse.move(x1,y,steps=14)
   p.mouse.up()
   p.mouse.move(20,100)
   settle()
   print(older,span())
   return span()
  def csv(n):
   with p.expect_download() as dl:p.locator('[title="Скачать текущее окно CSV"]').click()
   rows=dl.value.path().read_text().splitlines()[1:]
   print('csv',len(rows))
   assert len(rows)==n
  def select(f):
   p.locator('select[aria-label="Таймфрейм"]').first.select_option(f)
   settle()
   chart.wait_for()
   settle()
  def period(n):
   p.locator('select[aria-label="Количество точек"]').first.select_option(str(n))
   settle()
  screen()
  print('initial',span())
  latest=span()
  assert latest and latest==drag(False)
  for i in range(24):
   before=span()
   if drag(True)==before:break
  assert '2025-03-03T14:30' in span(),span()
  assert span()==drag(True)
  screen()
  for i in range(24):
   if drag(False)==latest:break
  assert latest==span() and latest==drag(False)
  print('BOTH LIMITS OK')
  period(0)
  csv(780)
  select('1h')
  csv(14)
  select('15m')
  csv(52)
  period(30)
  latest=span()
  assert latest==drag(False)
  assert latest!=drag(True)
  assert span()==drag(True)
  p.locator('.charttools button[aria-expanded]').first.click()
  form=p.locator('.indicator-editor form')
  for kind,val in [('EMA',''),('SMA','7'),('RSI','10')]:
   form.locator('select').first.select_option(kind)
   form.locator('input[type=number]').fill(val)
   form.locator('button').last.click()
   settle()
  print(p.locator('.study-line').inner_text())
  assert 'EMA 50' in p.locator('.study-line').inner_text()
  screen()
  p.locator('.study-chip [title="Удалить инструмент"]').last.click()
  p.goto(url+'/#data')
  p.locator('.stored button.danger').click()
  p.locator('.delete-box button').first.click()
  assert len(inventory())==1
  p.locator('.stored button.danger').click()
  p.locator('.delete-box button.danger').click()
  p.get_by_text("Пока нет сохранённых рядов.").wait_for()
  assert inventory()==[] and list((old/'data').rglob('*.parquet'))
  print('DELETION OK',errs)
  for broker in ['alpaca','schwab']:
   p.goto(url+'/#settings/'+broker)
   settle()
   assert not p.locator('input[name="password"]').count()
  assert not errs
  browser.close()
