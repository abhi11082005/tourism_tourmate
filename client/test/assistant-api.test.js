import test from 'node:test';
import assert from 'node:assert/strict';

// Exercise the actual browser API entry points with controlled network/storage
// and realistic server UUIDs, without contacting production or making bookings.
const KEY='tourmate.assistant.conversation';
const A='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const B='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const guestKey='abcdefghijklmnopqrstuvwxyz123456';
const store=new Map();
globalThis.localStorage={
  getItem:k=>store.get(k) ?? null,
  setItem:(k,v)=>store.set(k,v),
  removeItem:k=>store.delete(k),
};
const {auth, assistantSession, chatAssistant, loadAssistantHistory, resetAssistantConversation}=await import('../src/lib/api.js');
const realFetch=globalThis.fetch;
const frame=(event,data)=>`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const response=(text)=>new Response(text,{headers:{'content-type':'text/event-stream; charset=utf-8'}});
const good=(id=A,key=guestKey)=>response(frame('meta',{conversationId:id,...(key?{guestKey:key}:{})})+frame('token',{token:'hello'})+frame('done',{}));
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const cleanup=()=>{globalThis.fetch=realFetch;auth.set(null);resetAssistantConversation();store.clear();};
const oldConversation=()=>store.set(KEY,JSON.stringify({conversationId:A,guestKey}));

test('chat preserves issued guest key across turns and emits tokens',async()=>{
  try {
    const bodies=[];const got=[];
    globalThis.fetch=async(_,opts)=>{bodies.push(JSON.parse(opts.body));return good();};
    await chatAssistant({message:'hello'},{onToken:t=>got.push(t)});
    await chatAssistant({message:'again'},{onToken:t=>got.push(t)});
    assert.deepEqual(got,['hello','hello']);
    assert.equal(bodies[0].conversationId,undefined);
    assert.equal(bodies[1].conversationId,A);
    assert.equal(bodies[1].guestKey,guestKey);
  } finally{cleanup();}
});
test('pre-stream conversation 404 retries once with new conversation; later failures do not resend',async()=>{
  try {
    oldConversation();
    const bodies=[];
    globalThis.fetch=async(_,opts)=>{bodies.push(JSON.parse(opts.body));return bodies.length===1?json({error:{message:'Conversation not found'}},404):good(B);};
    await chatAssistant({message:'hello'});
    assert.equal(bodies.length,2);
    assert.equal(bodies[0].conversationId,A);
    assert.equal(bodies[1].conversationId,undefined);
    assert.equal(JSON.parse(store.get(KEY)).conversationId,B);
    bodies.length=0;
    globalThis.fetch=async(_,opts)=>{bodies.push(JSON.parse(opts.body));return response(frame('token',{token:'partial'}));};
    await assert.rejects(chatAssistant({message:'again'}),{code:'ASSISTANT_INTERRUPTED'});
    assert.equal(bodies.length,1);
  } finally{cleanup();}
});
test('HTML success status instead of SSE is an explicit protocol failure', async()=>{
  try {
    globalThis.fetch=async()=>new Response('<html></html>',{headers:{'content-type':'text/html'}});
    await assert.rejects(chatAssistant({message:'hello'}),{code:'ASSISTANT_PROTOCOL'});
  } finally{cleanup();}
});
test('account change invalidates prior conversation and ignores late stream callbacks',async()=>{
  try {
    oldConversation();
    let streamController;
    const body=new ReadableStream({start(c){streamController=c;}});
    globalThis.fetch=async()=>new Response(body,{headers:{'content-type':'text/event-stream'}});
    const got=[];
    const before=assistantSession.snapshot();
    let changes=0;
    const unsub=assistantSession.subscribe(()=>changes++);
    const pending=chatAssistant({message:'old request'},{onToken:t=>got.push(t)});
    auth.set('new-user-token');
    streamController.enqueue(new TextEncoder().encode(frame('meta',{conversationId:A,guestKey})+frame('token',{token:'old private result'})+frame('done',{})));
    streamController.close();
    await pending;
    assert.deepEqual(got,[]);
    assert.equal(store.has(KEY),false);
    assert.equal(assistantSession.snapshot(),before+1);
    assert.equal(changes,1);unsub();
  } finally{cleanup();}
});
test('late 404 from old history cannot clear newer conversation',async()=>{
  try {
    oldConversation();
    let resolveHistory;
    globalThis.fetch=async()=>new Promise(resolve=>{resolveHistory=resolve;});
    const pending=loadAssistantHistory();
    store.set(KEY,JSON.stringify({conversationId:B,guestKey}));
    resolveHistory(json({error:{message:'Conversation not found'}},404));
    assert.deepEqual(await pending,[]);
    assert.equal(JSON.parse(store.get(KEY)).conversationId,B);
  } finally{cleanup();}
});
test('old account history completion is discarded after account change',async()=>{
  try {
    oldConversation();
    let resolveHistory;
    globalThis.fetch=async()=>new Promise(resolve=>{resolveHistory=resolve;});
    const pending=loadAssistantHistory();
    auth.set('second-account');
    resolveHistory(json({messages:[{role:'assistant',text:'private old conversation'}]}));
    assert.deepEqual(await pending,[]);
  } finally{cleanup();}
});
test('private mode keeps a guest conversation in memory when storage is unavailable',async()=>{
  const original=globalThis.localStorage;
  try {
    globalThis.localStorage={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}};
    resetAssistantConversation();
    const bodies=[];globalThis.fetch=async(_,opts)=>{bodies.push(JSON.parse(opts.body));return good();};
    await chatAssistant({message:'hello'});
    await chatAssistant({message:'again'});
    assert.equal(bodies[1].conversationId,A);
    assert.equal(bodies[1].guestKey,guestKey);
  } finally{globalThis.localStorage=original;cleanup();}
});
test('token rotation for same user keeps its existing conversation',()=>{
  try {
    const jwt=(sub,n)=>`sign.${Buffer.from(JSON.stringify({sub,n})).toString('base64url')}.ature`;
    auth.set(jwt(A,1));oldConversation();
    const before=assistantSession.snapshot();
    auth.set(jwt(A,2));
    assert.equal(assistantSession.snapshot(),before);
    assert.equal(JSON.parse(store.get(KEY)).conversationId,A);
  } finally{cleanup();}
});
