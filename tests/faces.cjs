const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('vm'),src=require('fs').readFileSync('viewer/main.js','utf8');

test('rendered room triangles exclude the shaft including split rooms',async()=>{
 const THREE=await import('../viewer/node_modules/three/build/three.module.js');
 const rect=(a,b)=>[[a,0],[b,0],[b,1],[a,1]];
 const r={poly:rect(0,4),center:[2,.5],name:'room',faces:[
  {poly:rect(0,1),holes:[]},{poly:rect(2,4),holes:[[[2.5,.25],[3,.25],[3,.75],[2.5,.75]]]}]};
 const roomMeshes=[];
 vm.runInNewContext(src.slice(src.indexOf('function shapeOf'),src.indexOf('function boxMesh'))+
   src.slice(src.indexOf('lv.rooms.forEach'),src.indexOf('// 原图贴图')),{
   lv:{rooms:[r]},THREE,roomMeshes,g:new THREE.Group(),TYPE_COLOR:{},clipPlanes:[],labelItems:[],z0:0});
 const hit=x=>new THREE.Raycaster(new THREE.Vector3(x,2,-.5),new THREE.Vector3(0,-1,0))
  .intersectObjects(roomMeshes).length>0;
 assert.equal(hit(.5),true);
 assert.equal(hit(1.5),false);
 assert.equal(hit(2.75),false);
 assert.equal(hit(3.5),true);
});
