import test from 'node:test';
import assert from 'node:assert/strict';
import { readAssistantStream, withAssistantResponse } from '../src/lib/assistantStream.js';

const encoder = new TextEncoder();
function frames(text, step = 3) {
  const bytes = encoder.encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i=0; i<bytes.length; i+=step) controller.enqueue(bytes.slice(i, i+step));
      controller.close();
    },
  });
}

test('SSE decodes multibyte text across chunks, CRLF and multiline JSON, with comments', async () => {
  const events = [];
  const body = frames(': ping\r\nevent: token\r\ndata: {\r\ndata: "token":"₹ नमस्ते 😀"\r\ndata: }\r\n\r\nevent: done\r\ndata: {}\r\n\r\n', 1);
  await readAssistantStream(body, { onEvent: (event, data) => events.push([event,data]) });
  assert.deepEqual(events, [['token', { token: '₹ नमस्ते 😀' }]]);
  assert.equal(body.locked, false);
});
test('SSE supports bare carriage returns and terminal delimiter at EOF', async () => {
  const events = [];
  await readAssistantStream(frames('event: token\rdata: {"token":"a"}\r\revent: done\rdata: {}\r\r',1),
    { onEvent: (event, data) => events.push([event,data]) });
  assert.deepEqual(events, [['token',{token:'a'}]]);
});
test('done immediately ends stream and cancels open reader', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(c) { c.enqueue(encoder.encode('event: done\ndata: {}\n\n')); },
    cancel() { cancelled = true; },
  });
  await readAssistantStream(stream);
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});
test('EOF before done means an interrupted answer, even when text arrived', async () => {
  const got=[];
  const stream=frames('event: token\ndata: {"token":"partial"}\n\n');
  await assert.rejects(readAssistantStream(stream,{onEvent: (name,data)=>got.push(data.token)}),
    {code:'ASSISTANT_INTERRUPTED'});
  assert.deepEqual(got,['partial']);
  assert.equal(stream.locked,false);
});
test('malformed frame and server errors surface without silent success', async () => {
  await assert.rejects(readAssistantStream(frames('event: token\ndata: {oops}\n\n')), {code:'ASSISTANT_PROTOCOL'});
  await assert.rejects(readAssistantStream(frames('event: error\ndata: {"message":"Assistant unavailable"}\n\nevent: done\ndata: {}\n\n')),
    {code:'ASSISTANT_STREAM',message:'Assistant unavailable'});
});
test('idle timeout releases stalled stream reader', async () => {
  let cancelled=false;
  const stream=new ReadableStream({ cancel(){cancelled=true;} });
  await assert.rejects(readAssistantStream(stream,{idleTimeoutMs:10}),{code:'ASSISTANT_TIMEOUT'});
  assert.equal(cancelled,true);
  assert.equal(stream.locked,false);
});
test('user abort cancels pending stream and retains AbortError',async()=>{
  let cancelled=false;
  const controller=new AbortController();
  const stream=new ReadableStream({cancel(){cancelled=true;}});
  const result=readAssistantStream(stream,{signal:controller.signal});
  controller.abort();
  await assert.rejects(result,{name:'AbortError'});
  assert.equal(cancelled,true);
});
test('connection timeout rejects if server never sends headers', async () => {
  const waitForAbort = signal => new Promise((resolve,reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true}));
  await assert.rejects(withAssistantResponse(waitForAbort,{timeoutMs:10},()=>{}),{code:'ASSISTANT_TIMEOUT'});
});
test('user stop during initial connection remains AbortError', async () => {
  const controller=new AbortController();
  const waitForAbort=signal=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  const result=withAssistantResponse(waitForAbort,{signal:controller.signal},()=>{});
  controller.abort();
  await assert.rejects(result,{name:'AbortError'});
});
