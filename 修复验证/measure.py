from pathlib import Path
import json, csv,sys,statistics,itertools
import numpy as np
from shapely import contains_xy
from shapely.geometry import box,Polygon
from shapely.ops import unary_union as union
sys.path.insert(0,'../pipeline')
import extract
def read(p):return json.loads(Path(p).read_text())
def rows(p):return list(csv.DictReader(open(p)))
def save(p,items):
 with open(p,'w') as f:
  w=csv.DictWriter(f,fieldnames=items[0],lineterminator='\n');w.writeheader();w.writerows(items)
def solid(walls):
 return union([box(*b['r']) for wl in walls for b in wl if not b['glass'] and b['z0']<1<b['z1']])
ref=read('基线/boxes.json')['curated']
cases=[r for r in rows('基线/manual_hosts.csv') if float(r['offset_m'])>.12]
stats=[];areas=[];transfers=[]
for tag,path in [('before','before.json'),('after','../viewer/geom.json')]:
 levels=read(path)['levels']
 meshes=read(tag+'-mesh.json')
 errs=[]
 for i,(l,m) in enumerate(zip(levels,meshes)):
  id=l['id'];ws=l['walls'];ops=l['openings'];frame=l['frame'];steps=m['steps']
  s=solid(m['walls']);c=solid(ref[i])
  _,lum,sat=extract.load('../plans/'+id+'.jpg')
  mask=extract.clean_mask(extract.wall_mask(lum,sat))
  y,x=np.ogrid[:mask.shape[0],:mask.shape[1]]
  pred=contains_xy(s,(x-frame['ox'])/frame['sx']+frame['dx'],(frame['oy']-y)/frame['sy']+frame['dy'])
  invalid=0
  for o in ops:
   r=ws[o['wall']]['rect'];a=int(o['axis']=='y')
   if not (r[a]<=o['span'][0]<o['span'][1]<=r[a+2]):invalid+=1
  over=sum(box(*b['r']).difference(box(*w['rect'])).area>1e-6 for w,wl in zip(ws,m['walls']) for b in wl)
  for case in cases:
   if case['level']!=id:continue
   o,=[o for o in ops if o['span']==json.loads(case['span']) and o['axis']==case['axis'] and o['kind']==case['kind']]
   a=int(o['axis']=='y');b=1-a;orig=json.loads(case['original']);target=ws[o['wall']]['rect']
   dist=abs(sum(orig[b::2])-sum(target[b::2]))/2
   orig[a],orig[a+2]=o['span'];q=box(*orig)
   transfers.append(dict(version=tag,level=id,kind=o['kind'],span=o['span'],offset=round(dist,5),solid_pct=round(s.intersection(q).area/q.area*100,2)))
  regions=[];faces=[]
  for j,r in enumerate(l['rooms']):
   a=r['label_area'];err=round((r['area']/a-1)*100,4) if a else None
   if a:errs.append(abs(err))
   regions.append(Polygon(r['poly']))
   faces.extend([Polygon(p['poly'],p['holes']) for p in r.get('faces',[dict(poly=r['poly'],holes=[])])])
   areas.append(dict(version=tag,level=id,index=j,name=r['name'],label=a,area=r['area'],error_pct=err,inferred=r['inferred']))
  holes=union([box(*h) for h in l['holes']])
  under=0
  if i:
   plate=Polygon(l['slab']).difference(holes)
   for t in levels[i-1]['stairs']:
    if t['kind']=='landing':under+=plate.intersection(box(t['x1'],t['y1'],t['x2'],t['y2'])).area
  stats.append(dict(version=tag,level=id,wall_count=len(ws),opening_count=len(ops),invalid_host=invalid,overshoot=over,
      steps=len(steps),tread_mm=round((steps[0][1]-steps[0][0])*1000,2) if steps else None,
      short=sum(t[1]-t[0]<.22-1e-6 for t in steps),under_slab_m2=round(under,5),
      overlap_m2=round(sum(a.intersection(b).area for a,b in itertools.combinations(regions,2)),5),
      shaft_m2=round(holes.area,5),shaft_covered_m2=round(holes.intersection(union(faces)).area,5),
      frozen_iou=round(s.intersection(c).area/s.union(c).area*100,2),
      mask_iou=round(100*(mask&pred).sum()/(mask|pred).sum(),2)))
 print(tag,len(errs),statistics.median(errs),statistics.mean(errs),sum(e>10 for e in errs))
save('metrics.csv',stats);save('rooms.csv',areas);save('transfers.csv',transfers)
