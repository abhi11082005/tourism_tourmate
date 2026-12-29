import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bookingTools } from '../src/assistant/tools/booking.js';
import { liveTools } from '../src/assistant/tools/live.js';
import { buildTools } from '../src/assistant/tools/index.js';
import { buildAssistantGraph } from '../src/assistant/graph.js';
import { computeQuote } from '../src/services/pricing.service.js';
import { addDays, istDate, resolveDateRange, extractEntities, classifyIntent } from '../src/assistant/intent.js';

const today = istDate();
const tomorrow = addDays(today, 1);
const context = { tourId: 'tour-1', user: null };
const tour = { title: 'Tour One', slug: 'tour-one', base_price: '8499.00', options: { ac: { type: 'boolean', pricePerSeat: 200 } } };
const slot = (day, availableSeats=5) => ({ slotId: 'slot-' + day, date: day, priceModifier:'100', availableSeats, isOpen:true });
const far = addDays(today, 400);
function fixture({ calendar=[], unpublished=false, ownedRef=true, quoteThrows=false } = {}) {
  const calls = [];
  const deps = {
    db: { queryOne: async (sql, params) => {
      calls.push({ fn:'queryOne', sql, params });
      return sql.includes('FROM bookings') ? (ownedRef ? {id:'owned-uuid'} : null) : unpublished ? null : tour;
    } },
    booking: {
      getCalendar: async ({from,to}) => { calls.push({fn:'calendar', from,to}); return calendar.filter(s => s.date >= from && s.date <= to); },
      quote: async (args) => {
        calls.push({fn:'quote', args});
        if (quoteThrows) throw new Error('fetch failed');
        return computeQuote({ tour, seatCount:args.seatCount, priceModifier: args.slotId ? 100 : 0 });
      },
      getCheckoutState: async (args) => {
        calls.push({fn:'checkoutState', args});
        return { booking:{id:args.bookingId, reference:'TM-1234ABCD', tour_title:tour.title, status:'PENDING', seat_count:1,total_amount:'8499.00'}, secondsLeft:50, holdActive:true };
      },
    },
    offers: {
      activeCampaigns: async () => [{id:'campaign-fixture',name:'Holiday', discountPercent:15}],
      validateCoupon: async ({couponCode,orderTotal}) => { calls.push({fn:'coupon',couponCode,orderTotal}); return {coupon:{code:couponCode},discountAmount:100,finalAmount:Number(orderTotal)-100}; },
    },
  };
  return { deps, calls, tool: (name) => [...bookingTools(deps), ...liveTools(deps)].find(t=>t.name===name) };
}
const range = day => ({from:day,to:day});

test('far future quote queries only current window plus the exact selected day, never the entire intervening calendar', async () => {
  const f = fixture({calendar:[slot(tomorrow), slot(far)]});
  const r = await f.tool('price_quote').run(context,{seatCount:2,dateRange:range(far)});
  assert.deepEqual(f.calls.filter(x=>x.fn==='calendar').map(({from,to})=>({from,to})), [{from:today,to:addDays(today,45)},range(far)]);
  assert.equal(r.data.seatCount,2);
  assert.equal(r.data.totalAmount,'17198.00');
  assert.equal(r.data.campaign.payable, String(17198 - Math.floor(17198 * .15)));
  assert.deepEqual(r.ui[0].campaign, { id:'campaign-fixture', discountPercent:15 });
  assert.ok(r.ui[0].dates.some(d=>d.slotId===r.ui[0].slotId));
});

test('selected departure remains in the date chips even if beyond the first ten listed dates', async () => {
  const calendar=Array.from({length:16},(_,i)=>slot(addDays(today,i+1)));
  const selected=calendar.at(-1);
  const f=fixture({calendar});
  const r=await f.tool('price_quote').run(context,{seatCount:2,dateRange:range(selected.date)});
  assert.equal(r.ui[0].dates.length,10);
  assert.ok(r.ui[0].dates.some(d=>d.slotId===selected.slotId));
  assert.equal(r.data.date,selected.date);
});

test('explicit sold-out date reports zero available; quote remains an estimate, not a reservation', async () => {
  const f=fixture({calendar:[slot(tomorrow,0)]});
  const r=await f.tool('price_quote').run(context,{seatCount:2,dateRange:range(tomorrow)});
  assert.equal(r.data.seatsLeft,0); assert.equal(r.ui[0].dates[0].seatsLeft,0);
  assert.ok(!('bookingId' in r.data));
});

