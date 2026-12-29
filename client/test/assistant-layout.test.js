import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantPopupLayout, readAssistantViewport, observeAssistantViewport, visibleQuoteDates } from '../src/lib/assistantLayout.js';

function bounds(vp,target,size) {
  const x=assistantPopupLayout({vp,target,size});
  const left=x.position==='fixed'?x.left:target.x+x.left;
  const top=x.position==='fixed'?x.top:typeof x.top==='number'?target.y+x.top:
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

test('Android focus pans the visual viewport: fixed sheet tracks it rather than dock',()=>{
  const visual={height:400,width:360,offsetTop:290,offsetLeft:0,scale:1};
  const win={innerWidth:360,innerHeight:800,visualViewport:visual};
  const vp=readAssistantViewport(win);
  assert.equal(vp.keyboard,true);
  for(const target of [{x:16,y:90},{x:300,y:310},{x:300,y:700}]){
    const b=bounds(vp,target,44);
    assert.equal(b.position,'fixed');
    assert.ok(b.top>=290 && b.bottom<=690);
    assert.equal(b.bottom,682);
    assert.equal(b.height,384);
  }
});
test('resize and scroll callbacks follow keyboard pan, then restore on close',()=>{
  const visual=Object.assign(new EventTarget(),{height:800,width:360,offsetTop:0,offsetLeft:0,scale:1});
  const win=Object.assign(new EventTarget(),{innerWidth:360,innerHeight:800,visualViewport:visual});
  const states=[];
  const stop=observeAssistantViewport(win,v=>states.push(v));
  visual.height=400; visual.dispatchEvent(new Event('resize'));
  visual.offsetTop=290; visual.dispatchEvent(new Event('scroll'));
  visual.height=800;visual.offsetTop=0;visual.dispatchEvent(new Event('resize'));
  assert.deepEqual(states.map(v=>[v.h,v.offsetTop,v.keyboard]),[[800,0,false],[400,0,true],[400,290,true],[800,0,false]]);
  const restored=bounds(states.at(-1),{x:300,y:650},44);
  assert.equal(restored.top,88);
  assert.equal(restored.bottom,720);
  stop(); visual.dispatchEvent(new Event('scroll')); win.dispatchEvent(new Event('resize'));
  assert.equal(states.length,4);
});
test('desktop viewport ignores visual offset and remains anchored',()=>{
  const win={innerWidth:1366,innerHeight:768,visualViewport:{height:400,width:800,offsetTop:120,scale:1.5}};
  assert.deepEqual(readAssistantViewport(win),{w:1366,h:768});
});
