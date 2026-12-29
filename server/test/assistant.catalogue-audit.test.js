import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAssistantGraph } from '../src/assistant/graph.js';
import { buildTools } from '../src/assistant/tools/index.js';
import { createTourResolver } from '../src/assistant/tourResolver.js';
import { extractEntities } from '../src/assistant/intent.js';

const pink = {id:'pink',title:'Pink City Heritage Trail',slug:'pink-city-heritage-trail',overview:'Explore Jaipur and its forts.',
  base_price:8499,duration_days:3,duration_nights:2, itinerary:[{day:1,title:'Hawa Mahal',stops:['Hawa Mahal']},{day:2,title:'Amber Fort',summary:'Sunset at Nahargarh',stops:['Amber Fort','Nahargarh']}]};
const ked = {id:'ked',title:'Kedarnath Divine Yatra 2027',slug:'kedarnath-divine-yatra-2027',overview:'A pilgrimage in Uttarakhand.',
  base_price:16999,duration_days:7,duration_nights:6, itinerary:[
    {day:1,title:'Arrival',stops:['Ganga Aarti']},
    {day:2,title:'Devprayag',summary:'Visit two sacred places.',stops:['Devprayag Sangam','Vishwanath Temple']},
    {day:5,title:'Darshan',stops:['Kedarnath Temple','Nearby market']}
  ],inclusions:['Hotel stay','Breakfast'],exclusions:['Helicopter service'],refund_policy:[{daysBefore:7,refundPercent:70}]};

function harness({rows=[pink,ked], llm={configured:true,completeJson:async()=>assert.fail('structured requests must not invoke LLM')}, dbFailure=false}={}) {
  const calls=[];
  const db={
    query:async(sql)=>{
      assert.match(sql,/is_published/); return {rows};
    },
    queryOne:async(sql,args)=>{
      calls.push({name:'db',sql,args});
      assert.match(sql,/WHERE id = \$1 AND is_published/);
      if(dbFailure) throw Error('connection unavailable');
      return rows.find(r=>r.id===args[0]) ?? null;
    }
  };
  const tours={listTours:async (args)=>{
    calls.push({name:'listTours',args});
    let items=rows.filter(t=>!args.q||[t.title,t.overview].join(' ').toLowerCase().includes(args.q.toLowerCase()));
    if(args.maxPrice!=null)items=items.filter(t=>t.base_price<=args.maxPrice);
    if(args.maxDays!=null)items=items.filter(t=>t.duration_days<=args.maxDays);
    return {items:items.slice(0,args.limit),total:items.length};
  }};
  const graph=buildAssistantGraph({tools:buildTools({db,tours,rag:{embed:async()=>{calls.push({name:'embed'});throw Error('provider unavailable');}},
    booking:{quote:async()=>assert.fail('no quote in factual/discovery journey')},offers:{activeCampaigns:async()=>[]}}),resolveTour:createTourResolver({db}),llm});
  async function turn(question,context={},history=[]){
    const events=[];
    const state=await graph.invoke({question,history,context:{tourId:null,focusTourId:null,...context}}, {configurable:{emit:(event,data)=>events.push({event,data})}});
    return {state,events};
  }
  return {turn,calls,tours};
}

test('full itinerary English and Hinglish are direct from current catalogue even with failed embedding/model',async()=>{
  for (const question of ['show me the full itinerary for Kedarnath', 'Kedarnath tour ki poori itinerary batao','What is Kedarnath itinerary?']){
    const h=harness();
    const {state}=await h.turn(question,{focusTourId:pink.id});
    assert.equal(state.toolResults[0].name,'tour_catalogue_section',question);
    assert.match(state.answer,/Day 1\nArrival/,question);
    assert.match(state.answer,/Day 2\nDevprayag/,question);
    assert.match(state.answer,/Day 5\nDarshan/,question);
    assert.ok(state.sources.every(s=>s.href==='/tours/kedarnath-divine-yatra-2027'),question);
    assert.ok(h.calls.every(c=>c.name!=='embed'));
  }
});

test('direct whole itinerary with no tour asks which one; no arbitrary cross-tour facts',async()=>{
  const {state}=await harness().turn('What is the itinerary?');
  assert.match(state.answer,/Which tour/);
  assert.deepEqual(state.sources,[]);
  assert.equal(state.memory.pendingAction,'choose_tour');
});

