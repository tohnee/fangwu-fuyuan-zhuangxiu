const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),vm=require('vm');
const src=fs.readFileSync('viewer/main.js','utf8');
const ctx={GEOM:{meta:{standards:{door_h:2.25,window_sill:.75,window_head:2.3,slide_head:2.2}}}};
vm.runInNewContext(src.slice(src.indexOf('function openingHeights'),src.indexOf('function stepMesh')),ctx);
test('out-of-range spans never extend a wall',()=>{
 const pieces=ctx.wallBoxes([0,0,2,.2],3,[{axis:'x',span:[3,4],kind:'door'}]);
 assert.equal(pieces.length,1);
 assert.equal(pieces[0].r[2],2);
});
test('declared axis and project heights determine door lintel',()=>{
 const pieces=ctx.wallBoxes([0,0,.25,.3],3,[{axis:'x',span:[0,.2],kind:'door'}]);
 const lintel=pieces.find(p=>p.z0>0);
 assert.equal(lintel.z0,2.25);
 assert.equal(lintel.r[2],.2);
 assert.equal(lintel.r[3],.3);
});
