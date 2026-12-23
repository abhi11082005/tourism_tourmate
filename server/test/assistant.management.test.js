import { test } from 'node:test';
import assert from 'node:assert/strict';
import { managementTools } from '../src/assistant/tools/manage.js';
import { discoveryTools } from '../src/assistant/tools/discovery.js';
import { heuristicClassify, extractEntities } from '../src/assistant/intent.js';
import { selectTools } from '../src/assistant/tools/index.js';
import { fallbackAnswer } from '../src/assistant/fallback.js';

const ref = 'TM-12345678';
const booking = { id:'b', reference:ref, status:'CONFIRMED', title:'Jaipur', booking_date:'2099-01-01',
  tour_id:'t1', seat_count:2, total_amount:'10000', payment_status:'CAPTURED',
  refund_policy:[{ daysBefore:0, refundPercent:50 }], refund_amount:null };
const ctx = { user:{id:'owner'}, tourId:'t1' };
const tool = (name,deps) => managementTools(deps).find(t=>t.name===name);
test('explicit management intent routes before conflicting booking or policy keywords', () => {
  for (const [q, intent, name] of [
    ['cancel my booking '+ref, 'cancellation','cancellation_preview'],
    ['what is my refund status '+ref,'refund_status','refund_status'],
    ['reschedule my booking '+ref,'reschedule','reschedule_options'],
    ['compare Jaipur and Kedarnath','compare','compare_tours'],
  ]) {
    assert.equal(heuristicClassify(q,ctx).intent,intent);
    assert.equal(selectTools({intent,entities:extractEntities(q),question:q,context:ctx})[0].name,name);
  }
  assert.equal(extractEntities('tm-12345678').bookingRef,ref);
  assert.equal(heuristicClassify('refund policy',ctx).intent,'rag');
});
test('management rejects unauthenticated requests before database access and scopes to owner',async()=>{
  let queries=0;
  const deps={db:{queryOne:async(sql,args)=>{queries++; assert.match(sql,/b.user_id = \$1/);assert.deepEqual(args,['owner',ref]);return null;}}};
  const t=tool('refund_status',deps);
  assert.equal((await t.run({}, {bookingRef:ref})).data.requiresAuth,true);
  assert.equal(queries,0);
  assert.equal((await t.run(ctx,{})).data.needsBookingId,true);
  assert.equal((await t.run(ctx,{bookingRef:ref})).data.managementNotFound,true);
});
test('cancellation estimate is not refund record; no mutating deps needed',async()=>{
  const deps={db:{queryOne:async()=>booking}};
  const r=await tool('cancellation_preview',deps).run(ctx,{bookingRef:ref});
  assert.equal(r.data.estimatedRefund,'5000.00'); assert.equal(r.data.recordedRefundAmount,null);
  assert.match(fallbackAnswer({toolResults:[{ok:true,data:r.data}]}),/Nothing has been cancelled/);
  const refund=await tool('refund_status',deps).run(ctx,{bookingRef:ref});
  assert.equal(refund.data.recordedRefundAmount,null);
  assert.match(fallbackAnswer({toolResults:[{ok:true,data:refund.data}]}),/No refund is recorded/);
});
test('reschedule alternatives exclude existing date and insufficient availability',async()=>{
  const deps={db:{queryOne:async()=>booking},booking:{getCalendar:async()=>[
    {date:'2099-01-01',isOpen:true,availableSeats:3},
    {date:'2099-01-02',isOpen:true,availableSeats:1},
    {date:'2099-01-03',isOpen:true,availableSeats:2},
    {date:'2099-01-04',isOpen:false,availableSeats:8}
  ]}};
  const r=await tool('reschedule_options',deps).run(ctx,{bookingRef:ref});
  assert.deepEqual(r.data.dates,[{date:'2099-01-03',seatsLeft:2}]);
});
test('comparison does not substitute popular tours for missing named tour',async()=>{
  const deps={tours:{listTours:async({q})=>({items:q==='Jaipur'?[{id:'a',title:'Jaipur',base_price:1000}]:[]})}};
  const t=discoveryTools(deps).find(t=>t.name==='compare_tours');
  const r=await t.run({}, {terms:['Jaipur','Missing']});
  assert.deepEqual(r.data.missingTerms,['Missing']); assert.equal(r.data.tours.length,1);
});

test('real LangGraph routes owner refund lookup and emits grounded card; guest cannot query', async()=>{
  const { buildAssistantGraph } = await import('../src/assistant/graph.js');
  const { buildTools } = await import('../src/assistant/tools/index.js');
  let calls=0;
  const deps={db:{queryOne:async()=>{calls++;return {...booking,refund_amount:'200.00',refunded_at:'2026-12-01'};}}};
  const llm={configured:false,stream:async()=>''};
  const graph=buildAssistantGraph({tools:buildTools(deps),llm});
  const events=[];
  const answer=await graph.invoke({question:'refund status for my booking '+ref,history:[],context:ctx},
    {configurable:{emit:(event,data)=>events.push({event,data})}});
  assert.equal(answer.intent,'refund_status');
  assert.equal(answer.toolResults[0].name,'refund_status');
  assert.match(answer.answer,/Recorded refund/);
  assert.ok(events.some(e=>e.event==='ui' && JSON.stringify(e.data).includes('booking_management')));
  const guest=await graph.invoke({question:'refund status for my booking '+ref,history:[],context:{...ctx,user:null}});
  assert.equal(guest.toolResults[0].data.requiresAuth,true);
  assert.equal(calls,1);
});

test('comparison strips generic suffixes from spoken tour names', () => {
  const question = 'Compare Jaipur tour and Kedarnath tours';
  const picks = selectTools({ intent:'compare',question,entities:{},context:{} });
  assert.deepEqual(picks[0].args.terms,['Jaipur','Kedarnath']);
});