test('explicit temple request returns only documented matching stop labels',async()=>{
  const {state}=await harness().turn('What temples do we visit on this trip?',{tourId:ked.id});
  assert.match(state.answer,/Vishwanath Temple/);
  assert.match(state.answer,/Kedarnath Temple/);
  assert.doesNotMatch(state.answer,/Nearby market|Ganga Aarti|Amber Fort/);
  assert.ok(state.sources.every(s=>s.href==='/tours/kedarnath-divine-yatra-2027'));
  const empty=await harness().turn('What temples do we visit on this trip?',{tourId:pink.id});
  assert.match(empty.state.answer,/could not find verified/);
  assert.deepEqual(empty.state.sources,[]);
});

test('duration requests are exact catalogue facts, not seats or quote',async()=>{
  for(const question of ['How many days is Kedarnath tour?','Kedarnath kitne din ka hai?','What is Kedarnath duration?']){
    const {state}=await harness().turn(question);
    assert.equal(state.toolResults[0].name,'tour_catalogue_section');
    assert.match(state.answer,/7 day\(s\) \/ 6 night\(s\)/);
  }
});

test('policy responses distinguish exclusions and keep refund ladder independent of inventory',async()=>{
  for (const [question,re] of [
    ['What is the cancellation policy before departure for Kedarnath?',/70% refund if cancelled at least 7 days before departure/],
    ['What is not included in Kedarnath tour?',/Not included: Helicopter service/],
    ['Kedarnath tour me kya shamil hai?',/Included: Hotel stay, Breakfast/]
  ]) {
    const {state}=await harness().turn(question);
    assert.equal(state.toolResults[0].name,'tour_policies',question);
    assert.match(state.answer,re,question);
    assert.equal(state.sources[0].href,'/tours/kedarnath-divine-yatra-2027');
  }
});

test('unique destination alias resolves factual request and becomes next-turn context',async()=>{
  const h=harness();
  const first=await h.turn('What is included on day 2 of the Jaipur tour?',{tourId:ked.id,focusTourId:ked.id});
  assert.match(first.state.answer,/Amber Fort/);
  assert.doesNotMatch(first.state.answer,/Devprayag/);
  assert.equal(first.state.memory.selectedTourId,pink.id);
  assert.equal(first.state.sources[0].href,'/tours/pink-city-heritage-trail');
  const next=await h.turn('Day 1?',{memory:first.state.memory},[{role:'assistant',intent:'rag',content:first.state.answer}]);
  assert.match(next.state.answer,/Hawa Mahal/);
});

test('unresolved explicit request never answers stale tour; ambiguity clears focus until choice',async()=>{
  const h=harness();
  for(const question of ['day 2 of Goa tour','What is Goa tour itinerary?','Goa tour refund policy']){
    const {state}=await h.turn(question,{tourId:ked.id,focusTourId:ked.id});
    assert.match(state.answer,/Which tour/);
    assert.deepEqual(state.sources,[]);
    assert.doesNotMatch(state.answer,/Kedarnath/);
    const next=await h.turn('day 1?',{focusTourId:ked.id,memory:state.memory});
    assert.match(next.state.answer,/Which tour/);
    assert.deepEqual(next.state.sources,[]);
  }
  const alt={...pink,id:'pink2',slug:'jaipur-weekend',title:'Jaipur Weekend Escape'};
  const {state}=await harness({rows:[pink,alt,ked]}).turn('Full itinerary for Jaipur');
  // Named "Jaipur" title resolves the distinctive title; a descriptive alias only
  // may never auto-pick if both catalogue matches have no exact title token.
  assert.equal(state.context.tourId,alt.id);
  const collision={...pink,id:'pink3',slug:'pink-forts',title:'Amazing Forts'};
  const ambiguous=await harness({rows:[pink,collision,ked]}).turn('Full itinerary for Jaipur');
  assert.match(ambiguous.state.answer,/Which tour/);
  assert.deepEqual(ambiguous.state.sources,[]);
});

test('malformed or unavailable catalogue data does not masquerade as evidence',async()=>{
  for (const rows of [[],[{...ked,slug:'//evil.test'}],[{...ked,itinerary:[]}],[{...ked,itinerary:[{day:2,title:'A'},{day:2,title:'B'}]}]]) {
    const {state}=await harness({rows}).turn('Full itinerary',{tourId:ked.id});
    assert.deepEqual(state.sources,[]);
  }
  const {state}=await harness({dbFailure:true}).turn('Kedarnath full itinerary');
  assert.deepEqual(state.sources,[]);
  assert.match(state.answer,/not reachable|could not verify/);
});

