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
v="1.4"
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
  p.get_by_text("Сервер подключён").first.wait_for(timeout=7000)
  p.get_by_text("WebSocket подключён",exact=False).first.wait_for(timeout=7000)
  if float(v)>=0.3:
   p.locator('aside a[href="#strategy"]').click()
   p.get_by_text("Iron Condor",exact=True).click(timeout=3000)
   assert p.locator("tbody tr").count()==4
   p.screenshot(path=f"strategy{v}.png")
  if float(v)>=0.4:
   p.locator('aside a[href="#scan"]').click()
   p.get_by_text("Разобрать",exact=True).first.click(timeout=3500)
   p.get_by_text("Iron Condor",exact=True).wait_for(timeout=4000)
   assert p.locator("tbody tr").count()==2
  if float(v)>=0.5:
   p.on("dialog",lambda x:x.accept())
   p.get_by_text("Bull Call",exact=True).click(timeout=3000)
   p.get_by_text("Открыть в симуляторе",exact=True).click(timeout=3000)
   p.get_by_text("Остановить входы",exact=True).click(timeout=3000)
   p.get_by_text("Закрыть",exact=True).click(timeout=3000)
   p.get_by_text("Закрыта",exact=True).wait_for(timeout=3000)
   p.get_by_text("Разрешить входы",exact=True).click(timeout=3000)
  if float(v)>=0.6:
   p.locator('aside a[href="#research"]').click()
   p.get_by_text("С начала",exact=True).click(timeout=3500)
   p.get_by_text("Шаг",exact=True).click(timeout=3500)
  if float(v)>=0.7:
   p.locator('aside a[href="#flows"]').click()
   p.locator("input[type=date]").fill("2025-02-06")
   p.get_by_text("На эту дату публикаций нет.").wait_for(timeout=3000)
  if float(v)>=0.8:
   p.locator('aside a[href="#robot"]').click()
   p.get_by_text("Запустить симуляцию",exact=True).click(timeout=3500)
   p.get_by_text("Расчёт завершён",exact=True).wait_for(timeout=4000)
   p.locator("main select").first.select_option("option")
   p.get_by_text("Запустить симуляцию",exact=True).click(timeout=3500)
   p.get_by_text("Расчёт завершён",exact=True).wait_for(timeout=4000)
  if float(v)>=1.0:
   p.locator('aside a[href="#market"]').click()
   p.get_by_text('IV и Δ',exact=True).click(timeout=3500)
   assert p.locator('th').all_text_contents().count("Δ")==2
   with p.expect_download(timeout=3500) as dl:p.get_by_text('Снимок CSV',exact=True).click()
   assert len(dl.value.path().read_text().splitlines())==51
   p.get_by_text('Из сервера · SPY / demo',exact=True).click(timeout=6000)
   p.locator('.pricebar').wait_for(timeout=4000)
   assert p.locator('select.source').input_value()=='demo'
   p.locator('aside a[href="#data"]').click()
   p.locator('main form input').first.fill('ABBV')
   p.get_by_text('Загрузить',exact=True).click()
   p.wait_for_function("""()=>Array.from(document.querySelectorAll("tbody tr")).some(tr=>tr.innerText.includes("ABBV")&&tr.innerText.includes("done"))""",timeout=8000)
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
  p.locator('button[title="Сменить тему"]').click()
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
  print('PASS',v,flush=True)
  b.close()
