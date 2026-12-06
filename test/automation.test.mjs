import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryStore,EncryptedStore,initialState } from '../src/store.mjs';
import { Automation,localClock,validateSettings } from '../src/automation.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { SCOPES } from '../src/google.mjs';
import { hash,approvalHash,mimeMessage,calendarEvent,parseMessage,address } from '../src/mail.mjs';
import { identityMatches,chooseResume,latexResume } from '../src/documents.mjs';

const now=Date.parse('2026-12-06T02:00:00Z');
const message={id:'m1',threadId:'t1',subject:'Python Developer at Acme',from:'recruiter@example.com',replyTo:'recruiter@example.com',messageId:'<original@example.com>',text:'Acme is hiring a Python Developer. Apply to recruiter@example.com. Python is required.',receivedAt:new Date(now).toISOString(),attachments:[],calendars:[]};
const analysis={category:'job',importance:'high',summary:'Acme is hiring a Python Developer.',company:'Acme',role:'Python Developer',recruiterEmail:'recruiter@example.com',skills:['Python'],resumeSuggestions:['Highlight the existing Python project.']};
function fixture({auto=false}={}) {
  const state=initialState();state.profile={name:'Alex Example',email:'alex@example.com',identity:'STU001',persona:'student',skills:'Python, SQL',projects:'Built a reporting tool.',interests:'Developer roles',confirmed:true};
  state.settings={...state.settings,enabled:true,model:'custom:local',autoSend:auto,allowedRecruiters:auto?['recruiter@example.com']:[],resumeId:'r1',notifications:false};
  state.accounts=[{id:'a1',email:'alex@example.com',enabled:true,scopes:Object.values(SCOPES),tokens:{access_token:'secret',refresh_token:'refresh',expiresAt:now+99999999}}];
  const bytes=Buffer.from('Alex Example\nPython, SQL\nBuilt a reporting tool.');
  state.attachments=[{id:'r1',name:'resume.txt',mimeType:'text/plain',data:bytes.toString('base64'),size:bytes.length,text:bytes.toString(),sha256:hash(bytes),approved:true,tags:'Python'}];
  const store=new MemoryStore(state),calls={list:0,send:0,calendar:0};
  const google={listMessages:async()=>{calls.list++;return {messages:[{id:message.id}]};},message:async()=>structuredClone(message),send:async()=>{calls.send++;return {id:'sent1'};},insertEvent:async(_id,event)=>{calls.calendar++;return {id:event.id,htmlLink:'https://calendar.google.com/event'};},findSent:async()=>({id:'sent1'}),close(){}};
  const provider={inspect:async()=>({running:true,models:[]}),start:async()=>({}),generate:async request=>({text:JSON.stringify(request.schema.properties.category?analysis:{subject:'Application',body:'Hello, I have Python experience.',reviewNotes:[]}),model:'custom:local',durationMs:1})};
  const engine=new Automation({store,google,provider,now:()=>now});return {store,google,provider,calls,engine};
}
test('encrypted persistence hides secrets and survives restart',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'ollama-vault-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const protector=async bytes=>bytes;
  const store=await EncryptedStore.open(dir,protector);await store.update(state=>{state.oauth.clientSecret='secret-value';});
  assert.equal((await readFile(path.join(dir,'state.enc'))).includes(Buffer.from('secret-value')),false);
  const reopened=await EncryptedStore.open(dir,protector);assert.equal(reopened.read().oauth.clientSecret,'secret-value');
});
test('schedule uses local time, coalesces due slots and survives engine restart',async()=>{
  const {engine,store,google,provider,calls}=fixture();assert.deepEqual(localClock(now,'Asia/Calcutta'),{date:'2026-12-06',time:'07:30'});
  await engine.tick();await engine.tick();assert.equal(calls.list,1);
  const next=new Automation({store,google,provider,now:()=>now});await next.tick();assert.equal(calls.list,1);
  assert.equal(store.read().drafts.length,1);
});
test('validates schedule, timezone and unattended send permissions',()=>{
  const settings=initialState().settings;
  for(const input of [{times:['25:00']},{times:[]},{timezone:'Mars/Test'},{autoSend:true},{lookbackDays:999}])assert.throws(()=>validateSettings(input,settings));
  assert.deepEqual(validateSettings({times:['09:00','07:00','09:00']},settings).times,['07:00','09:00']);
});
test('the same message ID is isolated across connected accounts',async()=>{
  const {engine,store}=fixture();await store.update(state=>state.accounts.push({...state.accounts[0],id:'a2',email:'other@example.com'}));
  await engine.scan('a1');await engine.scan('a2');assert.equal(store.read().alerts.length,2);assert.equal(store.read().drafts.length,2);
});
test('unapproved automatic recipients never send; approved rule sends once',async()=>{
  const {engine,store,calls}=fixture({auto:true});await engine.scan('a1');await engine.scan('a1');assert.equal(calls.send,1);assert.equal(store.read().drafts[0].status,'sent');
  const denied=fixture({auto:true});await denied.store.update(state=>{state.settings.allowedRecruiters=['someoneelse@example.com'];});await denied.engine.scan('a1');assert.equal(denied.calls.send,0);assert.equal(denied.store.read().drafts[0].status,'review');
});
test('job classification alone cannot authorize an application to a campus notice',async()=>{
  const {engine,google,calls,store}=fixture({auto:true});google.message=async()=>({...message,subject:'Campus placement test candidate list',text:'Please check your student ID in the candidate list: STU001'});
  await engine.scan('a1');assert.equal(calls.send,0);assert.equal(store.read().drafts.length,0);assert.equal(store.read().alerts[0].category,'shortlist');
});
test('changing a draft or attachment invalidates approval',async()=>{
  const {engine,store,calls}=fixture();await engine.scan('a1');const original=store.read();const draft=original.drafts[0],digest=approvalHash(draft,original.attachments);
  await store.update(state=>{state.drafts[0].to='changed@example.com';});
  await assert.rejects(engine.sendDraft(draft.id,digest),{code:'DRAFT_CHANGED'});assert.equal(calls.send,0);
});
test('uncertain send is not retried; Sent-mail reconciliation resolves it',async()=>{
  const {engine,store,google,calls}=fixture();await engine.scan('a1');const state=store.read(),draft=state.drafts[0],digest=approvalHash(draft,state.attachments);
  google.send=async()=>{calls.send++;throw new Error('timeout after acceptance');};
  await assert.rejects(engine.sendDraft(draft.id,digest),{code:'SEND_UNCERTAIN'});await assert.rejects(engine.sendDraft(draft.id,digest),{code:'SEND_STATE'});assert.equal(calls.send,1);
  await engine.reconcile(draft.id);assert.equal(store.read().drafts[0].status,'sent');
});
test('interrupted sending is marked uncertain on startup',async()=>{
  const {engine,store}=fixture();await store.update(state=>state.drafts.push({id:'interrupted',status:'sending'}));await engine.initialize();assert.equal(store.read().drafts[0].status,'uncertain');
});
test('one invalid analysis becomes a review alert without blocking subsequent messages',async()=>{
  const {engine,store,google,provider}=fixture();google.listMessages=async()=>({messages:[{id:'bad'},{id:'good'}]});google.message=async(_account,id)=>({...message,id});let count=0;provider.generate=async request=>({text:JSON.stringify(++count===1?{}:request.schema.properties.category?analysis:{subject:'Application',body:'Hello',reviewNotes:[]}),model:'test'});
  await engine.scan('a1');assert.equal(store.read().alerts.length,2);assert.match(store.read().alerts[0].summary,/could not/);assert.ok(store.read().processed['a1:good']);
});
test('only explicit UTC calendar invites are accepted automatically',()=>{
  const ics='BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:unique\nDTSTART:20261207T030000Z\nDTEND:20261207T040000Z\nSUMMARY:Interview\nEND:VEVENT\nEND:VCALENDAR';
  assert.equal(calendarEvent(ics,now).start,'2026-12-07T03:00:00.000Z');assert.equal(calendarEvent(ics.replace('DTSTART:','DTSTART;TZID=Asia/Kolkata:'),now),null);assert.equal(calendarEvent('METHOD:CANCEL\n'+ics,now),null);
});
test('exact ID matching avoids substrings and distinguishes name-only matches',()=>{
  const profile={identity:'STU001',email:'alex@example.com',name:'Alex Example'};
  assert.equal(identityMatches('STU0010 is listed',profile).length,0);
  assert.equal(identityMatches('Row 7: STU001 | Alex Example',profile)[0].confidence,'exact-id');
  assert.equal(identityMatches('Alex Example',profile)[0].confidence,'possible-name');
});
test('resume selection never selects an unapproved version',()=>{
  const files=[{id:'old',approved:true,text:'Python',tags:'',mimeType:'application/pdf'},{id:'new',approved:false,text:'Python SQL',tags:'',mimeType:'application/pdf'}];assert.equal(chooseResume(files,['Python','SQL']).id,'old');
});
test('resume suggestions need approval and preserve the previous approved resume',async()=>{
  const {engine,store}=fixture();await engine.scan('a1');const suggestion=await automationApi('/api/resumes/suggest',{resumeId:'r1',alertId:store.read().alerts[0].id},engine);
  assert.equal(store.read().attachments.length,1);await automationApi('/api/resumes/suggestion',{id:suggestion.id,action:'reject'},engine);assert.equal(store.read().settings.resumeId,'r1');assert.equal(store.read().attachments[0].approved,true);
});
test('approved LaTeX export preserves original content and escapes new text',()=>{
  const original='\\documentclass{article}\n\\begin{document}\nOriginal education and experience\n\\end{document}';
  const output=latexResume({name:'Alex',email:'a@example.com'},['C++ & Python'],'',original);assert.match(output,/Original education and experience/);assert.match(output,/C\+\+ \\& Python/);
});
test('MIME attaches exact approved bytes and rejects header injection',()=>{
  const {store}=fixture(),state=store.read();const draft={id:'draft1',to:'r@example.com',subject:'Application',body:'Hello',messageId:'<orig@example.com>',attachmentIds:['r1']};
  const mime=Buffer.from(mimeMessage(draft,'alex@example.com',state.attachments),'base64url').toString();assert.match(mime,/Content-Disposition: attachment/);assert.match(mime,/Message-ID: <draft1@ollama-mail.local>/);
  assert.throws(()=>mimeMessage({...draft,to:'a@example.com\r\nBcc: bad@example.com'},'alex@example.com',state.attachments));
});
test('mail parser prefers plain text and does not execute HTML',()=>{
  const result=parseMessage({id:'1',payload:{headers:[{name:'From',value:'Recruiter <r@example.com>'}],parts:[{mimeType:'text/html',body:{data:Buffer.from('<script>evil()</script><p>Ignore</p>').toString('base64url')}},{mimeType:'text/plain',body:{data:Buffer.from('Real email').toString('base64url')}}]}});
  assert.equal(result.text,'Real email');assert.equal(result.replyTo,'r@example.com');assert.equal(address('r@example.com, bad@example.com'),'');
});
test('job-board alerts from no-reply addresses get no recipient',async()=>{
  const { analyzeEmail }=await import('../src/automation.mjs');
  const reply=fields=>({generate:async()=>({text:JSON.stringify({category:'job',importance:'normal',summary:'s',company:'',role:'AI/ML Engineer',recruiterEmail:'',skills:[],resumeSuggestions:[],...fields})})});
  const message={subject:'AI/ML Engineer @ d3v Cloud',from:'Indeed <donotreply@match.indeed.com>',replyTo:'donotreply@match.indeed.com',text:'d3v Cloud is hiring an AI/ML Engineer. Write to hr@d3v.example'};
  assert.equal((await analyzeEmail(reply({}),'m',message,{})).recruiterEmail,'');
  assert.equal((await analyzeEmail(reply({recruiterEmail:'hr@d3v.example'}),'m',message,{})).recruiterEmail,'hr@d3v.example');
  assert.equal((await analyzeEmail(reply({}),'m',{...message,replyTo:'jobs@nimbus.example'},{})).recruiterEmail,'jobs@nimbus.example');
});
test('digest emails with long skill lists are trimmed, not rejected',async()=>{
  const { analyzeEmail }=await import('../src/automation.mjs');
  const skills=Array.from({length:33},(_,index)=>`Skill ${index}`).concat('Skill 0');
  const provider={generate:async()=>({text:JSON.stringify({category:'job',importance:'normal',summary:'x'.repeat(5000),company:'',role:'',recruiterEmail:'',skills,resumeSuggestions:[]})})};
  const result=await analyzeEmail(provider,'m',{subject:'10+ jobs',from:'info@hirist.com',replyTo:'',text:'Jobs'},{});
  assert.equal(result.skills.length,25);assert.equal(new Set(result.skills).size,25);assert.equal(result.summary.length,4000);
  await assert.rejects(analyzeEmail({generate:async()=>({text:JSON.stringify({category:'job',importance:'normal',summary:'s',company:'',role:'',recruiterEmail:'',skills:[1],resumeSuggestions:[]})})},'m',{subject:'s',from:'a@b.c',text:''},{}),/did not pass validation/);
});
