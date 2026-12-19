const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('vm'),src=require('fs').readFileSync('viewer/main.js','utf8');
test('descending X preserves bottom heights at spatial endpoints',()=>{
 const steps=[{xa:3,xb:2.7,bottom_from:0,bottom_to:0,top:.2},
              {xa:2.7,xb:2.4,bottom_from:0,bottom_to:.18,top:.4}];
 const calls=[];
 vm.runInNewContext(src.slice(src.indexOf('lv.stairs.forEach'),src.indexOf('// 房间地面')),{
  lv:{stairs:[{kind:'flight',x_from:3,x_to:2.4,y1:0,y2:1,z0:0,z1:.6,n:3,steps}]},
  stepMesh:(...args)=>calls.push(args.slice(0,7)),g:{add(){}},M:{}});
 assert.deepEqual(calls[1],[2.4,2.7,0,1,.18,0,.4]);
});
