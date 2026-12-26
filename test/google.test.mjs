import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GoogleClient,SCOPES } from '../src/google.mjs';
import { GmailRest,decodeEntities } from '../src/mail/gmail-rest.mjs';
import { MemoryStore } from '../src/store.mjs';
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
test('OAuth uses state and PKCE, rejects wrong state, and saves only granted scopes',async t=>{
  const store=new MemoryStore();await store.update(state=>{state.oauth={clientId:'sample.apps.googleusercontent.com',clientSecret:'secret'};});let exchanged;
  const google=new GoogleClient(store,{fetchImpl:async(url,options)=>{
    if(url.includes('/token')){exchanged=new URLSearchParams(options.body);return json({access_token:'access',refresh_token:'refresh',expires_in:3600,scope:SCOPES.read});}
    return json({emailAddress:'alex@example.com'});
  }});t.after(()=>google.close());
  const auth=new URL((await google.beginAuth({send:true})).url),redirect=auth.searchParams.get('redirect_uri');
  assert.equal(auth.searchParams.get('code_challenge_method'),'S256');assert.match(auth.searchParams.get('scope'),/gmail\.compose/);assert.doesNotMatch(auth.searchParams.get('scope'),/gmail\.(?:send|modify)|mail\.google\.com/);
  assert.equal((await fetch(redirect+'?state=wrong&code=code')).status,400);
  const result=await fetch(redirect+'?'+new URLSearchParams({state:auth.searchParams.get('state'),code:'code'}));assert.equal(result.status,200);
  assert.equal(createHash('sha256').update(exchanged.get('code_verifier')).digest('base64url'),auth.searchParams.get('code_challenge'));
  assert.deepEqual(store.read().accounts[0].tokens,{refresh_token:'refresh'},'the access token stays in memory');assert.deepEqual(store.read().accounts[0].scopes,[SCOPES.read]);
  assert.equal(await google.accessToken(store.read().accounts[0].id),'access');
});
test('sign-in started from the desktop app returns to it through an inboxpilot:// link',async t=>{
  const store=new MemoryStore();await store.update(state=>{state.oauth={clientId:'sample.apps.googleusercontent.com',clientSecret:'secret'};});
  const google=new GoogleClient(store,{fetchImpl:async url=>url.includes('/token')?json({access_token:'access',refresh_token:'refresh',expires_in:3600,scope:SCOPES.read}):json({emailAddress:'alex@example.com'})});t.after(()=>google.close());
  const finish=async options=>{const auth=new URL((await google.beginAuth(options)).url);return fetch(auth.searchParams.get('redirect_uri')+'?'+new URLSearchParams({state:auth.searchParams.get('state'),code:'code'}));};
  const desktop=await finish({returnToApp:true}),page=await desktop.text();
  assert.equal(desktop.status,200);assert.match(page,/http-equiv="refresh" content="1;url=inboxpilot:\/\/connected"/);assert.match(page,/href="inboxpilot:\/\/connected"/);assert.match(page,/alex@example\.com is connected/);
  assert.doesNotMatch(desktop.headers.get('content-security-policy'),/script-src/);
  const browser=await (await finish({})).text();
  assert.doesNotMatch(browser,/inboxpilot:\/\//);assert.match(browser,/page updates by itself/);
});
test('simultaneous requests share a token refresh',async()=>{
  const store=new MemoryStore();await store.update(state=>{state.oauth={clientId:'id',clientSecret:'secret'};state.accounts=[{id:'account',tokens:{refresh_token:'refresh',expiresAt:0}}];});let count=0;
  const google=new GoogleClient(store,{fetchImpl:async()=>{count++;return json({access_token:'new',expires_in:3600});}});
  assert.deepEqual(await Promise.all([google.accessToken('account'),google.accessToken('account')]),['new','new']);assert.equal(count,1);
  assert.deepEqual(store.read().accounts[0].tokens,{refresh_token:'refresh',expiresAt:0},'a refreshed access token is not written to the vault');
  assert.equal(await google.accessToken('account'),'new');assert.equal(count,1,'it is reused from memory');
});
test('revoked tokens produce a reconnect error',async()=>{
  const google=new GoogleClient(new MemoryStore(),{fetchImpl:async()=>new Response(JSON.stringify({error:'invalid_grant'}),{status:400})});
  await assert.rejects(google.tokenRequest({}),{code:'AUTH_REVOKED'});
});
test('calendar conflict reconciles by deterministic event ID instead of creating another',async()=>{
  const store=new MemoryStore();await store.update(state=>{state.accounts=[{id:'account',tokens:{refresh_token:'refresh'}}];});const calls=[];
  const google=new GoogleClient(store,{fetchImpl:async(url,options)=>{calls.push({url,options});return options.method==='POST'?new Response('{}',{status:409}):json({id:'abc123'});}});google.access.set('account',{token:'token',expiresAt:Date.now()+1000000});
  assert.equal((await google.insertEvent('account',{id:'abc123'})).id,'abc123');assert.equal(calls.length,2);assert.match(calls[1].url,/abc123$/);
});
test('a moved event is changed in place, guests are never notified, and only a calendar event ID is accepted',async()=>{
  const store=new MemoryStore();await store.update(state=>{state.accounts=[{id:'account',tokens:{refresh_token:'refresh'}}];});const calls=[];
  const google=new GoogleClient(store,{fetchImpl:async(url,options)=>{calls.push({url,options});return json({id:'abc123'});}});google.access.set('account',{token:'token',expiresAt:Date.now()+1000000});
  await google.updateEvent('account','abc123',{start:{dateTime:'2026-12-11T08:30:00.000Z'}});
  assert.equal(calls[0].options.method,'PATCH');assert.match(calls[0].url,/\/events\/abc123\?sendUpdates=none$/);
  await assert.rejects(google.updateEvent('account','../calendarList',{}),{code:'CALENDAR_EVENT'});assert.equal(calls.length,1);
});
test('a failed connection says what to do, and keeps Google\'s own words out of the page',async t=>{
  const store=new MemoryStore();await store.update(state=>{state.oauth={clientId:'sample.apps.googleusercontent.com',clientSecret:'secret'};});
  const google=new GoogleClient(store,{fetchImpl:async url=>url.includes('/token')?json({access_token:'access',refresh_token:'refresh',expires_in:3600,scope:SCOPES.read}):new Response(JSON.stringify({error:{code:403,message:'Gmail API has not been used in project 123 before or it is disabled.'}}),{status:403})});t.after(()=>google.close());
  const auth=new URL((await google.beginAuth()).url);const original=console.error;console.error=()=>{};t.after(()=>{console.error=original;});
  const result=await fetch(auth.searchParams.get('redirect_uri')+'?'+new URLSearchParams({state:auth.searchParams.get('state'),code:'code'}));
  assert.equal(result.status,400);const page=await result.text();assert.match(page,/Gmail is not turned on for your Google app yet/);assert.doesNotMatch(page,/HTTP|403|project 123/);
  assert.match(google.lastAuthError,/enable the Gmail API/);assert.equal(store.read().accounts.length,0);
  const failing=new GoogleClient(store,{fetchImpl:async()=>new Response(JSON.stringify({error:'invalid_client',error_description:'Unauthorized'}),{status:401})});
  await assert.rejects(failing.tokenRequest({}),{code:'GOOGLE_AUTH',message:/did not accept your Google app details/,detail:'invalid_client: Unauthorized'});
});
test('a scan summary asks Gmail only for the sender, subject, labels and preview',async t=>{
  const store=new MemoryStore();await store.update(state=>{state.accounts=[{id:'a1',email:'alex@example.com',tokens:{refresh_token:'refresh'}}];});let requested;
  const google=new GoogleClient(store,{fetchImpl:async url=>{requested=new URL(url);return json({id:'m1',threadId:'t1',labelIds:['INBOX','CATEGORY_UPDATES'],snippet:'Don&#39;t miss &quot;Round 2&quot; &amp; more',payload:{headers:[{name:'From',value:'HR <hr@acme.example>'},{name:'Subject',value:'Interview'}]}});}});t.after(()=>google.close());google.access.set('a1',{token:'access',expiresAt:Date.now()+3600000});
  assert.deepEqual(await new GmailRest(google).messageSummary('a1','m1'),{id:'m1',threadId:'t1',from:'HR <hr@acme.example>',subject:'Interview',snippet:'Don\'t miss "Round 2" & more',labels:['INBOX','CATEGORY_UPDATES']});
  assert.equal(requested.searchParams.get('format'),'metadata');assert.deepEqual(requested.searchParams.getAll('metadataHeaders'),['From','Subject']);
  assert.equal(decodeEntities('&#x41;&lt;b&gt;&unknown;&#0;'),'A<b>&unknown;&#0;');
});
