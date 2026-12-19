from pathlib import Path
import base64,json,csv
from PIL import Image
old=Path('旧版/docs')
new=Path('../docs')
labels=['整体','分层','俯视','一层叠图','二层叠图','负一层叠图','负二层叠图','轴测剖切','侧剖','负二层','负一层','一层','二层','面积面板']
images=[]
for p in sorted(old.glob('*.png')):
 pair=[p,new/p.name]
 with Image.open(pair[0]) as a,Image.open(pair[1]) as b:
  assert a.size==b.size
 images.append(['data:image/png;base64,'+base64.b64encode(j.read_bytes()).decode() for j in pair])
assert len(images)==14
rows=list(csv.DictReader(open('metrics.csv')))
page="""<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>四层叠墅 · 修复对照</title>
<style>
*{box-sizing:border-box}body{font:15px/1.55 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;margin:0;color:#193a42;background:#f8f9f9}main{max-width:1440px;margin:auto;padding:20px 3vw}h1{font-size:25px;margin:0}header,nav,section,.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}header,.row{justify-content:space-between}a{color:#076a70;text-decoration:none;margin-left:15px}small{letter-spacing:2px;color:#53727b}button,select{font:inherit;cursor:pointer;background:white;color:#31535c;border-radius:6px;border:1px solid #cfd9db;padding:6px 12px}button.on{color:white;border-color:#0b645f;background:#0b645f}section{margin:16px 0;gap:0;border:1px solid #dde5e5;border-radius:8px;background:white}section div{padding:11px 20px;flex:1 1 170px}strong{display:block;font-size:20px;font-weight:650}i{color:#9aa7ab;font-style:normal;font-weight:400}nav{gap:6px}.row{margin-bottom:12px}.gallery{display:grid;grid-template-columns:1fr 1fr;gap:12px}article{position:relative;border-radius:8px;overflow:hidden;background:#f3f2ee;cursor:zoom-in}article span{position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:3px 13px;background:#354e5a;color:white;z-index:2;border-radius:20px}article+article span{background:#0b645f}img{width:100%;height:min(55vh,46vw);object-fit:contain;display:block}.zoom img{transform:scale(2.1)}.zoom article{cursor:zoom-out}p{margin:10px 0;color:#46626d}footer{color:#6a7c80;font-size:13px}input{accent-color:#0b645f}@media(max-width:740px){.gallery{grid-template-columns:1fr}img{height:45vh}section div{flex-basis:48%;padding:7px}article span{top:6px}button{font-size:13px}}
</style><main><header><div><small>四层叠墅　/　CE10687</small><h1>三维复原修复对照</h1></div><div><a href="before.html">打开原模型 ↗</a><a href="after.html">打开新模型 ↗</a></div></header>
<section><div>已定位的门窗错位<strong><i>5 → </i>0 处</strong></div><div>踏面宽度低于 220 mm<strong><i>37 → </i>0 个</strong></div><div>地面遮盖井口<strong><i>5.14 → </i>0 m²</strong></div><div>分区面积偏差中位数<strong><i>6.83 → </i>4.60%</strong></div></section>
<div class="row"><nav></nav><select aria-label="全部视角"></select></div>
<div class="gallery"><article><span>修复前</span><img alt="旧版"></article><article><span>修复后</span><img alt="新版"></article></div>
<p></p><footer>点击任一图同步放大，移动指针查看局部，再次点击还原。两版使用同一组相机参数，边界变化会影响自动取景。面积按 27 个有标注分区比较。负二层推定梯宽 0.70 m，梯向、出入口和井口仍需现场复尺。</footer>
</main><script>
const names=NAMES,images=IMAGES,metrics=METRICS;
const q=s=>document.querySelector(s),sel=q('select'),gallery=q('.gallery');
names.forEach((v,i)=>sel.add(new Option(v,i)));
const buttons=[1,9,10,11,12,7,8];
function show(i){
 sel.value=i;gallery.classList.remove('zoom');
 document.querySelectorAll('img').forEach((el,j)=>el.src=images[i][j]);
 q('nav').innerHTML=buttons.map(k=>'<button class="'+(k===i?'on':'')+'" onclick="show('+k+')">'+names[k]+'</button>').join('');
 const k=({3:2,4:3,5:1,6:0,9:0,10:1,11:2,12:3})[i];
 q('p').textContent=k===undefined?'查看整栋的分层关系、门窗与楼梯。右侧下拉菜单可选全部 14 个视角。':
 names[i]+'　墙体与清理后原图掩膜 IoU　'+metrics[k].mask_iou+'% → '+metrics[k+4].mask_iou+'%　｜　'+['南墙门洞回到右下方。','核对阳台推拉门、南侧栏板和楼梯开口。','核对玄关、南侧卧室门和双跑楼梯。','核对阳台北外墙、过道和推定储物间分界。'][k];
}
sel.onchange=()=>show(+sel.value);
function focusAt(e){let b=e.currentTarget.getBoundingClientRect();for(const img of document.images)img.style.transformOrigin=((e.clientX-b.left)*100/b.width)+'% '+((e.clientY-b.top)*100/b.height)+'%'}
document.querySelectorAll('article').forEach(el=>{el.onpointermove=focusAt;el.onclick=e=>{focusAt(e);gallery.classList.toggle('zoom')}});show(12);
</script></html>"""
Path('修复对照.html').write_text(page.replace('NAMES',json.dumps(labels)).replace('METRICS',json.dumps(rows)).replace('IMAGES',json.dumps(images)))