test('unsupported specific itinerary questions still use generic RAG and abstain on outage',async()=>{
  const h=harness({llm:{configured:false}});
  const result=await h.turn('What should I wear on this trip?',{tourId:ked.id});
  assert.equal(result.state.toolResults[0].name,'tour_knowledge');
  assert.match(result.state.answer,/could not verify|not reachable/);
  assert.deepEqual(result.state.sources,[]);
  assert.ok(h.calls.some(c=>c.name==='embed'));
});

test('filter extraction retains destination + price cap; no alternate catalogue when constrained query is empty',async()=>{
  const h=harness({llm:{configured:false}});
  const {state}=await h.turn('cheapest Jaipur tours under ₹10,000');
  assert.match(state.answer,/Pink City/);
  assert.doesNotMatch(state.answer,/Kedarnath/);
  assert.deepEqual(h.calls.find(c=>c.name==='listTours').args,{q:'Jaipur',maxPrice:10000,maxDays:undefined,sort:'price_asc',limit:5});
  const no=harness({llm:{configured:false}});
  const empty=await no.turn('find Goa tours under 5000');
  assert.match(empty.state.answer,/No published tour matched/);
  assert.equal(no.calls.filter(c=>c.name==='listTours').length,1);
  assert.deepEqual(empty.state.toolResults[0].data.tours,[]);
  const limits=extractEntities('find tours under 3 days');
  assert.equal(limits.maxPrice,undefined);
  assert.equal(limits.maxDays,3);
});

test('compare incomplete, duplicated and ambiguous requests never silently pick popular tours',async()=>{
  const h=harness({llm:{configured:false}});
  for(const question of ['Compare Jaipur','Compare Jaipur and Jaipur']){
    const {state}=await h.turn(question);
    assert.match(state.answer,/at least two different published tours/);
    assert.ok(!state.sources.length);
  }
  assert.equal(h.calls.length,0);
  const {state}=await h.turn('Jaipur vs Kedarnath');
  assert.match(state.answer,/Pink City/);
  assert.match(state.answer,/Kedarnath/);
  const alt={...pink,id:'pink2',slug:'jaipur-weekend',title:'Jaipur Weekend'};
  const ambiguous=await harness({rows:[pink,alt,ked],llm:{configured:false}}).turn('Compare Jaipur and Kedarnath');
  assert.match(ambiguous.state.answer,/Multiple tours matched/i);
});

test('generic specific RAG never queries the old tour after a different unrecognized explicit destination',async()=>{
  const h=harness({llm:{configured:false}});
  const {state}=await h.turn('What to carry for Goa tour?',{tourId:ked.id,focusTourId:ked.id});
  assert.match(state.answer,/Which tour/);
  assert.deepEqual(state.sources,[]);
  assert.ok(!h.calls.some(c=>c.name==='embed'));
});

test('generic tour reference preserves current tour for inclusion questions',async()=>{
  const h=harness();
  const {state}=await h.turn('Is food included in this tour?',{tourId:ked.id});
  assert.match(state.answer,/Included: Hotel stay, Breakfast/);
  assert.equal(state.sources[0].href,'/tours/kedarnath-divine-yatra-2027');
  assert.ok(!h.calls.some(c=>c.name==='listTours'));
  const both=await h.turn('What are the inclusions and exclusions?',{tourId:ked.id});
  assert.match(both.state.answer,/Included: Hotel stay, Breakfast/);
  assert.match(both.state.answer,/Not included: Helicopter service/);
});

test('overview alias retrieves current row rather than teaser, and 10k means 10000 INR',async()=>{
  const h=harness({llm:{configured:false}});
  const {state}=await h.turn('Show me full overview of Jaipur',{focusTourId:ked.id});
  assert.match(state.answer,/Explore Jaipur and its forts/);
  assert.equal(state.memory.selectedTourId,pink.id);
  assert.ok(state.sources.some(s=>s.href==='/tours/pink-city-heritage-trail'));
  const budget=await h.turn('cheapest Jaipur tours under 10k');
  assert.match(budget.state.answer,/Pink City/);
  const request=h.calls.filter(c=>c.name==='listTours').at(-1).args;
  assert.equal(request.maxPrice,10000);assert.equal(request.q,'Jaipur');
});

test('comparison shorthand Hindi/English and excessive terms are explicitly handled',async()=>{
  const h=harness({llm:{configured:false}});
  for(const q of ['Jaipur aur Kedarnath compare karo','Difference between Jaipur and Kedarnath']){
    const {state}=await h.turn(q);
    assert.match(state.answer,/Pink City/,q);assert.match(state.answer,/Kedarnath/,q);
  }
  const {state}=await h.turn('Compare Jaipur and Kedarnath and Goa and Manali');
  assert.match(state.answer,/up to three/);
  assert.deepEqual(state.sources,[]);
});
