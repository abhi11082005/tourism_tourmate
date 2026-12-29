import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAssistantGraph } from '../src/assistant/graph.js';
import { buildTools, selectTools } from '../src/assistant/tools/index.js';
import { heuristicClassify } from '../src/assistant/intent.js';
import { createTourResolver } from '../src/assistant/tourResolver.js';

const tour = { id: 'ked', slug: 'kedarnath-yatra', title: 'Kedarnath Yatra', itinerary: [
  { day: 1, title: 'Arrival' },
  { day: 2, title: 'Road trip', summary: 'Visit the river.', stops: ['River bank'] }
]};
async function run(question, { pageTourId=null, focusTourId=null, rows=[tour], fail=false, history=[] }={}) {
  let lookups=0;
  const db = { query:async()=>({rows}), queryOne:async(sql,[id])=>{
    lookups++;
    assert.match(sql,/WHERE id = \$1 AND is_published/);
    if(fail) throw Error('temporary connection error');
    return rows.find(r=>r.id===id) ?? null;
  }};
  const graph=buildAssistantGraph({tools:buildTools({db,rag:{embed:async()=>assert.fail('exact itinerary must not embed')}}),
    llm:{configured:true,completeJson:async()=>assert.fail('exact itinerary must not call LLM')},resolveTour:createTourResolver({db})});
  const events=[];
  const state=await graph.invoke({question,history,context:{tourId:pageTourId,focusTourId}},{configurable:{emit:(event,data)=>events.push({event,data})}});
  return {state,events,lookups};
}

test('exact itinerary prompts return published day with source when RAG unavailable', async()=>{
  for(const question of ['Tell me the itinerary for day 2 of Kedarnath','What is included on day 2 of the Kedarnath tour','Kedarnath tour me day 2 kya hoga','Kedarnath tour me 2 din kya hoga','Kedarnath tour me 2nd day kya hoga','Kedarnath दिन २ में क्या है?']){
    const {state,events,lookups}=await run(question,{focusTourId:'jaipur'});
    assert.equal(state.intent,'rag',question);
    assert.match(state.answer,/Day 2\nRoad trip\. Visit the river\. River bank/,question);
    assert.doesNotMatch(state.answer,/Arrival/);
    assert.equal(lookups,1);
    assert.equal(state.sources[0].href,'/tours/kedarnath-yatra');
    assert.ok(events.some(e=>e.event==='sources'));
    assert.ok(events.some(e=>e.event==='token'));
  }
});
test('page context and prior booking history never open payment for an exact day',async()=>{
  const r=await run('What is included on day 2?',{pageTourId:tour.id,history:[{role:'assistant',intent:'booking',content:'Choose date'}]});
  assert.match(r.state.answer,/Day 2/);
  assert.deepEqual(r.state.toolResults.map(x=>x.name),['tour_itinerary_day']);
});
test('missing day, ambiguous day range and unknown tour abstain or ask',async()=>{
  for(const question of ['Day 9 of Kedarnath','Day 2 and 3 of Kedarnath','Day 2 of  Goa tour']){
    const r=await run(question,{focusTourId:tour.id});
    assert.deepEqual(r.state.sources,[]);
    assert.doesNotMatch(r.state.answer,/Road trip/);
  }
});
test('ambiguous named tours, database failure, unpublished catalogue do not provide a source',async()=>{
  const duplicate={...tour,id:'ked2',slug:'kedarnath-weekend',title:'Kedarnath Weekend'};
  for(const options of [{rows:[tour,duplicate]},{fail:true},{rows:[],pageTourId:tour.id}]){
    const r=await run('Day 2 of Kedarnath',options);
    assert.deepEqual(r.state.sources,[]);
    assert.doesNotMatch(r.state.answer,/Road trip/);
  }
});
test('whole tour policy, generic RAG and booking keep original routing',()=>{
  for(const [question,expected] of [['What is included?','tour_policies'],['What is the itinerary?','tour_catalogue_section'],['What to carry?','tour_knowledge'],['What is the cancellation policy?','tour_policies']]){
    const {intent}=heuristicClassify(question,{tourId:tour.id});
    assert.equal(selectTools({question,intent,context:{tourId:tour.id}})[0].name,expected);
  }
  assert.equal(heuristicClassify('Book a 2 day tour',{tourId:tour.id}).intent,'booking');
  assert.equal(heuristicClassify('Are seats available on day 2?',{tourId:tour.id}).intent,'live');
});
