import subprocess as sp,os,time,sys,tempfile,zipfile,contextlib,pathlib
from playwright.sync_api import sync_playwright
root=pathlib.Path.cwd()
@contextlib.contextmanager
def cmd(args,cwd):
 with open(root/'run.log','a') as f:
  p=sp.Popen(args,cwd=cwd,stdout=f,stderr=f)
  try:yield
  finally:
   p.send_signal(2)
   p.wait(10)
v="1.5"
dest=pathlib.Path(__file__).resolve().parents[1]
import socket
for port in (8765,8770):
 with socket.socket() as sock:
  if sock.connect_ex(("127.0.0.1",port))==0:
   raise SystemExit(f"Port {port} occupied. Run in an isolated test environment.")
with tempfile.TemporaryDirectory() as d:
 os.environ['WAVE_DATA']=d
 os.environ['XDG_CONFIG_HOME']=d+'/config'
 os.environ['VOLNA_DATA']=d
 for name in ('SCHWAB_ACCESS_TOKEN','APCA_API_KEY_ID','APCA_API_SECRET_KEY'):
  os.environ.pop(name,None)
 with cmd([sys.executable,'start.py','--demo'],dest/'server'),cmd(['bash','start.sh'],dest),sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
  p=b.new_page(viewport={'width':1440,'height':960})
  errs=[]
  p.on('pageerror',lambda e:errs.append(str(e)))
  time.sleep(2)
  p.goto('http://127.0.0.1:8770')
  p.wait_for_timeout(1400)
  p.screenshot(path=f'v{v}.png')
  print(p.locator('body').inner_text()[:250],errs,flush=True)
  p.get_by_text("Server connected").first.wait_for(timeout=7000)
  p.get_by_text("WebSocket connected",exact=False).first.wait_for(timeout=7000)
  if float(v)>=0.3:
   p.locator('aside a[href="#strategy"]').click()
   p.get_by_text("Iron Condor",exact=True).click(timeout=3000)
   assert p.locator("tbody tr").count()==4
   p.screenshot(path=f"strategy{v}.png")
  if float(v)>=0.4:
   p.locator('aside a[href="#scan"]').click()
   p.get_by_text("Inspect",exact=True).first.click(timeout=3500)
   p.get_by_text("Iron Condor",exact=True).wait_for(timeout=4000)
   assert p.locator("tbody tr").count()==2
  if float(v)>=0.5:
   p.on("dialog",lambda x:x.accept())
   p.get_by_text("Bull Call",exact=True).click(timeout=3000)
   p.get_by_text("Open paper position",exact=True).click(timeout=3000)
   p.get_by_text("Pause entries",exact=True).click(timeout=3000)
   p.get_by_text("Close position",exact=True).click(timeout=3000)
   p.get_by_text("Closed position",exact=True).wait_for(timeout=3000)
   p.get_by_text("Enable entries",exact=True).click(timeout=3000)
  if float(v)>=0.6:
   p.locator('aside a[href="#research"]').click()
   p.get_by_text("Restart",exact=True).click(timeout=3500)
   p.get_by_text("Step",exact=True).click(timeout=3500)
  if float(v)>=0.7:
   p.locator('aside a[href="#flows"]').click()
   p.locator("input[type=date]").fill("2025-02-06")
   p.get_by_text("No reports published by this date.").wait_for(timeout=3000)
  if float(v)>=0.8:
   p.locator('aside a[href="#robot"]').click()
   p.get_by_text("Run simulation",exact=True).click(timeout=3500)
   p.get_by_text("Calculation complete",exact=True).wait_for(timeout=4000)
   p.locator("main select").first.select_option("option")
   p.get_by_text("Run simulation",exact=True).click(timeout=3500)
   p.get_by_text("Calculation complete",exact=True).wait_for(timeout=4000)
  if float(v)>=1.0:
   p.locator('aside a[href="#market"]').click()
   p.get_by_text('IV and Δ',exact=True).click(timeout=3500)
   assert p.locator('th').all_text_contents().count("Δ")==2
   with p.expect_download(timeout=3500) as dl:p.get_by_text('Export snapshot to CSV',exact=True).click()
   assert len(dl.value.path().read_text().splitlines())==51
   p.get_by_text('From server · SPY / demo',exact=True).click(timeout=6000)
   p.locator('.pricebar').wait_for(timeout=4000)
   assert p.locator('select.source').input_value()=='demo'
   p.locator('aside a[href="#data"]').click()
   p.locator('main form input').first.fill('ABBV')
   p.get_by_text('Load',exact=True).click()
   p.wait_for_function("""()=>Array.from(document.querySelectorAll("tbody tr")).some(tr=>tr.innerText.includes("ABBV")&&tr.innerText.includes("Completed"))""",timeout=8000)
   p.locator('main tbody button').filter(has_text="ABBV").first.click()
   p.locator('.pricebar').wait_for(timeout=5000)
   with p.expect_download(timeout=3500) as dl:p.get_by_text('CSV',exact=True).click()
   assert len(dl.value.path().read_text().splitlines())==11
   p.locator('select.source').select_option("sim")
   p.locator("aside a[href='#data']").click()
   p.locator('main input[type=date]').first.fill(time.strftime('%Y-%m-%d',time.gmtime(time.time()-365*86400)))
   p.locator('main input[type=date]').last.fill(time.strftime('%Y-%m-%d',time.gmtime()))
   p.locator("aside a[href='#overview']").click()
   p.locator(".heat button").first.wait_for(timeout=3000)
   p.screenshot(path='review.png')
  for link in p.locator('aside a').all():
   link.click()
   p.wait_for_timeout(300)
   assert p.locator('main').count()
   assert not errs,errs
  p.locator('header a[href="#settings"]').click()
  p.locator('button[title="Switch theme"]').click()
  assert p.locator('.app.dark').count()
  if v!='0.1':
   p.locator('aside a').first.click()
   p.locator('select.source').select_option('demo')
   p.wait_for_timeout(650)
   p.screenshot(path=f'dark{v}.png')
   p.locator('select.source').select_option('sim')
   p.set_viewport_size({'width':390,'height':820})
   p.wait_for_timeout(350)
   p.screenshot(path=f'mobile{v}.png')
   print('width',p.evaluate('document.documentElement.scrollWidth'))
  assert not errs,errs
  # Check the default even with a non-English browser preference.
  import re
  language_page=b.new_page(locale='ru-RU',viewport={'width':1366,'height':850})
  language_page.on('pageerror',lambda e:errs.append(str(e)))
  def go(route):
   language_page.goto('http://127.0.0.1:8770/#'+route)
   language_page.locator('main h2').wait_for(timeout=4000)
   language_page.wait_for_timeout(230)
  def english():
   assert language_page.locator('html').get_attribute('lang')=='en'
   rendered=language_page.evaluate("""()=>[document.title,document.body.innerText,...[...document.querySelectorAll('[title],[placeholder],[aria-label],option')].flatMap(el=>[el.title,el.placeholder,el.getAttribute("aria-label"),el.tagName==='OPTION'?el.textContent:''])].join(' ')""")
   assert not re.search(r'[\u0400-\u04ff]',rendered),rendered[:500]
  go('market')
  english()
  for route in ['overview','strategy','scan','vol','paper','research','flows','robot','data','server','settings','settings/providers','settings/alpaca','settings/schwab','settings/model','settings/spaces','settings/paper','settings/about','settings/appearance']:
   go(route)
   english()
  def switch(value):
   language_page.locator('#wave-language').select_option(value)
   language_page.wait_for_function("value=>document.documentElement.lang===value && document.querySelector('#wave-language')?.value===value",arg=value,timeout=5000)
  assert language_page.locator('#wave-language').input_value()=='en'
  language_page.screenshot(path="interface-en.png")
  switch('ru')
  language_page.reload()
  language_page.locator('#wave-language').wait_for(timeout=4000)
  assert language_page.locator('#wave-language').input_value()=='ru'
  language_page.screenshot(path="interface-ru.png")
  for route in ['market','data','strategy','research','settings/alpaca','settings/schwab','settings/appearance']:
   go(route)
   assert re.search(r'[\u0400-\u04ff]',language_page.locator('main h2').inner_text()),route
  # A legacy workspace name is a layout key. It should stay intact after changing language.
  legacy_name=language_page.locator("header .desk select option").first.inner_text()
  language_page.evaluate("""name=>{
   const saved=JSON.parse(localStorage.getItem("volna.desk.v1") || '{"state":{},"version":0}');
   Object.assign(saved.state,{workspace:name,spaces:[name,"Test desk"],dark:true,orders:{[name+"market"]:["price","watch"]}});
   localStorage.setItem("volna.desk.v1",JSON.stringify(saved))
  }""",legacy_name)
  switch('en')
  language_page.reload()
  language_page.locator('#wave-language').wait_for(timeout=4000)
  english()
  assert language_page.locator("header .desk select option").all_text_contents()==["Main","Test desk"]
  assert language_page.locator(".app.dark").count()
  assert language_page.locator("header .desk select").input_value()==legacy_name
  language_page.set_viewport_size({'width':390,'height':820})
  assert language_page.evaluate('document.documentElement.scrollWidth')<=390
  language_page.close()
  print('PASS language preference and localization')
  assert not errs,errs
  print('PASS',v,flush=True)
  b.close()