test('a closed or missing date never produces a quote or card', async () => {
  const f=fixture({calendar:[{...slot(tomorrow),isOpen:false}]});
  const r=await f.tool('price_quote').run(context,{dateRange:range(tomorrow)});
  assert.equal(r.data.noDeparture,tomorrow); assert.equal(r.ui,undefined);
  assert.equal(f.calls.some(x=>x.fn==='quote'),false);
});

test('stale resolver draft is refused before looking up calendar or price', async () => {
  const f=fixture({unpublished:true});
  const r=await f.tool('price_quote').run(context,{seatCount:1});
  assert.equal(r.data.needsTour,true);
  assert.equal(f.calls.some(x=>['calendar','quote'].includes(x.fn)),false);
});

test('past stored dates cannot trigger a new quote or inventory call', async () => {
  const f=fixture(); const past=addDays(today,-1);
  const quote=await f.tool('price_quote').run(context,{dateRange:range(past)});
  assert.equal(quote.data.noDeparture,past);
  const availability=await f.tool('seat_availability').run(context,{dateRange:range(past)});
  assert.match(availability.data.dateProblem.message,/passed/);
  assert.equal(f.calls.some(x=>['calendar','quote'].includes(x.fn)),false);
});

test('invalid explicit seat values never silently become one seat or a suffix', () => {
  for (const q of ['book 0 people','book 21 people','book 100 seats','book -2 seats','book 2.5 adults','how much for 100','book २१ लोग']) {
    assert.equal(extractEntities(q).seatProblem,true,q);
    assert.equal(extractEntities(q).seatCount,undefined,q);
  }
  for (const q of ['price for 2 people','book for 2','book २ लोग','book 2 log']) assert.equal(extractEntities(q).seatCount,2,q);
  assert.equal(extractEntities('for 2 days').seatCount,undefined);
  assert.equal(extractEntities('for 2 Jan').seatCount,undefined);
});

test('all monetary and inventory tools reject invalid seats without touching services', async () => {
  const f=fixture();
  for (const name of ['price_quote','seat_availability','check_coupon']) {
    for (const n of [0,-2,2.5,21]) {
      const r=await f.tool(name).run(context,{seatCount:n,couponCode:'SAVE10'});
      assert.equal(r.data.seatProblem,true,name+':'+n);
    }
  }
  assert.deepEqual(f.calls,[]);
});

test('standalone seat change keeps checkout intent, and invalid ask never inherits a prior count', async () => {
  const history=[{role:'assistant',intent:'booking',content:'Choose a date'}];
  const llm={configured:false};
  const memory={passengerCount:5,lastIntent:'booking'};
  for (const q of ['3 seats','for 3 people','3 log','३ लोग']) {
    const r=await classifyIntent({question:q,history,memory,context,llm});assert.equal(r.intent,'booking',q);assert.equal(r.entities.seatCount,3,q);
  }
  const r=await classifyIntent({question:'21 seats',history,memory,context,llm});
  assert.equal(r.intent,'booking');assert.ok(r.entities.seatProblem);assert.equal(r.entities.seatCount,undefined);
});

test('real graph: invalid party answers with a clarification, no quote card or service call', async () => {
  const f=fixture(); const graph=buildAssistantGraph({tools:buildTools(f.deps),llm:{configured:false}});
  const events=[];
  const r=await graph.invoke({ question:'book for 21 people',history:[],context },{configurable:{emit:(e,d)=>events.push({e,d})}});
  assert.match(r.answer,/1 to 20/);
  assert.equal(r.memory.pendingAction,'provide_seats');
  assert.equal(events.some(x=>x.e==='ui'),false);
  assert.equal(f.calls.some(x=>x.fn==='quote'),false);
});

test('booking reference never performs a lookup for guests or users without ownership', async () => {
  const guest=fixture(); const r=await guest.tool('checkout_state').run(context,{bookingRef:'TM-1234ABCD'});
  assert.ok(r.data.requiresAuth);assert.deepEqual(guest.calls,[]);
  const nonOwner=fixture({ownedRef:false});
  const b=await nonOwner.tool('checkout_state').run({...context,user:{id:'other'}},{bookingRef:'TM-1234ABCD'});
  assert.ok(b.data.managementNotFound);assert.equal(nonOwner.calls.some(x=>x.fn==='checkoutState'),false);
  assert.deepEqual(nonOwner.calls[0].params,['other','TM-1234ABCD']);
});

test('checkout reference maps to owned booking ID and the service checks the same user again', async () => {
  const f=fixture(); const r=await f.tool('checkout_state').run({...context,user:{id:'owner'}},{bookingRef:'TM-1234ABCD'});
  assert.deepEqual(f.calls[0].params,['owner','TM-1234ABCD']);
  assert.deepEqual(f.calls[1].args,{bookingId:'owned-uuid',userId:'owner'});
  assert.equal(r.ui[0].bookingId,'owned-uuid');
});

