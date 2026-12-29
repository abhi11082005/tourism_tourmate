import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteSignature, validateAssistantQuote, canHoldAssistantQuote, assistantQuoteOfferStatus, conflictAvailability } from '../src/lib/assistantQuote.js';

const input={slotId:'departure-a',seatCount:2,selected:{ac:true}};
const signature=quoteSignature(input);
const quote=validateAssistantQuote('2000.00',[{label:'Base price',amount:'2000'}],signature);
const good={...input,chosenDate:{slotId:'departure-a',seatsLeft:3},soldOut:new Set(),quote,signature,
  pending:false,error:null,holding:false};
test('only the exact verified current price and capacity authorize Hold',()=>{
  assert.equal(canHoldAssistantQuote(good),true);
  for(const patch of [
    { pending:true },{error:'Network failure'},{holding:true},{quote:null},
    { slotId:null },{ chosenDate:null },{chosenDate:{slotId:'departure-b',seatsLeft:3}},
    { chosenDate:{slotId:'departure-a',seatsLeft:1}}, {soldOut:new Set(['departure-a'])},
    {seatCount:0},{seatCount:21},
    {signature:quoteSignature({...input,seatCount:3})},
    {signature:quoteSignature({...input,selected:{ac:false}})},
    {signature:quoteSignature({...input,slotId:'departure-b'})},
  ]) assert.equal(canHoldAssistantQuote({...good,...patch}),false,JSON.stringify(patch));
});
test('selection fingerprints ignore order and unselected options',()=>{
 assert.equal(quoteSignature({...input,selected:{ac:true,meal:'',other:false}}),signature);
 assert.equal(quoteSignature({...input,selected:{meal:'veg',ac:true}}),quoteSignature({...input,selected:{ac:true,meal:'veg'}}));
});
test('invalid response cannot become a verified price',()=>{
 for(const [total,lines] of [[null,[]],['',quote.lines],['NaN',quote.lines],[-5,quote.lines],[100,null],[100,[{label:'Base'}]]])
   assert.throws(()=>validateAssistantQuote(total,lines,signature),/could not be verified/);
});

test('quote total must match the supplied breakdown',()=>{
  assert.throws(()=>validateAssistantQuote('3000',[{label:'Base',amount:'2000'}],signature),/breakdown could not be verified/);
});
const promo={id:'p1',discountPercent:10};
const offerBase={advertised:promo,hasMetadata:true,activeCampaign:promo,isPending:false,isError:false,refreshState:'initial'};
test('advertised offers require verification; no advertised or cached offer need not block base price',()=>{
  assert.deepEqual(assistantQuoteOfferStatus(offerBase),{needsRefresh:false,unverified:false,campaign:promo});
  assert.equal(assistantQuoteOfferStatus({...offerBase,isPending:true,activeCampaign:null}).unverified,true);
  assert.equal(assistantQuoteOfferStatus({...offerBase,isError:true,activeCampaign:null}).unverified,true);
  assert.equal(assistantQuoteOfferStatus({...offerBase,isError:true}).campaign,null);
  assert.equal(assistantQuoteOfferStatus({...offerBase,isError:true,advertised:null,activeCampaign:null}).unverified,false);
});
test('mismatched offer cache refetches once; rejected campaign cannot be reused',()=>{
  const missing={...offerBase,activeCampaign:null};
  assert.deepEqual(assistantQuoteOfferStatus(missing),{needsRefresh:true,unverified:true,campaign:null});
  assert.deepEqual(assistantQuoteOfferStatus({...missing,refreshState:'checked'}),{needsRefresh:false,unverified:false,campaign:null});
  assert.equal(assistantQuoteOfferStatus({...offerBase,rejectedCampaignId:'p1'}).unverified,true);
  assert.equal(assistantQuoteOfferStatus({...offerBase,activeCampaign:{id:'p2',discountPercent:5},refreshState:'checked',rejectedCampaignId:'p1'}).unverified,false);
});

test('only confirmed zero is sold out; party-size conflict retains available seats',()=>{
  assert.equal(conflictAvailability({status:409,details:{availableSeats:0}}),0);
  assert.equal(conflictAvailability({status:409,details:{availableSeats:2}}),2);
  assert.equal(conflictAvailability({status:409,details:{availableSeats:null}}),null);
  assert.equal(conflictAvailability({status:409}),null);
  assert.equal(conflictAvailability({status:500,details:{availableSeats:0}}),null);
});
