import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryStore,EncryptedStore,initialState } from '../src/store.mjs';
import { Automation,localClock,validateSettings,personalizedSender,quickSort,accountKind,triageEmails } from '../src/automation.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { SCOPES } from '../src/google.mjs';
import { hash,approvalHash,mimeMessage,calendarEvent,parseMessage,address } from '../src/mail.mjs';
import { identityMatches,chooseResume,latexResume } from '../src/documents.mjs';

const now=Date.parse('2026-12-06T02:00:00Z');
const message={id:'m1',threadId:'t1',subject:'Python Developer at Acme',from:'recruiter@example.com',replyTo:'recruiter@example.com',messageId:'<original@example.com>',text:'Acme is hiring a Python Developer. Apply to recruiter@example.com. Python is required.',receivedAt:new Date(now).toISOString(),attachments:[],calendars:[]};
const analysis={category:'job',importance:'high',summary:'Acme is hiring a Python Developer.',company:'Acme',role:'Python Developer',recruiterEmail:'recruiter@example.com',skills:['Python'],resumeSuggestions:['Highlight the existing Python project.']};
function fixture({auto=false}={}) {
  const state=initialState();state.profile={name:'Alex Example',email:'alex@example.com',identity:'STU001',persona:'student',skills:'Python, SQL',projects:'Built a reporting tool.',interests:'Developer roles',confirmed:true};
  state.settings={...state.settings,scanMode:'all',enabled:true,model:'custom:local',autoSend:auto,allowedRecruiters:auto?['recruiter@example.com']:[],resumeId:'r1',notifications:false};
  state.accounts=[{id:'a1',email:'alex@example.com',enabled:true,scopes:Object.values(SCOPES),tokens:{access_token:'secret',refresh_token:'refresh',expiresAt:now+99999999}}];
  const bytes=Buffer.from('Alex Example\nPython, SQL\nBuilt a reporting tool.');
  state.attachments=[{id:'r1',name:'resume.txt',mimeType:'text/plain',data:bytes.toString('base64'),size:bytes.length,text:bytes.toString(),sha256:hash(bytes),approved:true,tags:'Python'}];
  const store=new MemoryStore(state),calls={list:0,send:0,calendar:0};
  const google={listMessages:async()=>{calls.list++;return {messages:[{id:message.id}]};},messageSummary:async(_account,id)=>({id,from:message.from,subject:message.subject,snippet:message.text.slice(0,200),labels:['INBOX']}),message:async()=>structuredClone(message),send:async()=>{calls.send++;return {id:'sent1'};},insertEvent:async(_id,event)=>{calls.calendar++;return {id:event.id,htmlLink:'https://calendar.google.com/event'};},findSent:async()=>({id:'sent1'}),close(){}};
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
  assert.deepEqual(validateSettings({times:['7:00',' 13:30']},settings).times,['07:00','13:30']);
  assert.throws(()=>validateSettings({lookbackDays:0},settings),/whole number of days from 1 to 90/);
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
  const {engine,store,google,provider}=fixture();google.listMessages=async()=>({messages:[{id:'bad'},{id:'good'}]});google.message=async(_account,id)=>({...message,id});let count=0;provider.generate=async request=>({text:JSON.stringify(++count<=2?{}:request.schema.properties.category?analysis:{subject:'Application',body:'Hello',reviewNotes:[]}),model:'test'});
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
test('the job board that sent a digest is never kept as the hiring company',async()=>{
  const { analyzeEmail, namesSendingBoard }=await import('../src/automation.mjs');
  const reply=company=>({generate:async()=>({text:JSON.stringify({category:'job',importance:'normal',summary:'s',company,role:'AI Engineer',recruiterEmail:'',skills:[],resumeSuggestions:[]})})});
  const digest={subject:'10+ Jobs Matching Your Profile',from:'hirist.com <info@hirist.com>',replyTo:'info@hirist.com',text:'AI Engineer at Highbury Consulting. Apply on hirist.com.'};
  assert.equal((await analyzeEmail(reply('hirist.com'),'m',digest,{})).company,'');
  assert.equal((await analyzeEmail(reply('Highbury Consulting'),'m',digest,{})).company,'Highbury Consulting');
  assert.equal(namesSendingBoard('Naukri India','Naukri <jobalerts@naukri.com>'),true);
  assert.equal(namesSendingBoard('Indeed','donotreply@match.indeed.com'),true);
  // The same name from an employer's own address, or a company that merely starts like a board, is kept.
  assert.equal(namesSendingBoard('Indeed','careers@indeed-partner.example'),false);
  assert.equal(namesSendingBoard('Hiristech Labs','info@hirist.com'),false);
});
test('digest emails with long skill lists are trimmed, not rejected',async()=>{
  const { analyzeEmail }=await import('../src/automation.mjs');
  const skills=Array.from({length:33},(_,index)=>`Skill ${index}`).concat('Skill 0');
  const provider={generate:async()=>({text:JSON.stringify({category:'job',importance:'normal',summary:'x'.repeat(5000),company:'',role:'',recruiterEmail:'',skills,resumeSuggestions:[]})})};
  const result=await analyzeEmail(provider,'m',{subject:'10+ jobs',from:'info@hirist.com',replyTo:'',text:'Jobs'},{});
  assert.equal(result.skills.length,25);assert.equal(new Set(result.skills).size,25);assert.equal(result.summary.length,4000);
  // Numbers in a list are kept as text; an empty summary twice in a row still fails visibly.
  const coerced=await analyzeEmail({generate:async()=>({text:JSON.stringify({category:'job',importance:'normal',summary:'s',company:'',role:'',recruiterEmail:'',skills:[1],resumeSuggestions:[]})})},'m',{subject:'s',from:'a@b.c',text:''},{});
  assert.deepEqual(coerced.skills,['1']);
  await assert.rejects(analyzeEmail({generate:async()=>({text:JSON.stringify({category:'job',importance:'normal',summary:'',company:'',role:'',recruiterEmail:'',skills:[],resumeSuggestions:[]})})},'m',{subject:'s',from:'a@b.c',text:''},{}),/did not pass validation/);
});

test('weak-model answers with null, missing or oddly named fields are normalized instead of discarded',async()=>{
  const { analyzeEmail }=await import('../src/automation.mjs');
  const provider={generate:async()=>({text:JSON.stringify({result:{category:'Job Opportunity',importance:'Medium',summary:'A posting for you.',company:null,role:null,skills:'Python, SQL',resumeSuggestions:null}})})};
  const result=await analyzeEmail(provider,'m',{subject:'Hiring',from:'hr@acme.com',replyTo:'hr@acme.com',text:'Acme hiring'},{});
  assert.equal(result.category,'job');assert.equal(result.importance,'normal');assert.deepEqual(result.skills,['Python','SQL']);assert.deepEqual(result.resumeSuggestions,[]);assert.equal(result.company,'');assert.equal(result.recruiterEmail,'hr@acme.com');
});
test('one repair attempt rescues an invalid first answer, and local models get a larger context',async()=>{
  const { analyzeEmail }=await import('../src/automation.mjs');
  const requests=[];let count=0;
  const provider={generate:async request=>{requests.push(request);return {text:++count===1?'not json':JSON.stringify(analysis)};}};
  const result=await analyzeEmail(provider,'m',message,{});
  assert.equal(result.summary,analysis.summary);assert.equal(requests.length,2);assert.equal(requests[0].numCtx,8192);assert.ok(requests[1].messages.length>requests[0].messages.length-1);
});
test('job boards and platforms are never used as the application recipient',async()=>{
  const { analyzeEmail }=await import('../src/automation.mjs');
  for(const sender of ['info@hirist.com','amit@weekday.team','jobs@naukri.com','student@internshala.com']){
    const provider={generate:async()=>({text:JSON.stringify({...analysis,company:'',role:'',recruiterEmail:''})})};
    const result=await analyzeEmail(provider,'m',{subject:'Hiring',from:sender,replyTo:sender,text:'Hiring now'},{});
    assert.equal(result.recruiterEmail,'',sender);
  }
  const direct=await analyzeEmail({generate:async()=>({text:JSON.stringify({...analysis,recruiterEmail:''})})},'m',message,{});
  assert.equal(direct.recruiterEmail,'recruiter@example.com');
});
test('a greeting or footer naming you does not mark marketing mail as an identity match',async()=>{
  const profile={identity:'STU001',email:'alex@example.com',name:'Alex Example'};
  assert.equal(identityMatches('Hi Alex Example\nCheck out our platform.\nThis email was sent to alex@example.com',profile,{email:true}).length,0);
  assert.equal(identityMatches('Dear Alex Example, you have been shortlisted.',profile,{email:true}).length,1);
  assert.equal(identityMatches('Hi Alex Example',profile).length,1);
  // Job boards and account notices address every message to you; only an exact ID still counts there. Links carrying your address never count.
  assert.equal(identityMatches('Hi Alex Example, we have curated jobs for you.\nAlex Example',profile,{email:true,personalized:true}).length,0);
  assert.equal(identityMatches('Selected: STU001',profile,{email:true,personalized:true}).length,1);
  assert.equal(identityMatches('<https://accounts.example.com/chooser?Email=alex@example.com&continue=x>',profile,{email:true}).length,0);
  assert.equal(personalizedSender('Indeed <donotreply@match.indeed.com>'),true);assert.equal(personalizedSender('Google <no-reply@accounts.google.com>'),true);assert.equal(personalizedSender('CDC <noreply.cdcinfo@university.ac.in>'),false);
  const {engine,store,provider}=fixture();
  provider.generate=async()=>({text:JSON.stringify({...analysis,category:'general',importance:'low'})});
  engine.google.message=async()=>({...structuredClone(message),text:'Hello Alex Example,\nHere are new features. Regards, Alex Example fan club'});
  await engine.scan('a1');assert.equal(store.read().alerts[0].importance,'low');
});
test('an exhausted cloud quota stops the scan instead of marking every email failed',async()=>{
  const {AppError}=await import('../src/errors.mjs');
  const {engine,store,google,provider}=fixture();google.listMessages=async()=>({messages:[{id:'one'},{id:'two'}]});google.message=async(_account,id)=>({...structuredClone(message),id});
  provider.generate=async()=>{throw new AppError('CLOUD_EXHAUSTED','No free cloud model could answer right now.');};
  await assert.rejects(engine.scan('a1'),/No free cloud model/);
  assert.equal(store.read().alerts.length,0);assert.deepEqual(store.read().processed,{});
});
test('queued retries are processed even when the email is older than the scan window',async()=>{
  const {engine,store,google,provider}=fixture();
  let failing=true;provider.generate=async request=>({text:JSON.stringify(failing?{}:request.schema.properties.category?analysis:{subject:'Application',body:'Hello',reviewNotes:[]}),model:'test'});
  await engine.scan('a1');const failed=store.read().alerts[0];assert.match(failed.summary,/could not/);
  await automationApi('/api/alerts/retry',{id:failed.id},engine);assert.deepEqual(store.read().accounts[0].retry,['m1']);
  failing=false;google.listMessages=async()=>({messages:[]});
  await engine.scan('a1');
  assert.equal(store.read().alerts.length,1);assert.equal(store.read().alerts[0].summary,analysis.summary);assert.deepEqual(store.read().accounts[0].retry,[]);
});
test('low-importance job emails are summarized but not drafted automatically',async()=>{
  const {engine,store,provider}=fixture();
  provider.generate=async request=>({text:JSON.stringify(request.schema.properties.category?{...analysis,importance:'low'}:{subject:'Application',body:'Hello',reviewNotes:[]}),model:'test'});
  await engine.scan('a1');
  assert.equal(store.read().alerts[0].category,'job');assert.equal(store.read().drafts.length,0);
});
test('a queued email that is also in the scan window leaves the queue once read',async()=>{
  const {engine,store,provider}=fixture();
  let failing=true;provider.generate=async request=>({text:JSON.stringify(failing?{}:request.schema.properties.category?analysis:{subject:'Application',body:'Hello',reviewNotes:[]}),model:'test'});
  await engine.scan('a1');const failed=store.read().alerts[0];
  await automationApi('/api/alerts/retry',{id:failed.id},engine);assert.deepEqual(store.read().accounts[0].retry,['m1']);
  failing=false;await engine.scan('a1');
  assert.deepEqual(store.read().accounts[0].retry,[]);assert.equal(store.read().alerts[0].summary,analysis.summary);
  assert.equal(engine.publicState().progress,null);assert.equal(engine.publicState().running,false);
});
test('HTML-only senders, entity padding, style sheets and meeting buttons are read correctly',()=>{
  const part=(mimeType,text)=>({mimeType,body:{data:Buffer.from(text).toString('base64url')}});
  const html='<html><head><title>x</title><style>.a{color:red}</style></head><body><!-- hidden --><p>Evertz is hiring a Technical Support Engineer.</p><div>Skills:&nbsp;Linux&amp;networking &#8211; &rsquo;24</div><a href="https://zoom.us/j/123?pwd=a&amp;b=c">Join</a><br>Apply by 10 Dec</body></html>';
  const parsed=parseMessage({id:'x',payload:{mimeType:'multipart/alternative',headers:[{name:'Subject',value:'Hiring'}],parts:[part('text/plain','Please Enable HTML'),part('text/html',html)]}});
  assert.match(parsed.text,/Evertz is hiring a Technical Support Engineer\.\nSkills: Linux&networking – ’24/);assert.match(parsed.text,/https:\/\/zoom\.us\/j\/123\?pwd=a&b=c/);assert.doesNotMatch(parsed.text,/color|hidden|<|&nbsp;/);
  const plain=parseMessage({id:'y',payload:{mimeType:'multipart/alternative',headers:[],parts:[part('text/plain','Vercel\n.ip-email .ip-cta { color:#ffffff; }\n@media (prefers-color-scheme: dark) {\n.ip-cta { background:#000 !important; }\n}\nHello,&nbsp;&zwnj;&nbsp;&zwnj; a new project is ready to import into your account today.\u200b\n\n\n\nThanks'),part('text/html','<p>Hello</p>')]}});
  assert.equal(plain.text,'Vercel\n\nHello, a new project is ready to import into your account today.\n\nThanks');
});
test('resume suggestions put the skills a job asks for first, matching near names but not single letters',async()=>{
  const { orderSkills } = await import('../src/automation-api.mjs');
  assert.deepEqual(orderSkills(['Python','SQL','LLMs','agentic RAG','Docker','C','R'],['LLM','RAG','Docker']),['LLMs','Docker','agentic RAG','Python','SQL','C','R']);
  assert.deepEqual(orderSkills(['C','R','Go'],['CI/CD','React']),['C','R','Go']);
});

test('unsent drafts can be discarded and drafted again; sent drafts stay as a record',async()=>{
  const {engine,store}=fixture();await engine.scan('a1');
  const draft=store.read().drafts[0];assert.equal(draft.status,'review');
  await automationApi('/api/drafts/discard',{id:draft.id},engine);assert.equal(store.read().drafts.length,0);
  const again=await automationApi('/api/drafts/create',{alertId:store.read().alerts[0].id},engine);assert.equal(again.status,'review');assert.equal(store.read().drafts.length,1);
  await store.update(state=>{state.drafts[0].status='sent';});
  await assert.rejects(automationApi('/api/drafts/discard',{id:again.id},engine),/Only unsent drafts/);
  await assert.rejects(automationApi('/api/drafts/discard',{id:'missing'},engine),/Draft not found/);
});

test('adding the missing recipient or resume clears the matching review note',async()=>{
  const {engine,store}=fixture();await engine.scan('a1');
  await store.update(state=>{const draft=state.drafts[0];draft.to='';draft.attachmentIds=[];draft.reviewNotes=['Check these numbers; they are not in your resume, profile or the job email: 40.','No approved resume matched this job; attach one before sending.','No recruiter address was found; add the recipient before sending.'];});
  const draft=store.read().drafts[0];
  await automationApi('/api/drafts/update',{id:draft.id,to:'hr@example.com',subject:draft.subject,body:draft.body,attachmentIds:[]},engine);
  assert.deepEqual(store.read().drafts[0].reviewNotes,['Check these numbers; they are not in your resume, profile or the job email: 40.','No approved resume matched this job; attach one before sending.']);
  await automationApi('/api/drafts/update',{id:draft.id,to:'hr@example.com',subject:draft.subject,body:draft.body,attachmentIds:['r1']},engine);
  assert.deepEqual(store.read().drafts[0].reviewNotes,['Check these numbers; they are not in your resume, profile or the job email: 40.']);
});

// Important-only scans: sort by sender, subject and preview, then read only what matters.
const inbox={
  job:{id:'job',from:'Acme Careers <recruiter@example.com>',subject:'Interview schedule for Python Developer',snippet:'Your interview is on Monday at 10:00.',labels:['INBOX','CATEGORY_UPDATES']},
  board:{id:'board',from:'Naukri <jobs@naukri.com>',subject:'30 new jobs match your profile',snippet:'Apply now',labels:['INBOX']},
  boardCall:{id:'boardCall',from:'Internshala <student@internshala.com>',subject:'Interview invitation from Orbit Labs',snippet:'Orbit Labs invited you',labels:['INBOX']},
  promo:{id:'promo',from:'Shop <deals@shop.example>',subject:'50% off today',snippet:'Sale',labels:['INBOX','CATEGORY_PROMOTIONS']},
  news:{id:'news',from:'Weekly <news@letter.example>',subject:'This week in tech',snippet:'Top stories',labels:['INBOX','CATEGORY_UPDATES']},
};
function sortingFixture(picks) {
  const f=fixture();f.calls.triage=[];f.calls.read=[];
  f.store.data.settings.scanMode='important';
  f.google.listMessages=async()=>({messages:Object.keys(inbox).map(id=>({id}))});
  f.google.messageSummary=async(_account,id)=>structuredClone(inbox[id]);
  f.google.message=async(_account,id)=>{f.calls.read.push(id);return {...structuredClone(message),id,subject:inbox[id].subject,from:inbox[id].from};};
  f.provider.generate=async request=>{
    if(request.schema.properties.important){const text=request.messages[1].content;f.calls.triage.push(text);return {text:JSON.stringify({important:picks(JSON.parse(text).emails)})};}
    return {text:JSON.stringify(request.schema.properties.category?analysis:{subject:'Application',body:'Hello',reviewNotes:[]}),model:'test'};
  };
  return f;
}
test('the rules leave out job boards and promotions, but never an interview or test subject',()=>{
  assert.equal(quickSort(inbox.board),'job-board');assert.equal(quickSort(inbox.promo),'promotion');
  assert.equal(quickSort({...inbox.news,labels:['INBOX','CATEGORY_SOCIAL']}),'promotion');
  assert.equal(quickSort(inbox.boardCall),'','an interview invitation through a job board goes to the model');
  assert.equal(quickSort({...inbox.promo,subject:'Your online assessment link'}),'');
  assert.equal(quickSort({from:'Placement Cell <placements@joinsuperset.com>',subject:'Drive: Acme',labels:['INBOX']}),'','a campus placement portal is sorted by the model');
  assert.equal(quickSort(inbox.news),'');assert.equal(quickSort(inbox.job),'');
  assert.equal(accountKind('alex@gmail.com'),'personal');assert.equal(accountKind('alex.23@university.ac.in'),'university');
});
test('an important-only scan reads in full just the emails the model picked',async()=>{
  const {engine,store,calls}=sortingFixture(emails=>emails.split('\n').map((line,index)=>/Interview/.test(line)?index+1:0).filter(Boolean));
  const result=await engine.scan('a1');
  assert.equal(calls.triage.length,1,'one model call sorts the whole page');
  const sorted=JSON.parse(calls.triage[0]).emails;
  assert.doesNotMatch(sorted,/naukri|50% off/,'rule-dropped emails never reach the model');
  assert.deepEqual(calls.read.sort(),['boardCall','job']);
  assert.deepEqual(store.read().alerts.map(alert=>alert.messageId).sort(),['boardCall','job']);
  for(const id of ['board','promo','news'])assert.equal(store.read().processed[`a1:${id}`].skipped,true);
  assert.deepEqual({checked:result.checked,skipped:result.skipped,handled:result.handled,mode:result.mode},{checked:5,skipped:3,handled:2,mode:'important'});
  assert.match(store.read().audit.at(-1).message,/Sorted 5 new messages and read 2 important ones/);
  const again=await engine.scan('a1');assert.equal(again.checked,0,'sorted emails are not sorted again');assert.equal(calls.triage.length,1);
});
test('choosing All later reads the emails an important-only scan left out',async()=>{
  const {engine,store,calls}=sortingFixture(()=>[]);
  await engine.scan('a1');assert.equal(store.read().alerts.length,0);assert.deepEqual(calls.read,[]);
  await automationApi('/api/settings',{scanMode:'all'},engine);
  const result=await engine.scan('a1');
  assert.equal(result.handled,5);assert.equal(store.read().alerts.length,5);assert.equal(calls.triage.length,1);
  assert.throws(()=>validateSettings({scanMode:'everything'},store.read().settings),/Important or All/);
});
test('your ID in a subject is always read, and a failed sort reads every candidate instead of losing mail',async()=>{
  const withId=sortingFixture(()=>[]);
  inbox.news.subject='Results for STU001';
  try{await withId.engine.scan('a1');assert.deepEqual(withId.calls.read,['news']);}
  finally{inbox.news.subject='This week in tech';}
  const broken=sortingFixture(()=>[]);
  broken.provider.generate=async request=>({text:request.schema.properties.important?'not json':JSON.stringify(analysis),model:'test'});
  await broken.engine.scan('a1');
  assert.deepEqual(broken.calls.read.sort(),['boardCall','job','news'],'the rule-filtered candidates are read in full');
});
test('a sorting call that cannot reach the model stops the scan without marking emails sorted',async()=>{
  const {AppError}=await import('../src/errors.mjs');
  const {engine,store,provider}=sortingFixture(()=>[]);
  provider.generate=async()=>{throw new AppError('OLLAMA_OFFLINE','Ollama is not running.');};
  await assert.rejects(engine.scan('a1'),/not running/);
  assert.deepEqual(store.read().processed,{});
});
test('sorting sends at most 25 emails per model call and ignores numbers that are not on the list',async()=>{
  const summaries=Array.from({length:30},(_,index)=>({id:'e'+(index+1),from:'a@b.example',subject:'Notice '+(index+1),snippet:'',labels:[]}));
  const requests=[];
  const provider={generate:async request=>{requests.push(request);const count=JSON.parse(request.messages[1].content).emails.split('\n').length;return {text:JSON.stringify({important:requests.length===1?[1,25,26,0,'3']:[count]})};}};
  const picked=await triageEmails(provider,'m',summaries,{persona:'student',skills:'Python',interests:''},'university');
  assert.equal(requests.length,2);assert.deepEqual([...picked].sort(),['e1','e25','e3','e30'].sort());
  assert.match(requests[0].messages[0].content,/university or work inbox/);
  const personal=[];await triageEmails({generate:async request=>{personal.push(request);return {text:'{"important":[]}'};}},'m',summaries.slice(0,2),{},'personal');
  assert.match(personal[0].messages[0].content,/personal inbox[^]*only genuine interview/);
  let attempts=0;
  await assert.rejects(triageEmails({generate:async()=>{attempts++;return {text:'{"wrong":true}'};}},'m',summaries.slice(0,2),{},'personal'),{code:'TRIAGE_INVALID'});
  assert.equal(attempts,2,'one correction attempt, then it gives up');
});
