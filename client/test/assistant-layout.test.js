import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantPopupLayout, visibleQuoteDates } from '../src/lib/assistantLayout.js';

function bounds(vp,target,size) {
  const x=assistantPopupLayout({vp,target,size});
  const left=target.x+x.left;
  const top=typeof x.top==='number'?target.y+x.top:
    x.top==='100%'?target.y+size+x.marginTop:target.y-x.height-x.marginBottom;
  return {...x,left,top,right:left+x.width,bottom:top+x.height};
}
test('mobile chat occupies usable width and stays inside viewport above navigation',()=>{
  for (const w of [320,360,390,430,767]) {
    const vp={w,h:740};
    for(const target of [{x:16,y:90},{x:w-60,y:600}]){
      const b=bounds(vp,target,44);
      assert.equal(b.left,8);assert.equal(b.right,w-8);
      assert.ok(b.top>=0 && b.bottom<=vp.h-72);assert.ok(b.height>=500);
    }
  }
});
test('small visual viewport with keyboard still keeps input inside the screen',()=>{
  const b=bounds({w:360,h:340},{x:300,y:250},44);
  assert.ok(b.top>=0 && b.bottom<=340 && b.height>200);
});
test('desktop panel is wider while anchored and does not overflow at any dock',()=>{
  for(const h of [500,768,900]) for(const x of [16,1294]) for(const y of [90,Math.floor(h/2),h-72]){
    const b=bounds({w:1366,h},{x,y},56);
    assert.ok(b.left>=0 && b.right<=1366 && b.top>=0 && b.bottom<=h);
    assert.equal(b.width,480);
  }
});
test('collapsed date grid keeps the user-selected departure visible',()=>{
  const ds=Array.from({length:10},(_,i)=>({slotId:String(i)}));
  assert.deepEqual(visibleQuoteDates(ds,'8',false).map(d=>d.slotId),['0','1','2','8']);
  assert.equal(visibleQuoteDates(ds,'8',true).length,10);
  assert.equal(visibleQuoteDates(ds,'2',false).length,4);
});
