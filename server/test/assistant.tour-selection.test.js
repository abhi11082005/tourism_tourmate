import test from 'node:test';
import assert from 'node:assert/strict';
import { createTourResolver } from '../src/assistant/tourResolver.js';
import { buildAssistantGraph } from '../src/assistant/graph.js';
import { buildTools } from '../src/assistant/tools/index.js';
import { addDays, istDate } from '../src/assistant/dates.js';

const PINK='pink', KED='ked';
const catalog = [
  {id:PINK,slug:'pink-city-heritage-trail',title:'Pink City Heritage Trail',base_price:'8499.00'},
  {id:KED,slug:'kedarnath-divine-yatra-2027',title:'Kedarnath Divine Yatra 2027',base_price:'16999.00'},
];
const resolver = (rows=catalog) => createTourResolver({db:{query:async()=>({rows})}});
test('unique leading destination resolves a real short name, not generic tour descriptors',async()=>{
  const r=resolver();
  assert.equal((await r.resolve('I want to book Kedarnath tour')).tourId,KED);
  assert.equal((await r.resolve('book pink city')).tourId,PINK);
  assert.equal(await r.resolve('any heritage tours?'),null);
  assert.equal(await r.resolve('book divine tour'),null);
});
test('multiple packages at the same destination require clarification',async()=>{
  const r=resolver([...catalog,{id:'ked2',slug:'kedarnath-weekend-trip',title:'Kedarnath Weekend Trip'}]);
  assert.equal(await r.resolve('book Kedarnath tour'),null);
  assert.equal((await r.resolveDetailed('book Kedarnath tour')).ambiguous,true);
  assert.equal((await r.resolve('book Kedarnath Divine Yatra 2027')).tourId,KED);
  assert.equal(await r.resolve('book Kedarnath and Pink City tours'),null);
});
async function run(question, focusTourId=null, rows=catalog, memory=null) {
  const calls=[];
  const deps={
    db:{queryOne:async(_sql,[id])=>rows.find(t=>t.id===id)},
    tours:{listTours:async({q})=>{
      calls.push(['search',q]);const items=rows.filter(t=>!q||t.title.toLowerCase().includes(q.toLowerCase()));
      return {items,total:items.length};
    }},
    booking:{getCalendar:async()=>[{date:addDays(istDate(new Date()),2),isOpen:true,availableSeats:4,slotId:'slot'}],
      quote:async({tourId})=>{calls.push(['quote',tourId]);return {totalAmount:rows.find(t=>t.id===tourId).base_price,breakdown:{lines:[]}};}},
    offers:{activeCampaigns:async()=>[]}
  };
  const graph=buildAssistantGraph({tools:buildTools(deps),resolveTour:resolver(rows),llm:{configured:false,stream:async()=>''}});
  const events=[];
  const state=await graph.invoke({question,history:[],context:{tourId:null,focusTourId,user:null,memory}},
    {configurable:{emit:(event,data)=>events.push({event,data})}});
  return {state,calls,blocks:events.filter(e=>e.event==='ui').flatMap(e=>e.data)};
}
test('exact reported sentence routes directly to a Kedarnath quote, even after Jaipur focus',async()=>{
  for(const focus of [null,PINK]){
    const r=await run('I want to book Kedarnath tour',focus);
    assert.equal(r.state.context.tourId,KED);
    assert.deepEqual(r.calls,[['quote',KED]]);
    assert.equal(r.blocks[0].type,'quote');
    assert.equal(r.blocks[0].tourId,KED);
    assert.equal(r.blocks[0].totalAmount,'16999.00');
  }
});
test('ambiguous destination lists only matching tours, never prior focus quote',async()=>{
  const r=await run('I want to book Kedarnath tour',PINK,[...catalog,{id:'ked2',slug:'kedarnath-weekend-trip',title:'Kedarnath Weekend Trip',base_price:'1000'}]);
  assert.equal(r.state.context.tourId,null);
  assert.deepEqual(r.calls,[['search','Kedarnath']]);
  assert.deepEqual(r.blocks[0].tours.map(t=>t.id),[KED,'ked2']);
});
test('unknown explicitly named tour does not quote or show unrelated tours',async()=>{
  const r=await run('I want to book Goa tour',PINK);
  assert.deepEqual(r.calls,[['search','Goa']]);
  assert.equal(r.blocks.length,0);
  assert.match(r.state.answer,/No published tour matched/);
});
test('existing tour selection still works when no new destination is named',async()=>{
  const r=await run('book this tour',KED);
  assert.deepEqual(r.calls,[['quote',KED]]);
});

test('unresolved booking choice cannot reuse stale focus on a later generic request',async()=>{
  const first=await run('I want to book Goa tour',PINK);
  assert.equal(first.state.memory.pendingAction,'choose_tour');
  const second=await run('book this tour',PINK,catalog,first.state.memory);
  assert.equal(second.state.context.tourId,null);
  assert.equal(second.calls[0][0],'search');
});
