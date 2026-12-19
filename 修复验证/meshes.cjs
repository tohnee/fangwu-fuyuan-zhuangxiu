const fs=require('fs'), vm=require('vm');
for(const [tag,dir] of [['before','旧版'],['after','..']]) {
 const code=fs.readFileSync(dir+'/viewer/main.js','utf8');
 const GEOM=JSON.parse(fs.readFileSync(dir+'/viewer/geom.json'));
 const ctx={GEOM};
 vm.runInNewContext(code.slice(code.indexOf('function openingHeights'),code.indexOf('function stepMesh')),ctx);
 const data=GEOM.levels.map(lv=>{
   const walls=lv.walls.map((w,i)=>ctx.wallBoxes(w.rect,w.h,lv.openings.filter(o=>o.wall===i)));
   const steps=[];
   vm.runInNewContext(code.slice(code.indexOf('lv.stairs.forEach'),code.indexOf('// 房间地面')),
    {lv,stepMesh:(...p)=>steps.push(p.slice(0,7)),boxMesh:()=>{},g:{add(){}},M:{}});
   return {walls,steps};
 });
 fs.writeFileSync(tag+'-mesh.json',JSON.stringify(data));
}
