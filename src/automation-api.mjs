import { AppError } from './errors.mjs';
import { importResume, latexResume } from './documents.mjs';
import { mainResume, usable, useResume } from './agent/resumes.mjs';
import { approvalHash, hash, address } from './mail.mjs';
import { forgetAccount, forgetInLog } from './retention.mjs';
import { canDraft } from './agent/routing.mjs';
import { scoped } from './agent/scope.mjs';
import { setStartup } from './windows.mjs';
import { randomUUID } from 'node:crypto';
import { extractProfile } from './profile-extract.mjs';
import { CLOUD_PROVIDERS, TOP_MODELS, isCloudModel, parseCloudModel } from './cloud.mjs';
import { note } from './activity.mjs';
import { queueRevoke } from './background.mjs';
import { replaceSharedClient, validClient } from './oauth-clients.mjs';
import { ClientFiles } from './google-app-file.mjs';
import { ATS_PARTS, checkResume, jobsToCompare } from './ats.mjs';
import { fitRules } from './profile/explain.mjs';
import { validateHubForm, removeHubItem, skillNames } from './profile/hub.mjs';
const cloudProvider=id=>typeof id==='string'&&Object.hasOwn(CLOUD_PROVIDERS,id)?CLOUD_PROVIDERS[id]:null;
// Verified skills the job asks for come first: exact names, then near names ("LLM" and "LLMs"), then a shared word. Others keep their order.
const skillWords=value=>` ${value.toLowerCase().replace(/[^a-z0-9+#]+/g,' ').trim().split(' ').map(word=>word.length>3&&word.endsWith('s')?word.slice(0,-1):word).join(' ')} `;
const MINOR=new Set(['and','or','of','the','for','with','in','to','a','an','tool','skill','development','engineering']);
export function orderSkills(skills,jobSkills=[]) {
  const wanted=jobSkills.map(skillWords).filter(value=>value.trim());
  const score=skill=>{const own=skillWords(skill);if(!own.trim())return 0;return Math.max(0,...wanted.map(job=>job===own?3:job.includes(own)||own.includes(job)?2:own.trim().split(' ').some(word=>word.length>1&&!MINOR.has(word)&&job.includes(` ${word} `))?1:0));};
  return skills.map((skill,index)=>({skill,index,rank:score(skill)})).sort((a,b)=>b.rank-a.rank||a.index-b.index).map(item=>item.skill);
}

