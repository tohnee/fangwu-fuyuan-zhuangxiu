from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch()
 page=b.new_page(offline=True,viewport={'width':1250,'height':860})
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(Path('修复对照.html').resolve().as_uri())
 for i in range(14):
  page.select_option('select',str(i))
  page.evaluate('Promise.all([...document.images].map(i=>i.decode()))')
  assert page.evaluate('document.images.length===2&&document.images[0].naturalWidth===document.images[1].naturalWidth')
  assert page.evaluate('document.images[0].src!==document.images[1].src')
  print(i,page.locator('p').inner_text())
  if i==12:
   page.screenshot(path='对照预览.png')
   page.locator('article').first.click()
   assert page.locator('.zoom').count()==1
 assert not errors,errors
 b.close()