test('real graph: booking reference follow-up uses the checkout state, not a tour search', async () => {
  const f=fixture(); const graph=buildAssistantGraph({tools:buildTools(f.deps),llm:{configured:false}});
  const r=await graph.invoke({question:'TM-1234ABCD',history:[{role:'assistant',content:'Which booking?',intent:'booking'}],context:{...context,user:{id:'owner'}}});
  assert.match(r.answer,/TM-1234ABCD/);
  assert.equal(f.calls.some(x=>x.fn==='checkoutState'),true);
});

test('next weekend resolves as the following weekend and never to an unspecified date', () => {
  assert.deepEqual(resolveDateRange('next weekend',new Date('2026-12-29T08:00:00Z')),{from:'2027-01-09',to:'2027-01-10'});
  assert.deepEqual(resolveDateRange('next weekend',new Date('2027-01-03T08:00:00Z')),{from:'2027-01-09',to:'2027-01-10'});
});

test('explicit booking reference status request routes to an owner-scoped read, even without history', async () => {
  const f=fixture();const graph=buildAssistantGraph({tools:buildTools(f.deps),llm:{configured:false}});
  const r=await graph.invoke({question:'Track TM-1234ABCD',history:[],context:{...context,user:{id:'owner'}}});
  assert.match(r.answer,/TM-1234ABCD/);
  assert.equal(f.calls.some(x=>x.fn==='checkoutState'),true);
});

test('multiple explicit departure dates are clarified rather than quoting the first', async () => {
  const f=fixture();
  const graph=buildAssistantGraph({tools:buildTools(f.deps),llm:{configured:false}});
  const question='book on ' + tomorrow + ' or ' + addDays(today,2);
  const r=await graph.invoke({question,history:[],context});
  assert.match(r.answer,/multiple travel dates/);
  assert.equal(f.calls.some(x=>x.fn==='calendar'||x.fn==='quote'),false);
});

test('availability prioritizes a viable departure beyond the first 10, preserving actual inventory', async () => {
  const calendar=Array.from({length:12},(_,i)=>slot(addDays(today,i+1),i===11?4:1));
  const f=fixture({calendar});
  const r=await f.tool('seat_availability').run(context,{seatCount:4});
  assert.equal(r.data.partyFitsAny,true);
  assert.equal(r.data.dates.length,10);
  assert.ok(r.data.dates.some(d=>d.date===calendar.at(-1).date&&d.seatsLeft===4&&d.fitsParty));
});

test('real graph: party cannot fit any displayed departure and answer says so, not sold out', async () => {
  const f=fixture({calendar:[slot(tomorrow,2)]});
  const graph=buildAssistantGraph({tools:buildTools(f.deps),llm:{configured:false}});
  const r=await graph.invoke({question:'are 4 seats available tomorrow?',history:[],context});
  assert.match(r.answer,/No open date.+4 seats together/);
  assert.doesNotMatch(r.answer,/sold out/i);
});

test('real guest graph: payment, booking and ticket status ask for sign-in without unrelated tours', async () => {
  for (const question of ['What is my payment status?', 'Booking status', 'Track my ticket','Status of my booking']) {
    const f=fixture();
    const graph=buildAssistantGraph({tools:buildTools(f.deps),llm:{configured:false}});
    const r=await graph.invoke({question,history:[],context});
    assert.match(r.answer,/sign in/i,question);
    assert.equal(r.toolResults[0].name,'checkout_state',question);
    assert.deepEqual(f.calls,[],question);
  }
});

test('signed-in payment status without reference asks for the account booking reference', async () => {
  const f=fixture();const graph=buildAssistantGraph({tools:buildTools(f.deps),llm:{configured:false}});
  const r=await graph.invoke({question:'What is my payment status?',history:[],context:{...context,user:{id:'owner'}}});
  assert.match(r.answer,/booking reference or id/i);
  assert.deepEqual(f.calls,[]);
});

test('public campaign availability matches checkout accepting only commenced, unexpired campaigns', () => {
  const offer=readFileSync(new URL('../src/services/offers.service.js',import.meta.url),'utf8');
  const checkout=readFileSync(new URL('../src/services/booking.service.js',import.meta.url),'utf8');
  for (const source of [offer,checkout]) {
    assert.match(source,/AND starts_at <= NOW\(\)/);
    assert.match(source,/AND \(ends_at IS NULL OR ends_at > NOW\(\)\)/);
  }
});