// A resume of your library, as a file to read.
function resumeFile(store,id){const file=store.read().attachments.find(item=>item.id===id);if(!file)throw new AppError('FILE_MISSING','That resume is no longer in your library.');return {name:file.name,data:file.data};}
export async function automationApi(path,input,engine) {
  const store=engine.store;
  if(path==='/api/automation/state')return {...engine.publicState(),profileHub:engine.profiles?await engine.profiles.publicState():null};
  // The ATS check: a resume you choose is read once and never kept.
  if(path==='/api/ats/check')return checkResume(input,store.read());
  if(path==='/api/ats/jobs')return {parts:ATS_PARTS,jobs:jobsToCompare(scoped(store.read()))};
  if(path==='/api/profile/fit-rules')return {rules:fitRules(store.read().profile)};
  // The profile hub: imports, the merge review, the knowledge base and the structured fields.
  if(path==='/api/profile/import')return engine.profiles.importFile(input);
  if(path==='/api/profile/import/resume')return engine.profiles.importFile(resumeFile(store,input.id));
  if(path==='/api/profile/resume'){const file=input.id?resumeFile(store,input.id):input,{kind,...filled}=await engine.profiles.fillFromResume(file);return {...filled,resume:await engine.keepResume(file,kind)};}
  if(path==='/api/profile/resume/progress')return {step:engine.profiles.filling?.step||''};
  if(path==='/api/profile/import/github')return engine.profiles.importGitHub(input);
  if(path==='/api/profile/import/portfolio')return engine.profiles.importPortfolio(input);
  if(path==='/api/profile/merge')return engine.profiles.applyProposal(input);
  if(path==='/api/profile/discard')return engine.profiles.discard(input.id);
  if(path==='/api/profile/sources/remove')return engine.profiles.removeSource(String(input.id||''));
  if(path==='/api/profile/knowledge/search')return engine.profiles.search(input.query);
  if(path==='/api/profile/knowledge/rebuild')return engine.profiles.rebuild();
  if(path==='/api/profile/hub'){await store.update(state=>{const hub=validateHubForm(input,state.profile.hub);state.profile={...state.profile,hub};note(state,'profile','Academics, links and preferences saved.');});return {saved:true};}
  if(path==='/api/profile/hub/remove'){await store.update(state=>{state.profile=removeHubItem(state.profile,input.kind,String(input.id||''));});return {removed:true};}
  if(path==='/api/profile') {
    const profile={};
    for(const [key,max] of [['name',150],['email',254],['identity',100],['skills',2500],['projects',6000],['interests',2000],['persona',20]]){if(typeof input[key]!=='string'||input[key].length>max)throw new AppError('PROFILE',`Your ${{name:'name',email:'email',identity:'student or employee IDs',skills:'skills',projects:'projects and experience',interests:'target roles',persona:'choice under “I am a”'}[key]} could not be saved because there is too much text. Shorten it and save again.`);profile[key]=input[key].trim();}
    if(!profile.name.trim())throw new AppError('PROFILE','Enter your full name.');
    if(!address(profile.email))throw new AppError('PROFILE','Enter a valid email address, such as name@example.com.');
    if(!['student','employee','job-seeker'].includes(profile.persona))throw new AppError('PROFILE','Choose whether you are a student, employee or job seeker.');
    if(input.confirmed!==true)throw new AppError('PROFILE','Tick “I checked these facts and approve their use” to save your profile.');
    profile.confirmed=true;await store.update(state=>{state.profile={...profile,hub:state.profile.hub};});return {saved:true};
  }
  // Connecting in a few clicks (google-app-file.mjs): Google's page, then the file it hands out, found or picked.
  const files=engine.clientFiles||=new ClientFiles();
  if(path==='/api/oauth/setup')return files.start();
  if(path==='/api/oauth/look')return files.look();
  if(path==='/api/oauth/file')return files.read(input.text);
  if(path==='/api/oauth/setup/stop')return files.stop();
  if(path==='/api/oauth/config') {
    input=files.whole(input);
    if(!validClient(input))throw new AppError('OAUTH_CONFIG','Enter a Google Desktop OAuth client ID and secret.');
    // Accounts connected through the app before stay connected through it until they sign in again (oauth-clients.mjs).
    let waiting=0;
    await store.update(state=>{waiting=replaceSharedClient(state,input);note(state,'security',`A Google OAuth client was saved for connecting Gmail.${waiting?` ${waiting===1?'One account still uses':`${waiting} accounts still use`} the earlier one until you choose Connect again.`:''}`);});return {saved:true,...(waiting?{waiting}:{})};
  }
  if(path==='/api/oauth/connect') {
    const personal=input.personal&&typeof input.personal==='object'?files.whole(input.personal):null;
    return engine.google.beginAuth({calendar:input.calendar===true,send:input.send===true,returnToApp:input.desktop===true,accountId:typeof input.accountId==='string'?input.accountId:'',personal});
  }
  if(path==='/api/accounts/remove') {
    if(engine.running)throw new AppError('BUSY','Wait for the current scan to finish before disconnecting.');
    const account=store.read().accounts.find(item=>item.id===input.id);if(!account)throw new AppError('ACCOUNT_MISSING','This Gmail account is no longer connected.');
    // What works for this account stops first, and its commands and routines go with it.
    await engine.commands?.forget(account.id);
    // Google cancels InboxPilot's access first; the account is removed here either way.
    const revoked=await engine.google.revoke(account.tokens?.refresh_token);
    // Google's rules: nothing made from an account's mail may stay once it is disconnected (retention.mjs).
    await store.update(state=>forgetAccount(state,account));
    forgetInLog(store,account);
    // Only once the account is gone: a queued cancel for an account still connected would end its access.
    const queued=!revoked&&queueRevoke(store,account);
    await store.update(state=>note(state,'account',`An account was disconnected, and everything InboxPilot had made from its mail was removed from this PC. ${revoked?'Google cancelled InboxPilot\'s access.':queued?'Google could not be reached, so InboxPilot keeps trying to cancel its access in the background.':'Google could not be reached to cancel InboxPilot\'s access; remove it at myaccount.google.com/permissions.'}`));
    store.compact?.();
    await engine.onForget?.(account);
    return {removed:true,revoked,queued};
  }
  // Looks again whether Google lets this account in under its rules for AI tools, after a change in Google Cloud.
  if(path==='/api/accounts/check') {
    if(!store.read().accounts.some(item=>item.id===input.id))throw new AppError('ACCOUNT_MISSING','This Gmail account is no longer connected.');
    if(!engine.mail.check)return {ready:false,code:''};
    const found=await engine.mail.check(input.id,{again:true});
    if(found?.ready)await store.update(state=>{const account=state.accounts.find(item=>item.id===input.id);if(account)Object.assign(account,{lastError:'',retryAfter:0});});
    return found||{ready:false,code:''};
  }
  // Google's question about reading this account, as Google words it now, and your answer to it.
  if(path==='/api/accounts/question'||path==='/api/accounts/answer') {
    if(!store.read().accounts.some(item=>item.id===input.id))throw new AppError('ACCOUNT_MISSING','This Gmail account is no longer connected.');
    const result=path==='/api/accounts/question'?{google:await engine.mail.question?.(input.id)||null}:await engine.mail.answer(input.id,String(input.choice||'').slice(0,60));
    await store.update(state=>{
      const account=state.accounts.find(item=>item.id===input.id);if(!account)return;
      if(!account.mcp?.asks)Object.assign(account,{lastError:'',retryAfter:0});
      if(result.label)note(state,'security',`You chose “${result.label}” in Google’s question about reading ${account.email}. Google forgets that after 90 days at the latest.`,undefined,[account.id]);
    });
    return result;
  }
  if(path==='/api/cloud/save') {
    const id=input.provider,provider=cloudProvider(id);if(!provider||!engine.cloud)throw new AppError('CLOUD_PROVIDER','Choose a supported cloud provider.');
    const apiKey=typeof input.apiKey==='string'?input.apiKey.trim():'';
    if(apiKey.length<20||apiKey.length>400||!/^[\x21-\x7e]+$/.test(apiKey))throw new AppError('CLOUD_KEY',`Paste the complete ${provider.label} API key.`);
    if(input.consent!==true)throw new AppError('CLOUD_CONSENT',`Allow InboxPilot to send email and resume text to ${provider.label} first.`);
    // Prove the key works before storing it.
    let models;try{models=await engine.cloud.models(id,{apiKey});}catch(error){throw new AppError('CLOUD_KEY',error.status===401||error.status===403?`${provider.label} rejected this key. Create a new key and try again.`:error.message);}
    await store.update(state=>{const again=!!state.cloud?.[id];state.cloud={...state.cloud,[id]:{apiKey,consent:true,savedAt:new Date().toISOString()}};note(state,'security',`${again?'A new':/^[aeiou]/i.test(provider.label)?'An':'A'} ${provider.label} API key was saved. You allowed InboxPilot to send email and resume text to ${provider.label}.`);});
    engine.cloud.cache.set(id,{at:Date.now(),models});engine.cloud.cooldown.delete(id);
    return {saved:true,freeModels:models.length,best:models.slice(0,TOP_MODELS).map(model=>model.id)};
  }
  if(path==='/api/cloud/remove') {
    const id=input.provider;if(!cloudProvider(id))throw new AppError('CLOUD_PROVIDER','Choose a supported cloud provider.');
    if(parseCloudModel(store.read().settings.model)?.provider===id)throw new AppError('CLOUD_IN_USE','Choose another model for scanning before removing this key.');
    await store.update(state=>{if(state.cloud?.[id]){delete state.cloud[id];note(state,'security',`The ${cloudProvider(id).label} API key was removed.`);}});engine.cloud?.cache.delete(id);return {removed:true};
  }
  if(path==='/api/cloud/refresh') {
    const id=input.provider;if(!cloudProvider(id)||!engine.cloud)throw new AppError('CLOUD_PROVIDER','Choose a supported cloud provider.');
    const models=await engine.cloud.models(id,{refresh:true});return {freeModels:models.length,best:models.slice(0,TOP_MODELS).map(model=>model.id)};
  }
  // Whose mail InboxPilot fetches and shows: one account, or all of them.
  if(path==='/api/accounts/choose')return engine.chooseAccount(input.account);
  if(path==='/api/settings') {
    delete input.account;
    return engine.saveSettings(input);
  }
  if(path==='/api/startup'){const result=await setStartup(input.enabled===true);await store.update(state=>note(state,'settings',`Start with Windows turned ${input.enabled===true?'on':'off'}.`));return result;}
  if(path==='/api/scan')return engine.scan(input.accountId);
  if(path==='/api/alerts/retry') {
    const alert=store.read().alerts.find(item=>item.id===input.id);if(!alert)throw new AppError('ALERT_MISSING','Email not found.');
    // The next scan reads this email again, even when it is older than the scan window.
    await store.update(state=>{delete state.processed[`${alert.accountId}:${alert.messageId}`];const account=state.accounts.find(item=>item.id===alert.accountId);if(account)account.retry=[...new Set([...(account.retry||[]),alert.messageId])].slice(-200);});return {queued:true};
  }
  if(path==='/api/filtered/read') {
    // An email left out or held back is read in full at the next scan, even a likely scam, which is then shown with its warning.
    const entry=(store.read().filtered||[]).find(item=>item.id===input.id);if(!entry)throw new AppError('FILTERED_MISSING','That email is no longer in the Filtered list.');
    await store.update(state=>{delete state.processed[`${entry.accountId}:${entry.messageId}`];state.filtered=(state.filtered||[]).filter(item=>item.id!==entry.id);const account=state.accounts.find(item=>item.id===entry.accountId);if(account){account.retry=[...new Set([...(account.retry||[]),entry.messageId])].slice(-200);if(entry.reason==='Likely scam')account.readAnyway=[...new Set([...(account.readAnyway||[]),entry.messageId])].slice(-200);}});return {queued:true};
  }
  if(path==='/api/resumes/upload')return importResume(input,store);
  if(path==='/api/resumes/approve') {
    await store.update(state=>{const file=state.attachments.find(file=>file.id===input.id);if(!file||file.sha256!==input.sha256)throw new AppError('FILE_CHANGED','Review the current resume before approving it.');const first=(input.makeDefault||state.settings.resumePick!=='closest')&&!mainResume(state)&&(input.makeDefault||!state.attachments.some(usable))&&file.mimeType!=='application/x-tex';file.approved=true;if(first)useResume(state,file.id);note(state,'resume',`Resume approved for applications: ${file.name}${first?' (default)':''}.`);});return {approved:true};
  }
  // The approved resume that goes with every application.
  if(path==='/api/resumes/default') {
    await store.update(state=>{const file=state.attachments.find(file=>file.id===input.id);if(!usable(file))throw new AppError('RESUME_REQUIRED','Approve this resume first, then make it your default.');useResume(state,file.id);note(state,'resume',`${file.name} now goes with your applications.`);});return {saved:true};
  }
  if(path==='/api/resumes/remove') {
    await store.update(state=>{if(state.drafts.some(draft=>draft.attachmentIds.includes(input.id)&&['sending','uncertain'].includes(draft.status)))throw new AppError('FILE_IN_USE','Resolve pending sends before removing this resume.');const file=state.attachments.find(file=>file.id===input.id);state.attachments=state.attachments.filter(file=>file.id!==input.id);if(state.settings.resumeId===input.id)state.settings.resumeId='';if(file)for(const draft of state.drafts)if(draft.attachmentIds.includes(file.id))draft.lostResume={name:file.name,sha256:file.sha256};if(file)note(state,'resume',`Resume removed from this computer: ${file.name}.`);});return {removed:true};
  }
  if(path==='/api/resumes/file') {
    const file=store.read().attachments.find(file=>file.id===input.id);if(!file)throw new AppError('FILE_MISSING','Resume not found.');return {name:file.name,data:file.data,mimeType:file.mimeType};
  }
  if(path==='/api/profile/extract') {
    const state=store.read(),file=state.attachments.find(file=>file.id===input.id);if(!file)throw new AppError('FILE_MISSING','Upload a resume first.');
    // The scanning model chosen in Settings has passed the model check; the header pick may be a tiny or vision model.
    const model=state.settings.model||input.model;if(!model)throw new AppError('MODEL_REQUIRED','Choose a model in Accounts & schedules first.');
    return {...await extractProfile({provider:engine.provider,model,resume:file.text}),requiresConfirmation:true};
  }
  if(path==='/api/resumes/suggest') {
    const state=store.read(),file=state.attachments.find(file=>file.id===input.resumeId),alert=state.alerts.find(alert=>alert.id===input.alertId);
    const missing=!state.profile.confirmed?'Confirm your profile under Profile & resumes first.':!file?.approved?'Approve a resume under Profile & resumes first.':!alert?'This email is no longer in InboxPilot.':'';
    if(missing)throw new AppError('RESUME_SUGGESTION',missing);
    const skills=skillNames(state.profile);
    const ordered=orderSkills(skills,alert.skills);
    const suggestion={id:randomUUID(),resumeId:file.id,sourceHash:file.sha256,alertId:alert.id,profileHash:hash(state.profile),skills:ordered,projects:state.profile.projects,explanation:alert.resumeSuggestions.length?alert.resumeSuggestions:['Highlight the verified skills matching this job. No improvement in hiring odds is guaranteed.'],status:'pending',createdAt:new Date().toISOString()};
    await store.update(data=>data.suggestions.push(suggestion));return suggestion;
  }
  if(path==='/api/resumes/suggestion') {
    const state=store.read(),suggestion=state.suggestions.find(item=>item.id===input.id),source=state.attachments.find(file=>file.id===suggestion?.resumeId);
    if(!suggestion||suggestion.status!=='pending'||!source)throw new AppError('SUGGESTION','Pending suggestion not found.');
    if(input.action==='reject'){await store.update(data=>{data.suggestions.find(item=>item.id===input.id).status='rejected';});return {message:'Suggestion declined. The existing approved resume remains in use.'};}
    if(input.action!=='approve'||source.sha256!==suggestion.sourceHash||hash(state.profile)!==suggestion.profileHash)throw new AppError('SUGGESTION_CHANGED','The resume or profile changed. Generate a fresh suggestion.');
    const latex=latexResume(state.profile,suggestion.skills,suggestion.projects,source.text);
    await store.update(data=>{const item=data.suggestions.find(item=>item.id===input.id);item.status='approved';item.latex=latex;});
    return {latex,name:'resume-suggested.tex',message:'Approved the proposed content. Compile and review the complete resume in Overleaf, then upload and approve its PDF. Your previous approved resume remains in use until then.'};
  }
  if(path==='/api/overleaf/project') {
    let url;try{url=new URL(input.url);}catch{throw new AppError('OVERLEAF_URL','Enter an Overleaf project URL.');}
    if(url.origin!=='https://www.overleaf.com'||!/^\/project\/[a-f0-9]{24}$/i.test(url.pathname))throw new AppError('OVERLEAF_URL','Use the exact https://www.overleaf.com/project/... URL.');
    if(input.authorized!==true)throw new AppError('OVERLEAF_PERMISSION','Authorize this project before saving its link.');
    await store.update(state=>{state.overleaf={url:url.origin+url.pathname,authorizedAt:new Date().toISOString()};note(state,'settings','An Overleaf project was linked for resume suggestions.');});return {url:url.origin+url.pathname};
  }
  if(path==='/api/drafts/update')return engine.updateDraft(input);
  // Shows a draft as it stands in Gmail now, with the fingerprint an approval needs.
  if(path==='/api/drafts/preview')return engine.previewDraft(input.id);
  // Writes a missing letter now, or goes back to the letter an application had before.
  if(path==='/api/drafts/write')return engine.writeLetter(String(input.id||''));
  if(path==='/api/drafts/earlier')return engine.swapLetter(String(input.id||''));
  if(path==='/api/style/learn')return engine.learnStyle(input.accountId);
  if(path==='/api/style/exclude')return engine.excludeStyleLetter(input.accountId,input.id);
  // Letters the person removed stay removed after forgetting and re-learning.
  if(path==='/api/style/clear'){await store.update(state=>{state.style={examples:[],signature:'',learnedAt:'',excluded:state.style?.excluded||[]};});return {cleared:true};}
  if(path==='/api/drafts/create'){if(input.recruiterEmail!==undefined&&(typeof input.recruiterEmail!=='string'||input.recruiterEmail.length>320))throw new AppError('OPENING_MISSING','Choose an opening from the list.');return engine.requestDraft(input.alertId,input.recruiterEmail||'');}
  // Takes an application out of the line of letters still to write.
  if(path==='/api/drafts/unqueue')return engine.requests.remove(input.id);
  // Your answer to Google's own question about this application.
  if(path==='/api/drafts/google')return engine.answerGoogle(String(input.id||''),String(input.choice||'').slice(0,60));
  if(path==='/api/drafts/send')return engine.sendDraft(input.id,input.hash);
  // Discard, and Cancel for one that waits in the outbox: it never goes out, and its draft is deleted from Gmail.
  if(path==='/api/drafts/discard')return engine.outbox.discard(input.id);
  // Takes an application out of the outbox, for you to read or change first.
  if(path==='/api/drafts/keep')return engine.outbox.keep(input.id);
  if(path==='/api/drafts/sync')return engine.outbox.sync({force:true});
  if(path==='/api/drafts/reconcile')return engine.reconcile(input.id);
  if(path==='/api/sending/pause')return engine.outbox.pause();
  if(path==='/api/sending/resume')return engine.outbox.resume();
  if(path==='/api/sending/stop')return engine.emergencyStop();
  if(path==='/api/calendar/add')return engine.addCalendar(input.id);
  // `spoken` came by voice; `seen` is the fingerprint of the list on the screen, so that a yes can only mean that one.
  if(path==='/api/ask')return engine.ask(input.conversationId||'',input.question,{spoken:input.spoken===true,seen:String(input.seen||'').slice(0,64)});
  const {commands,routines}=engine,id=String(input.id||'').slice(0,64);
  if(path==='/api/commands/state')return commands.list();
  if(path==='/api/commands/confirm')return {text:await commands.confirm(id,String(input.seal||'').slice(0,64)),...commands.list()};
  if(path==='/api/commands/narrow'){await commands.narrow(id,Array.isArray(input.keep)?input.keep.map(String).slice(0,50):[]);return commands.list();}
  if(path==='/api/commands/decline'){await commands.decline(id);return commands.list();}
  if(path==='/api/commands/stop'){await commands.stopOne(id);return commands.list();}
  if(path==='/api/commands/undo')return {...await commands.undo(id),...commands.list()};
  if(path==='/api/routines/save')return routines.save({...input,commandId:String(input.commandId||'')});
  if(path==='/api/routines/change')return routines.change({...input,id});
  if(path==='/api/routines/turn')return routines.turn(id,input.on===true);
  if(path==='/api/routines/remove')return routines.remove(id);
  if(path==='/api/ask/list')return {conversations:engine.conversations(),suggestions:engine.suggestions()};
  if(path==='/api/ask/delete')return engine.deleteConversation(String(input.id||''));
  // Which earlier event a change email moves or cancels, when several could match: an event's id, or '' for none of them.
  if(path==='/api/alerts/link'){if(typeof input.target!=='string')throw new AppError('LINK_TARGET','Choose one of the listed events, or none.');return engine.chooseLink(input.id,input.target);}
  if(path==='/api/alerts/read'){await store.update(state=>{const alert=state.alerts.find(item=>item.id===input.id);if(alert)alert.read=true;});return {saved:true};}
  throw new AppError('NOT_FOUND','Unknown automation action.',404);
}
