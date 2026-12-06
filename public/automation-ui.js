let automationState=null;
const make=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
const dateText=value=>value?new Date(value).toLocaleString():'Not yet';
function action(label,fn,style='secondary') {const button=make('button',label,style);button.onclick=async()=>{button.disabled=true;try{await fn();await loadAutomation(false);}catch(error){notify(friendlyError(error),true);}finally{button.disabled=false;}};return button;}
function downloadData(name,data,mime='text/plain') {
  const bytes=typeof data==='string'?data:data;
  const url=URL.createObjectURL(new Blob([bytes],{type:mime}));const a=make('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function loadAutomation(fillForms=false) {
  try {automationState=await api('/api/automation/state');renderAutomation();if(fillForms)fillAutomationForms();}
  catch(error){notify(friendlyError(error),true);}
}
function populateResumes(select,selectedId='') {
  select.replaceChildren(new Option('Choose an approved resume',''));
  for(const file of automationState.attachments.filter(item=>item.approved&&item.mimeType!=='application/x-tex'))select.add(new Option(file.name,file.id));
  select.value=selectedId;
}
function renderAutomation() {
  const s=automationState;
  $('onboarding-note').hidden=s.profile.confirmed&&s.accounts.length>0;
  $('automation-status').textContent=s.running?'Scanning your mail…':s.settings.enabled?`Automatic scans: ${s.settings.times.join(', ')} (${s.settings.timezone})`:'Automatic scanning is paused. Set up your accounts and schedule.';
  const selectedAccount=$('scan-account').value;$('scan-account').replaceChildren(new Option('Choose a Gmail account',''));for(const account of s.accounts)$('scan-account').add(new Option(account.email,account.id));$('scan-account').value=selectedAccount||s.accounts[0]?.id||'';
  $('scan-now').disabled=s.running||!s.accounts.length;
  renderAlerts();renderDrafts();renderResumes();renderAccounts();renderSuggestions();renderCloud();renderStyle();
  $('audit-list').replaceChildren(...s.audit.map(item=>make('div',`${dateText(item.at)} — ${item.message}`,'audit-item')));
  $('storage-usage').textContent=`${(s.storageBytes/1024**2).toFixed(1)} MB of 100 MB used · encrypted local storage · 8 MB per file`;
}
function fillAutomationForms() {
  const s=automationState;
  for(const key of ['name','email','identity','skills','projects','interests','persona'])$('profile-'+key).value=s.profile[key]||'';
  $('profile-confirmed').checked=s.profile.confirmed;
  $('oauth-client').value=s.clientId;$('oauth-details').open=!s.oauthConfigured;
  $('schedule-times').value=s.settings.times.join(', ');$('schedule-zone').value=s.settings.timezone;$('schedule-query').value=s.settings.query;$('schedule-lookback').value=s.settings.lookbackDays;$('reminder-minutes').value=s.settings.reminderMinutes;
  for(const [id,key] of [['schedule-enabled','enabled'],['schedule-notifications','notifications'],['schedule-calendar','calendar'],['auto-draft','autoDraft'],['auto-send','autoSend']])$(id).checked=s.settings[key];
  $('application-template').value=s.settings.template;$('application-signature').value=s.settings.signature||'';$('auto-send-tailored').checked=!!s.settings.autoSendTailored;$('allowed-recruiters').value=s.settings.allowedRecruiters.join(', ');
  populateResumes($('default-resume'),s.settings.resumeId);
  fillModelSelect($('schedule-model'),s.settings.model||selected);
}
function renderAlerts() {
  const root=$('alerts-list'),filter=$('alert-filter').value;root.replaceChildren();
  const alerts=automationState.alerts.filter(alert=>filter==='all'||filter==='shortlist'&&alert.matches?.length||filter==='high'&&alert.importance==='high'||filter==='job'&&alert.category==='job').slice().reverse();
  if(!alerts.length){root.append(make('p','No matching emails yet. Connect Gmail and run your first scan.','empty-note'));return;}
  for(const alert of alerts.slice(0,100)) {
    const card=make('article',undefined,`record ${alert.importance}`);card.append(make('span',alert.category,'badge'),make('span',alert.importance,'badge'),make('h3',alert.subject),make('p',`${alert.from} · ${dateText(alert.receivedAt)}`,'meta'),make('p',alert.summary));
    for(const match of alert.matches||[])card.append(make('p',`${match.confidence}: ${match.source||'email text'}`,'meta'),make('blockquote',match.excerpt));
    for(const note of alert.attachmentNotes||[])card.append(make('p',note,'review-warning'));
    if(alert.event)card.append(make('p',`Event: ${dateText(alert.event.start)} – ${dateText(alert.event.end)}. Calendar: ${alert.calendarStatus}.`));
    else if(['interview','test','shortlist'].includes(alert.category))card.append(make('p','Review the original message for the exact date, time and time zone before creating a calendar event.','review-warning'));
    const actions=make('div',undefined,'actions');
    const account=automationState.accounts.find(item=>item.id===alert.accountId);
    const link=make('a','Open original email','button secondary');link.href=`https://mail.google.com/mail/u/?authuser=${encodeURIComponent(account?.email||'')}#search/${encodeURIComponent(alert.subject)}`;link.target='_blank';link.rel='noreferrer';actions.append(link);
    if(alert.event&&alert.calendarStatus!=='added')actions.append(action('Add to Calendar',async()=>{await api('/api/calendar/add',{id:alert.id});notify('Calendar event created.');}));
    if(alert.category==='job'&&!automationState.drafts.some(draft=>draft.alertId===alert.id))actions.append(action('Draft application',async()=>{notify('Writing an application for this job in your style. This can take a minute or two.');const draft=await api('/api/drafts/create',{alertId:alert.id});notify(draft.reviewNotes?.length?`Draft ready with ${draft.reviewNotes.length} item(s) to check.`:'Draft ready for your review.');}));
    if(alert.category==='job')actions.append(action('Suggest resume changes',async()=>{const resume=automationState.settings.resumeId||automationState.attachments.find(file=>file.approved)?.id;if(!resume)throw new Error('Upload and approve a resume first.');await api('/api/resumes/suggest',{resumeId:resume,alertId:alert.id});showView('profile');notify('Suggestions are ready for review. Your approved resume has not changed.');}));
    if(alert.attachmentNotes?.length)actions.append(action('Queue another scan',async()=>{await api('/api/alerts/retry',{id:alert.id});notify('Queued for reprocessing on the next scan.');}));
    actions.append(action(alert.read?'Reviewed':'Mark reviewed',()=>api('/api/alerts/read',{id:alert.id})));card.append(actions);root.append(card);
  }
}
function renderDrafts() {
  const root=$('drafts-list');root.replaceChildren();
  if(!automationState.drafts.length){root.append(make('p','Job applications will appear here after scanning. Upload and approve a resume to enable attachments.','empty-note'));return;}
  for(const draft of automationState.drafts.slice().reverse().slice(0,100)) {
    const card=make('article',undefined,`record ${draft.status}`);card.append(make('span',draft.status,'badge'),make('h3',draft.subject),make('p',`From: ${automationState.accounts.find(a=>a.id===draft.accountId)?.email||'Disconnected account'}\nTo: ${draft.to}`,'meta'));
    card.append(make('p','Resume: '+draft.attachmentIds.map(id=>automationState.attachments.find(file=>file.id===id)?.name||'Missing file').join(', ')));
    if(draft.writer)card.append(make('p',`Written for this job in your style by ${draft.writer}`,'meta'));
    for(const note of draft.reviewNotes||[])card.append(make('p',note,'review-warning'));
    if(draft.error)card.append(make('p',draft.error,'review-warning'));
    const actions=make('div',undefined,'actions');
    if(draft.status==='review'){const review=make('button','Review application','secondary');review.onclick=()=>renderDraftEditor(card,draft);actions.append(review);}
    if(draft.status==='uncertain')actions.append(action('Check Sent mail',async()=>{const result=await api('/api/drafts/reconcile',{id:draft.id});notify(result.message);}));
    card.append(actions);root.append(card);
  }
}
function renderDraftEditor(card,draft) {
  if(card.querySelector('.draft-editor'))return;
  const editor=make('div',undefined,'draft-editor');
  const field=(label,value,type='input')=>{const id='edit-'+draft.id+'-'+label.replaceAll(' ','');const l=make('label',label);l.htmlFor=id;const input=make(type);input.id=id;if(type==='input')input.type='text';input.value=value;editor.append(l,input);return input;};
  const to=field('Recipient',draft.to),subject=field('Subject',draft.subject),body=field('Message',draft.body,'textarea');
  const resume=make('select');resume.setAttribute('aria-label','Resume to attach');populateResumes(resume,draft.attachmentIds[0]);editor.append(make('p','Approved resume to attach'),resume);
  const payload=()=>({id:draft.id,to:to.value,subject:subject.value,body:body.value,attachmentIds:resume.value?[resume.value]:[]});
  editor.append(make('p','Sending uploads this message and selected resume to the recipient through the account shown above.','review-warning'));
  const actions=make('div',undefined,'actions');actions.append(action('Save draft',async()=>{await api('/api/drafts/update',payload());notify('Draft saved.');}),action('Approve & send now',async()=>{const saved=await api('/api/drafts/update',payload());await api('/api/drafts/send',{id:draft.id,hash:saved.hash});notify('Gmail accepted the approved application.');},''));editor.append(actions);card.append(editor);
}
function renderResumes() {
  const root=$('resumes-list');root.replaceChildren();
  for(const file of automationState.attachments) {
    const card=make('article',undefined,'record');card.append(make('h3',file.name),make('p',`${file.approved?'Approved for use':'Needs review'} · ${(file.size/1024).toFixed(0)} KB`,'meta'));
    const preview=make('details');preview.append(make('summary','Read extracted text'),make('p',file.textPreview,'resume-preview'));card.append(preview);
    const actions=make('div',undefined,'actions');
    actions.append(action('Download / review',async()=>{const result=await api('/api/resumes/file',{id:file.id});const bytes=Uint8Array.from(atob(result.data),c=>c.charCodeAt(0));downloadData(result.name,bytes,result.mimeType);}));
    if(!file.approved)actions.append(action('Approve this resume',async()=>{await api('/api/resumes/approve',{id:file.id,sha256:file.sha256,makeDefault:!automationState.settings.resumeId});notify('Resume approved. It can now be attached to applications.');await loadAutomation(true);}));
    actions.append(action('Extract profile',async()=>{notify(`Reading the resume with ${describeModel(selected).text}. This can take a minute or two.`);const result=await api('/api/profile/extract',{id:file.id,model:selected});for(const [key,value]of Object.entries(result.profile))if($('profile-'+key))$('profile-'+key).value=value;$('profile-confirmed').checked=false;notify([`Filled from the resume with ${result.model}.`,...result.notes,'Review every field, then confirm and save.'].join(' '));}));
    actions.append(action('Remove',async()=>{await api('/api/resumes/remove',{id:file.id});notify('Resume removed from the local library.');}));card.append(actions);root.append(card);
  }
}
// Local models plus the top free models of every cloud provider the person has connected and allowed.
function fillModelSelect(select,value) {fillGroups(select,modelGroups(value),'Choose a model',value);}
function renderStyle() {
  const style=automationState.style||{examples:[]};
  $('style-status').textContent=style.examples.length?`Learned from ${style.examples.length} of your sent applications (${style.accountEmail||'Gmail'}, ${dateText(style.learnedAt)}). New drafts follow their structure and tone, using only facts from your resume.`:'Not learned yet. InboxPilot reads your Sent mail (read-only) and keeps a few of your own application letters on this computer as style references.';
  $('style-examples').hidden=!style.examples.length;$('style-list').replaceChildren(...style.examples.map(example=>{
    const item=make('article',undefined,'record');item.append(make('h3',example.subject),make('p',dateText(example.sentAt),'meta'),make('p',example.body,'resume-preview'));
    if(example.id){const remove=make('button','Don’t use this letter','secondary');remove.type='button';remove.onclick=function(){perform(this,async()=>{const accountId=$('scan-account').value||automationState.accounts[0]?.id;if(!accountId)throw new Error('Connect a Gmail account first.');notify('Removing it and reading your Sent mail (read-only) for a replacement…');const result=await updateSignatureFrom(await api('/api/style/exclude',{accountId,id:example.id}));notify(`Removed. Your style now comes from ${result.learned} other applications.`);});};item.append(remove);}
    return item;}));
}
// Follow a newly learned signature unless the person has typed their own.
function updateSignatureFrom(result){const field=$('application-signature'),before=[automationState.settings?.signature||'',automationState.style?.signature||''];if(result.signature&&(!field.value||before.includes(field.value)))field.value=result.signature;return result;}
function renderCloud() {
  // Never wipe a key the person is still typing.
  const root=$('cloud-providers');if([...root.querySelectorAll('input[type=password]')].some(input=>input.value))return;root.replaceChildren();
  for(const provider of automationState.cloud) {
    const card=make('article',undefined,'record');card.append(make('h3',provider.label+(provider.configured?' · connected':'')),make('p',provider.note,'meta'));
    if(provider.configured){
      card.append(make('p',`Key ${provider.keyHint} · ${provider.freeModels?`${provider.freeModels} free models · strongest now: ${provider.best.slice(0,3).join(', ')}`:'Free models load on first use'}`,'meta'));
      if(provider.lastModel)card.append(make('p',`Last answered by ${provider.lastModel} (${dateText(provider.at)})${provider.switched?`. It took over because ${provider.switched}`:''}`,'meta'));
      if(provider.coolingUntil)card.append(make('p',`Free quota used up; InboxPilot will use another provider until ${dateText(provider.coolingUntil)}.`,'review-warning'));
      else if(provider.lastError)card.append(make('p',`Last problem: ${provider.lastError}`,'review-warning'));
    }
    const link=make('a','Get a free API key');link.href=provider.keyUrl;link.target='_blank';link.rel='noopener noreferrer';card.append(link);
    const key=make('input');key.type='password';key.autocomplete='off';key.placeholder=provider.configured?'Paste a new key to replace it':'Paste your API key';key.setAttribute('aria-label',`${provider.label} API key`);
    const consent=make('label',undefined,'check-label'),box=make('input');box.type='checkbox';consent.append(box,` Send email, resume and profile text to ${provider.label} when this model is selected`);
    const actions=make('div',undefined,'actions');
    actions.append(action(provider.configured?'Replace key':'Save & test key',async()=>{const result=await api('/api/cloud/save',{provider:provider.id,apiKey:key.value,consent:box.checked});key.value='';notify(`${provider.label} key works: ${result.freeModels} free models found${result.best.length?`, strongest ${result.best[0]}`:''}. The top ${Math.min(10,result.freeModels)} are now in the Active model list above and under Scan schedule in Accounts & schedules.`);document.dispatchEvent(new Event('cloud-changed'));},''));
    if(provider.configured)actions.append(
      action('Use for scanning',async()=>{await api('/api/settings',{model:provider.model});await loadAutomation(false);$('schedule-model').value=provider.model;notify(`${provider.label} will be used for scanning, drafts and resume reading, starting with its strongest free model. To pick one model, use the list under Scan schedule.`);}),
      action('Refresh models',async()=>{const result=await api('/api/cloud/refresh',{provider:provider.id});document.dispatchEvent(new Event('cloud-changed'));notify(`${result.freeModels} free models; strongest: ${result.best.slice(0,5).join(', ')||'none'}.`);}),
      action('Remove key',async()=>{await api('/api/cloud/remove',{provider:provider.id});document.dispatchEvent(new Event('cloud-changed'));notify(`${provider.label} key removed from this computer.`);}));
    card.append(key,consent,actions);root.append(card);
  }
}
function renderAccounts() {
  const root=$('accounts-list');root.replaceChildren();
  if(automationState.authError)root.append(make('p',`Last connection attempt failed: ${automationState.authError}`,'review-warning'));
  for(const account of automationState.accounts) {
    const card=make('article',undefined,'record');card.append(make('h3',account.email),make('p',`Last complete scan: ${dateText(account.lastScan)}`,'meta'));
    if(account.scanCursor)card.append(make('p','More messages are queued for the next scan.'));
    if(account.lastError)card.append(make('p',account.lastError,'review-warning'));
    const actions=make('div',undefined,'actions');actions.append(action('Scan account',async()=>{const result=await api('/api/scan',{accountId:account.id});notify(`Scanned ${result.handled} new messages${result.more?'; more are queued':''}.`);}),action('Disconnect account',async()=>{await api('/api/accounts/remove',{id:account.id});notify('Account disconnected; its local summaries and drafts were removed.');}));card.append(actions);root.append(card);
  }
}
function renderSuggestions() {
  const root=$('suggestions-list');root.replaceChildren();
  for(const suggestion of automationState.suggestions.slice().reverse()) {
    const card=make('article',undefined,'record');card.append(make('h3','Resume changes to review'),make('p',suggestion.status,'meta'));
    for(const text of suggestion.explanation)card.append(make('p',text));
    card.append(make('p','Proposed skill order: '+suggestion.skills.join(', ')),make('p','The export highlights verified skills and preserves the original resume content. Review the compiled layout before approving a new PDF.','field-hint'));
    const actions=make('div',undefined,'actions');
    if(suggestion.status==='pending')actions.append(action('Approve & export LaTeX',async()=>{const result=await api('/api/resumes/suggestion',{id:suggestion.id,action:'approve'});downloadData(result.name,result.latex,'application/x-tex');notify(result.message);}),action('Keep existing resume',async()=>{const result=await api('/api/resumes/suggestion',{id:suggestion.id,action:'reject'});notify(result.message);}));
    if(suggestion.latex)actions.append(action('Download approved LaTeX',async()=>downloadData('resume-suggested.tex',suggestion.latex,'application/x-tex')));
    card.append(actions);root.append(card);
  }
}
async function perform(button,fn,refresh=true) {button.disabled=true;try{await fn();if(refresh)await loadAutomation(false);}catch(error){notify(friendlyError(error),true);}finally{button.disabled=false;}}
for(const view of ['automation','profile','accounts'])$(view+'-tab').onclick=()=>showView(view);
$('begin-profile').onclick=()=>showView('profile');
$('automation-refresh').onclick=()=>loadAutomation(false);$('refresh-accounts').onclick=()=>loadAutomation(true);$('alert-filter').onchange=renderAlerts;
$('scan-now').onclick=function(){perform(this,async()=>{const result=await api('/api/scan',{accountId:$('scan-account').value});notify(`Scanned ${result.handled} new messages${result.more?'; more are queued':''}.`);});};
$('upload-resume').onclick=function(){perform(this,async()=>{const file=$('resume-upload').files[0];if(!file)throw new Error('Choose a resume file first.');if(file.size>8*1024**2)throw new Error('Choose a file smaller than 8 MB.');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=65536)binary+=String.fromCharCode(...bytes.subarray(i,i+65536));await api('/api/resumes/upload',{name:file.name,data:btoa(binary),tags:$('resume-tags').value});$('resume-upload').value='';notify('Resume saved locally. Review and approve it before use.');});};
$('save-profile').onclick=function(){perform(this,async()=>{const profile=Object.fromEntries(['name','email','identity','skills','projects','interests','persona'].map(key=>[key,$('profile-'+key).value]));await api('/api/profile',{...profile,confirmed:$('profile-confirmed').checked});notify('Confirmed profile saved.');});};
$('save-oauth').onclick=function(){perform(this,async()=>{await api('/api/oauth/config',{clientId:$('oauth-client').value.trim(),clientSecret:$('oauth-secret').value.trim()});$('oauth-secret').value='';notify('Google app settings saved securely. Connect an account next.');});};
$('connect-google').onclick=function(){perform(this,async()=>{const result=await api('/api/oauth/connect',{calendar:$('grant-calendar').checked,send:$('grant-send').checked});window.open(result.url,'_blank','noopener,noreferrer');notify('Complete consent in your browser, then select Refresh accounts.');});};
$('save-schedule').onclick=function(){perform(this,async()=>{await api('/api/settings',{enabled:$('schedule-enabled').checked,times:$('schedule-times').value.split(',').map(v=>v.trim()).filter(Boolean),timezone:$('schedule-zone').value.trim(),query:$('schedule-query').value,lookbackDays:Number($('schedule-lookback').value),model:$('schedule-model').value,calendar:$('schedule-calendar').checked,notifications:$('schedule-notifications').checked,reminderMinutes:Number($('reminder-minutes').value),autoDraft:$('auto-draft').checked,autoSend:$('auto-send').checked,resumeId:$('default-resume').value,allowedRecruiters:$('allowed-recruiters').value.split(/[,\n]/).map(v=>v.trim()).filter(Boolean),template:$('application-template').value,signature:$('application-signature').value,autoSendTailored:$('auto-send-tailored').checked});notify('Schedule and permissions saved.');});};
$('learn-style').onclick=function(){perform(this,async()=>{const accountId=$('scan-account').value||automationState.accounts[0]?.id;if(!accountId)throw new Error('Connect a Gmail account first.');notify('Reading your Sent mail (read-only)…');const result=updateSignatureFrom(await api('/api/style/learn',{accountId}));notify(`Learned your style from ${result.learned} sent applications. Nothing was sent or changed in Gmail.`);});};
$('clear-style').onclick=function(){perform(this,async()=>{await api('/api/style/clear',{});notify('Learned style removed from this computer.');});};
$('enable-startup').onclick=function(){perform(this,async()=>{await api('/api/startup',{enabled:true});notify('InboxPilot will start after you sign in to Windows.');});};
$('disable-startup').onclick=function(){perform(this,async()=>{await api('/api/startup',{enabled:false});notify('Windows startup disabled.');});};
$('open-overleaf').onclick=function(){perform(this,async()=>{const result=await api('/api/overleaf/project',{url:$('overleaf-url').value.trim(),authorized:$('overleaf-authorized').checked});window.open(result.url,'_blank','noopener,noreferrer');notify('Open the authorized project and import your approved LaTeX changes.');});};
document.addEventListener('session-ready',()=>loadAutomation(true));
document.addEventListener('models-ready',()=>{
  const select=$('schedule-model');fillModelSelect(select,select.value||automationState?.settings.model||selected);
});
