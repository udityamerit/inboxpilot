let automationState=null;
const make=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
const dateText=value=>value?new Date(value).toLocaleString():'Not yet';
// The card of one entry in a list, and a line that names another page together with the button that opens it.
const cardIn=(list,id)=>[...$(list).querySelectorAll('article')].find(card=>card.dataset.id===id);
function lineWithWay(text,className,here) {
  const line=make('p',text,className),way=wayFrom(text,here);
  if(way){const button=make('button',way.label,'text-button');button.type='button';button.onclick=way.go;line.append(' ',button);}
  return line;
}
const timeText=value=>new Date(value).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
const sizeText=bytes=>bytes<1024?`${bytes} bytes`:bytes<1024**2?`${Math.round(bytes/1024)} KB`:`${(bytes/1024**2).toFixed(1)} MB`;
// `fn` can return a function that takes you to its result. It runs once the page shows the new state.
function action(label,fn,style='secondary') {const button=make('button',label,style);button.onclick=async()=>{button.disabled=true;try{const then=await fn();await loadAutomation(false);if(typeof then==='function')then();}catch(error){notify(friendlyError(error),true);}finally{button.disabled=false;}};return button;}
function downloadData(name,data,mime='text/plain') {
  const bytes=typeof data==='string'?data:data;
  const url=URL.createObjectURL(new Blob([bytes],{type:mime}));const a=make('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
// The first answer takes a fraction of a second. One that does not come is asked for again.
const FIRST_ANSWER=12000;
const profileNotShown=text=>$('hub-missing').replaceChildren(make('li',text));
// A form that was not filled yet is empty on the page although your details are stored. It cannot be saved before that.
let formsFilled=false;
const FORMS=['save-profile','hub-save','save-schedule'];
const lockForms=locked=>{formsFilled=!locked;for(const id of FORMS)$(id).disabled=locked;};
lockForms(true);
// While waiting applications get their resume and signature, the page looks again by itself, less often after a minute.
let renewalWatch=null,renewalLooks=0;
function watchRenewal() {
  clearTimeout(renewalWatch);if(!automationState.renewing){renewalLooks=0;return;}
  renewalWatch=setTimeout(()=>document.hidden?watchRenewal():loadAutomation(false),++renewalLooks>15?30000:4000);
}
async function loadAutomation(fillForms=false) {
  try {const requests=automationState?.requests;automationState=await api('/api/automation/state',undefined,automationState?undefined:AbortSignal.timeout(FIRST_ANSWER));renderAutomation();window.appTheme.set(automationState.settings.theme||'light');showTheme();if(fillForms)fillAutomationForms();announceReady(requests);watchRenewal();pageReady();}
  catch(error){
    // Never show empty pages as if nothing were there: say that loading failed, and try again.
    if(!automationState&&error.status!==423){profileNotShown('InboxPilot could not load your profile just now. Nothing was removed. It tries again by itself.');if(!loadAutomation.again)notify(friendlyError(error),true);loadAutomation.again=setTimeout(()=>loadAutomation(true),4000);return;}
    notify(friendlyError(error),true);
  }
}
// One part that cannot be shown must not leave the others empty. What went wrong is noted for App health.
const showPart=draw=>{try{draw();}catch(error){pageProblem(error);}};
function populateResumes(select,selectedId='',none='Choose an approved resume') {
  select.replaceChildren(new Option(none,''));
  for(const file of automationState.attachments.filter(item=>item.approved&&item.mimeType!=='application/x-tex'))select.add(new Option(file.name,file.id));
  select.value=selectedId;
}
// The resume that goes with every application, or nothing when each one gets the closest.
const mainResume=()=>automationState.settings.resumePick==='closest'?null:automationState.attachments.find(file=>file.id===automationState.settings.resumeId&&file.approved&&file.mimeType!=='application/x-tex')||null;
// The list in Application rules follows what is stored, unless you have just chosen something else there.
function showDefaultResume(select=$('default-resume')) {
  const stored=mainResume()?.id||'',picked=select.value!==(select.dataset.stored??select.value)&&automationState.attachments.some(file=>file.id===select.value&&file.approved)?select.value:stored;
  populateResumes(select,picked,automationState.attachments.some(file=>file.approved)?'The one closest to each job':'No approved resume yet');select.dataset.stored=stored;
}
function renderAutomation() {
  const s=automationState;
  $('onboarding-note').hidden=s.profile.confirmed&&s.accounts.length>0;
  renderScanStatus();if(s.running||waitingRequests().length)watchScan();
  $('scan-account').replaceChildren(...(s.accounts.length>1?[new Option('All accounts','all')]:[]));if(!s.accounts.length)$('scan-account').add(new Option('Connect a Gmail account',''));for(const account of s.accounts)$('scan-account').add(new Option(account.email,account.id));$('scan-account').value=[...$('scan-account').options].some(option=>option.value===s.settings.account)?s.settings.account:$('scan-account').options[0]?.value||'';
  $('showing-account').textContent=!s.accounts.length?'Personal workspace':s.settings.account==='all'?(s.accounts.length>1?'All accounts':s.accounts[0].email):`Only ${chosenEmail()}`;
  $('scan-now').disabled=s.running||!s.accounts.length;$('scan-mode').value=s.settings.scanMode==='all'?'all':'important';
  [renderAlerts,renderFiltered,renderSending,renderDrafts,renderResumes,renderAccounts,renderSuggestions,renderCloud,renderStyle,renderPrivacy,window.renderProfileHub,window.renderRoutines].forEach(showPart);
  $('audit-list').replaceChildren(...s.audit.map(item=>make('div',`${dateText(item.at)} — ${item.message}`,'audit-item')));
  $('storage-usage').textContent=`${(s.storageBytes/1024**2).toFixed(1)} MB of 100 MB used. Kept only on this PC. Up to 8 MB per file.`;
}
window.automationSettings=()=>automationState?.settings;
const chosenEmail=()=>automationState.accounts.find(account=>account.id===automationState.settings.account)?.email||'';
function renderScanStatus() {
  const s=automationState;
  const checks=s.accounts.filter(account=>s.settings.account==='all'||account.id===s.settings.account).map(account=>account.lastCheck).filter(Boolean).sort(),last=checks.at(-1);
  const when=s.settings.sync==='interval'?`Scans every ${s.settings.intervalMinutes} minutes`:s.settings.sync==='times'?`Automatic scans: ${s.settings.times.join(', ')} (${s.settings.timezone})`:s.googleRules?.on?'Live: new mail is looked for every few minutes':'Live: new mail is read within about two minutes';
  $('automation-status').textContent=s.running?scanProgressText(s.progress):s.settings.enabled?`${when}${last?` · last check ${timeText(last)}`:''}`:'Automatic scanning is paused. Set up your accounts and schedule.';
}
// Important-only scans first sort the new emails, then read the important ones in full.
function scanProgressText(p) {
  if(p?.phase==='sorting')return p.total?`Sorting your new mail: ${p.done} of ${p.total} checked…`:'Sorting your new mail…';
  if(p?.phase==='checking')return `Looking inside the rest for your name and recruiters' addresses: ${p.done} of ${p.total}…`;
  if(p?.phase==='drafting')return `Writing application drafts: ${p.done} of ${p.total}…`;
  if(p?.phase==='reading'&&p.mode==='important')return p.total?`Reading the important emails: ${p.done} of ${p.total} (${p.checked} new ${p.checked===1?'email':'emails'} sorted)…`:'Finishing the scan…';
  return p?.total?`Scanning your mail… ${p.done} of ${p.total} emails read`:'Scanning your mail…';
}
// While a scan runs, update only the status line and the alert list so open panels and forms elsewhere stay as they are.
async function refreshScanProgress() {
  try{
    const before=automationState?.alerts.length,drafts=draftsMark(),requests=automationState?.requests,line=requestsMark();automationState=await api('/api/automation/state');renderScanStatus();
    if(automationState.alerts.length!==before||requestsMark()!==line){renderAlerts();renderFiltered();}
    renderSending();if(draftsMark()!==drafts||requestsMark()!==line)renderDrafts();announceReady(requests);
  }catch{}
}
// Mail found by Live sync shows as it arrives: while the window is open, the brief is checked every 20 seconds.
setInterval(async()=>{if(document.hidden||scanWatch||!automationState)return;await refreshScanProgress();if(automationState.running||waitingRequests().length)watchScan();},20000);
// A scan started elsewhere (on schedule, or before this page loaded) still shows its progress, then a full refresh when it ends.
let scanWatch=null;
function watchScan() {
  if(scanWatch)return;
  scanWatch=setInterval(async()=>{await refreshScanProgress();if(!automationState.running&&!waitingRequests().length){clearInterval(scanWatch);scanWatch=null;await loadAutomation(false);}},5000);
}
// Changes whenever a card under Applications to review would read differently; minutes count while something waits to go out.
function draftsMark() {
  if(!automationState)return '';
  return JSON.stringify(automationState.drafts.map(draft=>[draft.id,draft.status,draft.sendAt,draft.gmail?.messageId,draft.gmailError,draft.held?.length,!!draft.google,draft.reviewNotes?.length,draft.unwritten?.next,draft.unwritten?.tries,draft.earlier?.at,letterNow(draft),draft.status==='outbox'?minutesTo(draft.sendAt):0]));
}
// Applications of an account you have not chosen are not shown, but one about to go out is never kept quiet.
function elsewhereText() {
  const {going=0,waiting=0}=automationState.elsewhere||{},parts=[going&&`${going} about to go out`,waiting&&`${waiting} waiting for you`].filter(Boolean);
  return parts.length?` Your other account has ${parts.join(' and ')}. Choose All accounts to see ${going+waiting===1?'it':'them'}.`:'';
}
// Its letter is being written at this moment.
const letterNow=draft=>!!automationState?.writing?.includes(draft.id);
const requestsMark=()=>JSON.stringify((automationState?.requests||[]).map(item=>[item.id,item.status]));
const minutesTo=value=>Math.max(0,Math.ceil((new Date(value)-Date.now())/60000));
// How applications are sent now, and what has stopped them.
function renderSending() {
  const s=automationState,sending=s.sending||{},mode=s.settings.applications==='automatic'?'automatic':'manual',own=Object.values(s.settings.sources||{}).filter(value=>value!=='same'&&value!==mode).length;
  if(document.activeElement!==$('applications-mode'))$('applications-mode').value=mode;
  $('sending-pause').textContent=sending.paused?'Sending is paused':'Pause all sending';$('sending-pause').classList.toggle('is-paused',!!sending.paused);
  $('applications-hint').textContent=(sending.automatic?`An application that passes all eleven checks goes out from your personal Gmail ${s.settings.undoMinutes?`after ${s.settings.undoMinutes} ${s.settings.undoMinutes===1?'minute':'minutes'}, and you can cancel it until then`:'straight away'}. The others wait here with the reason.`:'Every application waits here for you. Read it, then approve or discard it; nothing goes out by itself.')
    +(own?' One source has its own setting under Accounts & schedules.':'')+(sending.today?` Daily limit: ${sending.today} of ${s.settings.dailyCap} used.`:'')+elsewhereText();
  const text=sending.paused?'All sending is paused. Nothing goes out until you resume it. When you approve an application, InboxPilot asks whether to resume.':sending.auto?`Automatic sending is paused. ${sending.auto.reason}`:'';
  $('sending-note').hidden=!text;if($('sending-note').dataset.text!==text){$('sending-note').dataset.text=text;$('sending-note-text').replaceChildren(...lineWithWay(text,'','automation').childNodes);}
}
function fillAutomationForms() {
  const s=automationState;
  for(const key of ['name','email','identity','skills','projects','interests','persona'])$('profile-'+key).value=s.profile[key]||'';
  $('profile-confirmed').checked=s.profile.confirmed;
  window.fillProfileHub();
  $('oauth-client').value=s.clientId;
  $('schedule-portals').value=(s.settings.jobPortals||[]).join(', ');$('schedule-sync').value=s.settings.sync||'live';$('schedule-interval').value=s.settings.intervalMinutes||30;showSyncFields();
  $('schedule-times').value=s.settings.times.join(', ');$('schedule-zone').value=s.settings.timezone;$('schedule-query').value=s.settings.query;$('schedule-lookback').value=s.settings.lookbackDays;$('schedule-keep').value=s.settings.keepDays||30;$('reminder-minutes').value=s.settings.reminderMinutes;
  for(const [id,key] of [['schedule-enabled','enabled'],['schedule-notifications','notifications'],['schedule-calendar','calendar'],['auto-draft','autoDraft'],['rules-cloud','automaticCloud']])$(id).checked=!!s.settings[key];
  $('application-template').value=s.settings.template;$('application-signature').value=s.settings.signature||'';
  $('rules-applications').value=s.settings.applications||'manual';$('rules-recruiter').value=s.settings.sources?.recruiter||'same';$('rules-placement').value=s.settings.sources?.placement||'same';$('rules-undo').value=s.settings.undoMinutes;$('rules-cap').value=s.settings.dailyCap;
  $('rules-quiet').checked=!!s.settings.quietHours?.on;$('rules-quiet-from').value=s.settings.quietHours?.from||'23:00';$('rules-quiet-to').value=s.settings.quietHours?.to||'07:00';$('rules-only').value=(s.settings.onlyTo||[]).join(', ');$('rules-blocked').value=(s.settings.blocked||[]).join(', ');
  $('default-resume').value='';delete $('default-resume').dataset.stored;showDefaultResume();
  if(s.overleaf){$('overleaf-url').value=s.overleaf.url;$('overleaf-authorized').checked=true;}
  fillModelSelect($('schedule-model'),s.settings.model||selected);
  lockForms(false);
}
// The brief in four groups, the most pressing first; within a group the newest email comes first (pipeline/priority.mjs).
const PRIORITIES={high:'High priority',medium:'Medium priority',low:'Low priority',general:'General'},PER_GROUP=25;
const groupOpen={high:true,medium:true,low:false,general:false},groupAll=new Set();
function renderAlerts() {
  const root=$('alerts-list'),filter=$('alert-filter').value;
  const kind=alert=>filter==='shortlist'?alert.matches?.length:filter==='job'?alert.category==='job':filter==='all'||alert.priority.level===filter;
  const alerts=automationState.alerts.filter(kind);
  if(!alerts.length){root.replaceChildren(make('p',automationState.alerts.length?'No emails in this group.':'No matching emails yet. Connect Gmail and run your first scan.','empty-note'));return;}
  root.replaceChildren();
  for(const [level,label] of Object.entries(PRIORITIES)) {
    const list=alerts.filter(alert=>alert.priority.level===level);if(!list.length)continue;
    const box=make('details',undefined,`priority-group ${level}`),summary=make('summary',label),cards=make('div',undefined,'record-list'),only=filter===level||filter==='shortlist';
    summary.append(make('span',String(list.length),'priority-count'));box.open=only||groupOpen[level];
    const fill=()=>{const shown=groupAll.has(level)?list:list.slice(0,PER_GROUP);cards.replaceChildren(...shown.map(alertCard));if(shown.length<list.length){const more=make('button',`Show ${list.length-shown.length} more`,'secondary');more.type='button';more.onclick=()=>{groupAll.add(level);fill();};cards.append(more);}};
    // The cards of a closed group are made when it is opened.
    if(box.open)fill();
    box.ontoggle=()=>{if(!only)groupOpen[level]=box.open;if(box.open&&!cards.children.length)fill();};
    box.append(summary,cards);root.append(box);
  }
}
const FOUND={'exact-id':'Your ID is','exact-email':'Your email address is','possible-name':'Your name is','possible-image-match':'Your details may be'};
function alertCard(alert) {
  const card=make('article',undefined,`record ${alert.priority.level}${alert.read?' is-read':''}`);card.dataset.id=alert.id;if(!alert.bounce)card.append(make('span',alert.category,'badge'));
  if(alert.priority.why)card.append(make('span',alert.priority.why,`badge why-${alert.priority.level}`));
  card.append(make('h3',alert.subject),make('p',`${alert.from} · ${dateText(alert.receivedAt)}`,'meta'),make('p',alert.summary));
  if(alert.toDo)card.append(make('p',`For you to do: ${alert.toDo}`,'review-warning'));
  if(alert.match)card.append(make('p',alert.match.text,`fit-line fit-${alert.match.level}`));
  if(alert.eligibilityCheck)card.append(eligibilityLine(alert.eligibilityCheck));
  if(alert.copies?.length){const names=[...new Set(alert.copies.map(copy=>automationState.accounts.find(account=>account.id===copy.accountId)?.email).filter(Boolean))];card.append(make('p',`The same email also reached ${names.length?names.join(', '):'another inbox'}; it was read once.`,'meta'));}
  const places=new Set();
  for(const match of alert.matches||[]){const place=`${FOUND[match.confidence]||'Your details are'} in ${match.source||'this email'}:`;if(!places.has(place))card.append(make('p',place,'meta'));places.add(place);card.append(make('blockquote',match.excerpt));}
  if(alert.genuine){card.append(make('p',alert.genuine.verdict==='likely-scam'?'Likely scam. You asked to read it anyway; do not pay, share documents or reply before you check:':'Check this before you act:','review-warning'));for(const reason of alert.genuine.reasons||[])card.append(make('p',reason,'review-warning'));}
  for(const note of alert.notes.show)card.append(make('p',note,'review-warning'));
  if(alert.openings?.length)card.append(openingsList(alert));
  if(alert.change?.status==='cancelled')card.append(make('p',`Cancelled${alert.change.previousStart?`: it was planned for ${dateText(alert.change.previousStart)}`:''}.${alert.change.linkedTo?.length?' The earlier email about it is marked cancelled, and so is its calendar entry if it had one.':''}`,'review-warning'));
  if(alert.linkQuestion)card.append(linkQuestion(alert));
  const calendarText={added:'added','not-added':'not added',moved:'moved to the new time',cancelled:'marked cancelled'};
  if(alert.event?.status==='moved')card.append(make('p',`Moved to ${dateText(alert.event.movedTo)} by a later email. This time no longer applies.`,'review-warning'));
  else if(alert.event?.status==='cancelled')card.append(make('p',`Cancelled by a later email. It was planned for ${dateText(alert.event.start)}.`,'review-warning'));
  else if(alert.event)card.append(make('p',`${alert.event.status==='rescheduled'?'Moved: now ':'Event: '}${dateText(alert.event.start)} – ${dateText(alert.event.end)}${alert.event.endAssumed?' (no end time given)':''}${alert.event.previousStart?`, was ${dateText(alert.event.previousStart)}`:''}. Calendar: ${calendarText[alert.calendarStatus]||alert.calendarStatus}.`));
  if(alert.calendarHint==='batch'&&alert.event&&alert.calendarStatus!=='added'&&!['moved','cancelled'].includes(alert.event.status))card.append(make('p','Sent to the whole batch, so it was not added to your calendar. Add it if you registered for this drive.','meta'));
  if(!alert.event&&alert.timeOptions?.length)card.append(make('p',`Several times are given (${alert.timeOptions.map(option=>dateText(option.start)).join('; ')}). Check the email for yours.`,'review-warning'));
  else if(!alert.event&&!alert.change&&['interview','test','shortlist'].includes(alert.category))card.append(make('p','Review the original message for the exact date, time and time zone before creating a calendar event.','review-warning'));
  if(alert.deadline)card.append(make('p',`Deadline: ${alert.deadline.timeGiven?dateText(alert.deadline.at):new Date(alert.deadline.at).toLocaleDateString()} (“${alert.deadline.quote}”).`,'meta'));
  const actions=make('div',undefined,'actions');
  const account=automationState.accounts.find(item=>item.id===alert.accountId);
  // The Message-ID finds exactly this email; older summaries fall back to its subject.
  const rfc822=String(alert.rfc822Id||'').replace(/^<|>$/g,''),search=rfc822?`rfc822msgid:${rfc822}`:alert.subject;
  const link=make('a','Open original email','button secondary');link.href=`https://mail.google.com/mail/u/?authuser=${encodeURIComponent(account?.email||'')}#search/${encodeURIComponent(search)}`;link.target='_blank';link.rel='noreferrer';actions.append(link);
  if(alert.event&&!['moved','cancelled'].includes(alert.event.status)&&!alert.linkQuestion&&alert.calendarStatus!=='added')actions.append(action('Add to Calendar',async()=>{await api('/api/calendar/add',{id:alert.id});notify('Calendar event created.');}));
  const written=automationState.drafts.find(draft=>draft.alertId===alert.id);
  if(alert.category==='job'&&!alert.openings?.length)actions.append(written?openControl(written,'Open application','secondary'):requestControl(alert,'','secondary'));
  // What you need less often, and how the email was read, stay folded away.
  const more=make('div',undefined,'actions');
  if(alert.category==='job')more.append(action('Suggest resume changes',async()=>{const resume=automationState.settings.resumeId||automationState.attachments.find(file=>file.approved)?.id;if(!resume)throw new Error('Upload a resume under Profile & resumes and approve it first.');const {id}=await api('/api/resumes/suggest',{resumeId:resume,alertId:alert.id});notify('Suggestions are ready for review. Your approved resume has not changed.');return ()=>goTo('profile',()=>cardIn('suggestions-list',id));}));
  if(alert.attachmentNotes?.length)more.append(account?.retry?.includes(alert.messageId)?make('span','Queued for the next scan','reviewed-label'):action('Queue another scan',async()=>{await api('/api/alerts/retry',{id:alert.id});notify('Queued. Select Scan now to read it again, or wait for the next scheduled scan.',false,SCAN_NOW);}));
  actions.append(alert.read?make('span','✓ Reviewed','reviewed-label'):action('Mark reviewed',()=>api('/api/alerts/read',{id:alert.id})));card.append(actions);
  if(more.children.length||alert.notes.aside.length){const box=make('details',undefined,'card-more');box.append(make('summary','More'),...alert.notes.aside.map(note=>make('p',note,'meta')));if(more.children.length)box.append(more);card.append(box);}
  return card;
}
// A change email that could refer to more than one earlier event: you choose which, or none.
function linkQuestion(alert) {
  const box=make('div',undefined,'link-question'),verb=alert.linkQuestion.status==='cancelled'?'cancel':'move';
  box.append(make('p',`Which event does this email ${verb}? InboxPilot found more than one from this company.`,'review-warning'));
  const choices=make('div',undefined,'actions');
  for(const option of alert.linkQuestion.candidates)choices.append(action(`${option.title}, ${dateText(option.start)}`,async()=>{await api('/api/alerts/link',{id:alert.id,target:option.alertId});notify(verb==='move'?'The event and its calendar entry now show the new time.':'The event is marked cancelled.');}));
  choices.append(action('None of these',async()=>{await api('/api/alerts/link',{id:alert.id,target:''});notify('Kept as a separate event.');},'secondary'));
  box.append(choices);return box;
}
// What InboxPilot left out or held back, newest first, with the reason and a way to have it read anyway.
function renderFiltered() {
  const list=automationState.filtered||[],root=$('filtered-list');if(!root)return;
  $('filtered-summary').textContent=`Filtered (${list.length})`;root.replaceChildren();
  if(!list.length){root.append(make('p','Nothing has been filtered yet.','empty-note'));return;}
  for(const entry of list.slice().reverse().slice(0,100)) {
    const card=make('article',undefined,'record filtered-item');
    card.append(make('h3',entry.subject),make('p',`${entry.from} · ${dateText(entry.at)}`,'meta'),make('p',entry.reason,entry.reason==='Likely scam'?'review-warning':'meta'));
    for(const reason of entry.reasons||[])card.append(make('p',reason,'review-warning'));
    const actions=make('div',undefined,'actions');actions.append(action('Read it anyway',async()=>{await api('/api/filtered/read',{id:entry.id});notify('Queued. Select Scan now to read it in full, or wait for the next scan.',false,SCAN_NOW);}));
    card.append(actions);root.append(card);
  }
}
// A list of openings (such as a placement office's) shows each post with its recruiter; posts that fit at least partly are drafted by themselves.
const FIT_TEXT={strong:'fits your profile',some:'partly fits',none:'does not fit your profile'};
// Your eligibility for a drive or post, from your academics: met, not met, or what your profile still needs.
function eligibilityLine(check){const words={eligible:'Eligible','not-eligible':'Not eligible',unknown:'Eligibility unknown'};return make('span',`${words[check.status]}. ${check.summary}`,`eligibility-line eligibility-${check.status}`);}
function openingsList(alert) {
  const box=make('div',undefined,'openings');box.append(make('p',alert.openings.length===1?'1 opening in this email':`${alert.openings.length} openings in this email`,'meta'));
  const list=make('ul');
  for(const opening of alert.openings) {
    const item=make('li');item.append(make('strong',[opening.role||'Opening',opening.company].filter(Boolean).join(' at ')),make('span',` · ${opening.recruiterEmail}${opening.match?'':` · ${FIT_TEXT[opening.fit]||'fit not judged'}`}`,'meta'));
    if(opening.match)item.append(make('span',opening.match.text,`fit-line fit-${opening.match.level}`));
    if(opening.eligibilityCheck)item.append(eligibilityLine(opening.eligibilityCheck));
    if(opening.eligibility||opening.deadline)item.append(make('span',[opening.eligibility?` · Eligibility: ${opening.eligibility}`:'',opening.deadline?` · Apply by ${opening.deadline.timeGiven?dateText(opening.deadline.at):new Date(opening.deadline.at).toLocaleDateString()}`:''].join(''),'meta'));
    const drafted=automationState.drafts.find(draft=>draft.alertId===alert.id&&draft.to===opening.recruiterEmail);
    if(drafted)item.append(make('span',' · Draft ready','reviewed-label'),openControl(drafted,'Open application','text-button'));
    else if(opening.applyByEmail)item.append(requestControl(alert,opening.recruiterEmail,'text-button'));
    list.append(item);
  }
  box.append(list);return box;
}
const openApplication=id=>document.dispatchEvent(new CustomEvent('open-application',{detail:id}));
function openControl(draft,label,style) {const button=make('button',label,style);button.type='button';button.onclick=()=>openApplication(draft.id);return button;}
// Applications you asked for that are still to be written: the line, and where each one stands.
const waitingRequests=()=>(automationState?.requests||[]).filter(request=>request.status!=='failed');
const jobName=item=>[item.role,item.company].filter(Boolean).join(' at ')||item.subject||'this job';
function requestControl(alert,recruiterEmail,style) {
  const request=(automationState.requests||[]).find(item=>item.alertId===alert.id&&item.recruiterEmail===recruiterEmail);
  if(!request||request.status==='failed')return action(request?'Try drafting again':'Draft application',()=>askForDraft(alert.id,recruiterEmail),style);
  const place=waitingRequests().indexOf(request);
  return make('span',request.status==='writing'?'Writing it now…':place<=1?'Next in line':`Number ${place+1} in line`,'queue-note');
}
async function askForDraft(alertId,recruiterEmail) {
  const result=await api('/api/drafts/create',{alertId,recruiterEmail});
  notify(result.place>1?`Added. ${result.place-1===1?'One application is':`${result.place-1} applications are`} ahead of it. You can add more meanwhile.`:'Writing this application in your style. You can add more meanwhile.');
}
// Says when an application you asked for is ready, wherever you are in InboxPilot by then.
function announceReady(before) {
  const now=new Map((automationState.requests||[]).map(item=>[item.id,item]));
  for(const request of before||[]) {
    const left=now.get(request.id),written=left?null:automationState.drafts.filter(draft=>draft.alertId===request.alertId).at(-1);
    if(written)notify(`Your application for ${jobName(request)} is ready under Applications.`,false,{label:'Show it',go:()=>openApplication(written.id)});
    else if(left?.status==='failed'&&request.status!=='failed')notify(`The application for ${jobName(request)} could not be written. ${left.error}`,true,wayFrom(left.error)||{label:'Show it',go:()=>{applicationsGroup='all';renderApplications();goTo('applications',()=>cardIn('applications-list',request.id));}});
  }
}
// Never wipe a letter the person is still editing; the list refreshes when they close the editor.
function editing(root) {
  const open=root.querySelector('.draft-editor')?.dataset.draft;
  return !!open&&automationState.drafts.some(draft=>draft.id===open&&draft.status==='review');
}
// What is about to go out comes first, the next one on top; then the newest.
function draftsInOrder() {
  const list=automationState.drafts.slice().reverse(),going=list.filter(draft=>draft.status==='outbox').sort((a,b)=>a.sendAt.localeCompare(b.sendAt));
  return [...going,...list.filter(draft=>draft.status!=='outbox')];
}
function renderDrafts() {
  renderApplications();
  const root=$('drafts-list');if(editing(root))return;
  root.replaceChildren();
  if(!automationState.drafts.length){root.append(make('p','Job applications will appear here after scanning. Upload and approve a resume to enable attachments.','empty-note'));return;}
  // What was sent is only under Applications, in Sent.
  const open=draftsInOrder().filter(GROUPS.all[1]);
  if(!open.length){root.append(make('p',NOTHING_OPEN,'empty-note'));return;}
  for(const draft of open.slice(0,100))root.append(draftCard(draft));
}
// The Applications page: the same cards, with the letter to read and Approve & send on the card itself.
// One that was sent is only in Sent, never among those still to send.
const GROUPS={all:['Not sent yet',draft=>draft.status!=='sent'],review:['Waiting for you',draft=>['review','uncertain'].includes(draft.status)&&!draft.unwritten],outbox:['Going out',draft=>['outbox','sending'].includes(draft.status)],writing:['Being written',draft=>draft.status==='review'&&!!draft.unwritten],sent:['Sent',draft=>draft.status==='sent']};
let applicationsGroup='all';
const NOTHING_OPEN='Nothing is left to send. The applications you sent are under Applications, in Sent.';
function renderApplications() {
  const root=$('applications-list'),requests=automationState.requests||[],drafts=draftsInOrder(),sending=automationState.sending||{};
  const count=name=>drafts.filter(GROUPS[name][1]).length+(['all','writing'].includes(name)?requests.length:0);
  $('applications-status').textContent=sending.paused?'All sending is paused. When you approve an application, InboxPilot asks whether to resume it.':sending.auto?`Automatic sending is paused. ${sending.auto.reason}`
    :`${sending.automatic?'Automatic: applications that pass every check go out by themselves.':'Manual: nothing goes out until you approve it.'} Daily limit: ${sending.today||0} of ${automationState.settings.dailyCap} used.${elsewhereText()}`;
  $('applications-filter').replaceChildren(...Object.entries(GROUPS).map(([name,[label]])=>{const button=make('button',`${label} ${count(name)}`,'secondary');button.type='button';button.setAttribute('aria-pressed',String(name===applicationsGroup));button.onclick=()=>{applicationsGroup=name;root.querySelector('.draft-editor')?.remove();renderApplications();};return button;}));
  if(editing(root))return;
  const shown=drafts.filter(GROUPS[applicationsGroup][1]).slice(0,200).map(draft=>draftCard(draft,true)),line=['all','writing'].includes(applicationsGroup)?requests.map(requestCard):[];
  root.replaceChildren(...line,...shown);
  if(!root.children.length)root.append(make('p',{all:drafts.length?NOTHING_OPEN:'No applications yet. Choose Draft application on a job in Daily assistant, or let a scan prepare them.',review:'Nothing waits for you.',outbox:'Nothing is about to go out.',writing:'No application is being written.',sent:'No application has been sent yet.'}[applicationsGroup],'empty-note'));
}
function requestCard(request) {
  const failed=request.status==='failed',card=make('article',undefined,`record ${failed?'failed':'writing'}`),place=waitingRequests().indexOf(request);card.dataset.id=request.id;
  card.append(make('span',failed?'not written':request.status==='writing'?'being written':place<=1?'next in line':`number ${place+1} in line`,'badge'),make('h3',jobName(request)),make('p',`${request.recruiterEmail?`To: ${request.recruiterEmail}\n`:''}Asked ${dateText(request.at)}`,'meta'));
  if(failed)card.append(lineWithWay(request.error,'review-warning','applications'));
  const actions=make('div',undefined,'actions');
  if(failed)actions.append(action('Try again',()=>askForDraft(request.alertId,request.recruiterEmail)));
  if(request.status!=='writing'){actions.append(action('Remove',async()=>{await api('/api/drafts/unqueue',{id:request.id});notify('Removed. It will not be written.');}));}
  if(actions.children.length)card.append(actions);
  return card;
}
// What resuming means for everything else, said before you choose it.
function resumeText() {
  const others=automationState.drafts.filter(draft=>draft.status==='outbox').length+(automationState.elsewhere?.going||0);
  if(others)return `Sending then stays on, and ${others===1?'1 application that was about to go out goes':`${others} applications that were about to go out go`} out too. You can still cancel ${others===1?'it':'each one'} before that.`;
  return automationState.sending?.automatic?'Sending then stays on, and applications that pass every check go out by themselves again.':'Sending then stays on. Your other applications still wait for your OK, as you have set it up.';
}
// Your yes to one application. While sending is paused, the same question offers to resume it, so that nothing is refused
// after you approved it. `ready` gives the fingerprint of exactly what you saw. Nothing is returned when you chose Not yet.
async function approveAndSend({id,to,resume,ready}) {
  const goes=`goes to ${to} with ${resume||'no resume attached'}, straight away, and cannot be taken back.`;
  let paused=!!automationState.sending?.paused;
  while(true){
    if(!await askUser(paused?{title:'Resume sending and send this application?',text:`All sending is paused. If you resume it now, this application ${goes} ${resumeText()}`,yes:'Resume and send',no:'Not yet'}:{title:'Send this application?',text:`It ${goes}`,yes:'Send now',no:'Not yet'}))return null;
    const hash=await ready();
    if(paused)await api('/api/sending/resume',{});
    try{return await api('/api/drafts/send',{id,hash});}
    catch(error){
      // Sending was paused after this page last looked: ask again, with the pause in the question.
      if(error.code==='SENDING_PAUSED'&&!paused){paused=true;continue;}
      if(paused)await loadAutomation(false);
      throw error;
    }
  }
}
// The same for a list you confirm in Ask. True when it can go out.
async function resumeForList(count) {
  const sending=automationState?.sending||{};
  if(!sending.paused&&!sending.auto)return true;
  const why=sending.paused?'All sending is paused.':`Automatic sending is paused. ${sending.auto.reason}`;
  if(!await askUser({title:count===1?'Resume sending and send this application?':'Resume sending and send this list?',text:`${why} If you resume it now, ${count===1?'this application goes':'the applications on the list go'} out. ${resumeText()}`,yes:'Resume and send',no:'Not yet'}))return false;
  await api('/api/sending/resume',{});await loadAutomation(false);return true;
}
// Approve & send on a card: the draft as it stands in Gmail now. One you changed there is shown first.
async function sendFromCard(card,draft) {
  const seen=await api('/api/drafts/preview',{id:draft.id});
  if(seen.changedInGmail){notify('You changed this draft in Gmail. Read this version, then send it.');renderDraftEditor(card,seen.draft,seen.hash);return;}
  const resume=seen.draft.attachmentIds.map(id=>automationState.attachments.find(file=>file.id===id)?.name).filter(Boolean).join(', ');
  const result=await approveAndSend({id:draft.id,to:seen.draft.to,resume,ready:()=>seen.hash});
  if(result)await afterSending(draft.id,result);
}
function draftCard(draft,page=false) {
  const card=make('article',undefined,`record ${draft.status}`),waiting=draft.status==='outbox',here=page?'applications':'automation',stopped=automationState.sending?.paused||automationState.sending?.auto,wait=waiting?minutesTo(draft.sendAt):0;card.dataset.id=draft.id;
  const label=waiting?(stopped?'waits: sending is paused':wait>90?`goes out ${dateText(draft.sendAt)}`:`goes out in ${wait||1} ${wait>1?'minutes':'minute'}`):{review:'waits for you',sending:'sending now',sent:draft.bounced?'not delivered':'sent',uncertain:'not confirmed'}[draft.status]||draft.status;
  const missing=draft.status==='review'?draft.unwritten:null;
  card.append(make('span',missing?letterNow(draft)?'being written':missing.next?'letter to be written':'no letter yet':label,'badge'),make('h3',draft.subject),make('p',`From: ${automationState.accounts.find(a=>a.id===draft.accountId)?.email||'Disconnected account'}\nTo: ${draft.to||'no recipient yet'}`,'meta'));
  const files=draft.attachmentIds.map(id=>automationState.attachments.find(file=>file.id===id)?.name).filter(Boolean),lacks=!files.length&&['review','outbox'].includes(draft.status)&&!draft.strangeFiles?.length;
  const sentWith=draft.status!=='sent'?'':draft.lostResume?`${draft.lostResume.name} (no longer in InboxPilot)`:draft.attachmentIds.length?'sent with the email (the file is no longer in InboxPilot)':'';
  card.append(make('p','Resume: '+(files.join(', ')||sentWith||draft.strangeFiles?.join(', ')||(draft.status==='sent'?'none':'none attached yet'))));
  if(lacks)card.append(lineWithWay(automationState.attachments.some(file=>file.approved&&file.mimeType!=='application/x-tex')?'Your resume is being attached. This takes a moment.':'Add your resume under Profile & resumes. InboxPilot then attaches it here by itself.','review-warning',here));
  if(draft.status==='sent')card.append(make('p',`Sent ${dateText(draft.sentAt)}${draft.sentFrom==='gmail'?' by you, from Gmail':draft.approval?.mode==='rule'?' automatically':' with your approval'}.`,'meta'));
  if(draft.bounced)card.append(make('p',`Not delivered: ${draft.bounced.why}. ${draft.bounced.next}`,'review-warning'));
  if(draft.writer)card.append(make('p',`Written for this job in your style by ${draft.writer}`,'meta'));
  if(draft.editedInGmail&&draft.status!=='sent')card.append(make('p',`You changed this draft in Gmail (${dateText(draft.editedInGmail)}). InboxPilot uses that version.`,'meta'));
  if(draft.fit)card.append(make('p',draft.fit.text,'fit-line'));
  if(draft.resumeReason&&files.length)card.append(make('p',draft.resumeReason,'meta'));
  if(missing)card.append(lineWithWay(missingText(draft),'review-warning',here));
  if(draft.status==='review'&&!missing)for(const why of draft.held||[])card.append(lineWithWay(draft.google?why:`${draft.mode==='automatic'?'Held':'Worth checking'}: ${why}`,'review-warning',here));
  if(['review','outbox','uncertain'].includes(draft.status))for(const note of draft.reviewNotes||[])if(!(draft.held||[]).some(why=>why.endsWith(note)))card.append(lineWithWay(note,'review-warning',here));
  if(draft.gmailError&&['review','outbox'].includes(draft.status))card.append(make('p',`This draft is not up to date in your Gmail yet. ${draft.gmailError}`,'review-warning'));
  if(draft.error)card.append(lineWithWay(draft.error,'review-warning',here));
  if(draft.gates?.length)card.append(checksList(draft.gates));
  if(page&&draft.body&&!missing){const letter=make('details');letter.append(make('summary','Read the letter'),make('p',draft.body,'letter-text'));card.append(letter);}
  if(draft.earlier&&draft.status==='review')card.append(earlierLetter(draft));
  const actions=make('div',undefined,'actions');
  if(waiting)actions.append(action('Cancel',async()=>{const result=await api('/api/drafts/discard',{id:draft.id});notify(result.left?discardedText(result,'Cancelled. Nothing was sent.'):'Cancelled. Nothing was sent, and its draft was deleted from your Gmail.');},''),action('Review first',async()=>{await api('/api/drafts/keep',{id:draft.id});notify('This application now waits for you.');}));
  if(draft.status==='review'){if(draft.google)actions.append(action('Answer Google',()=>afterSending(draft.id,{google:draft.google}),''));else if(missing){if(!letterNow(draft))actions.append(action('Write it now',async()=>{await api('/api/drafts/write',{id:draft.id});notify('InboxPilot writes this letter now. It takes a minute or two.');watchScan();},''));}else if(page&&draft.to)actions.append(action('Approve & send',()=>sendFromCard(card,draft),''));const review=make('button',missing?'Write it myself':page?'Edit':'Review application','secondary');review.onclick=()=>openDraftEditor(review,card,draft);actions.append(review,action('Discard draft',async()=>{if(!await askUser({title:'Discard this application?',text:discardAsk(),yes:'Discard',danger:true}))return;notify(discardedText(await api('/api/drafts/discard',{id:draft.id}),'Draft discarded.'));}));}
  if(draft.status==='uncertain')actions.append(action('Check Sent mail',async()=>{const result=await api('/api/drafts/reconcile',{id:draft.id});notify(result.message);}));
  if(actions.children.length)card.append(actions);
  return card;
}
// Why the letter is missing, and what happens next.
function missingText(draft) {
  const {why,next}=draft.unwritten;
  if(letterNow(draft))return 'InboxPilot is writing this letter now. It takes a minute or two.';
  const reason=why?`${why} `:'';
  if(!next)return `${reason}InboxPilot does not try again by itself for now.`;
  return `${reason}The letter for this job is not written yet. InboxPilot tries ${minutesTo(next)>1?`again in ${waitText(minutesTo(next))}`:'again in a moment'} and keeps it out of your Gmail until then.`;
}
const waitText=minutes=>minutes<90?`${minutes} minutes`:`${Math.round(minutes/60)} hours`;
// The letter an application had before InboxPilot wrote a better one, or after you went back, the new one.
function earlierLetter(draft) {
  const box=make('details'),{newer}=draft.earlier;
  box.append(make('summary',newer?'See the new letter':'See the earlier letter'),make('p',draft.earlier.body,'letter-text'),action(newer?'Use the new letter':'Use the earlier letter',async()=>{await api('/api/drafts/earlier',{id:draft.id});notify(newer?'The new letter is back, here and in your Gmail.':'The earlier letter is back, here and in your Gmail.');}));
  return box;
}
const CHECKS={asks:'The email asks for applications by email',recipient:'The address is in the email and belongs to a recruiter',scam:'No sign of a scam',eligible:'You meet the criteria',fit:'The job fits you well enough',letter:'The letter passed every check and the resume is approved',duplicate:'You have not applied for this already',limits:'Within your daily limit',account:'It goes out from your personal Gmail',rules:'Your profile and rules have not changed',quiet:'Outside quiet hours'};
function checksList(gates) {
  const box=make('details'),passed=gates.filter(gate=>gate.ok).length,list=make('ul',undefined,'checks-list');box.append(make('summary',passed===gates.length?'All eleven checks passed':`${passed} of ${gates.length} checks passed`));
  for(const gate of gates){const item=make('li',CHECKS[gate.id]||gate.id,gate.ok?'':'held');if(gate.why)item.append(make('small',gate.why));else if(gate.until)item.append(make('small',`It waits until your quiet hours end (${timeText(gate.until)}).`));list.append(item);}
  box.append(list);return box;
}
// The editor opens on the draft as it stands in Gmail now.
async function openDraftEditor(button,card,draft) {
  if(card.querySelector('.draft-editor'))return;
  button.disabled=true;
  try {
    const seen=await api('/api/drafts/preview',{id:draft.id});
    if(seen.changedInGmail)notify('You changed this draft in Gmail. This is that version.');else if(seen.gmailError)notify(seen.gmailError,true);
    renderDraftEditor(card,seen.draft,seen.hash);
  }
  catch(error){notify(friendlyError(error),true);await loadAutomation(false);}
  finally{button.disabled=false;}
}
function renderDraftEditor(card,draft,seen) {
  if(card.querySelector('.draft-editor'))return;
  const editor=make('div',undefined,'draft-editor');editor.dataset.draft=draft.id;card.classList.add('has-editor');
  const field=(label,value,type='input')=>{const id='edit-'+(card.closest('#applications-list')?'page-':'')+draft.id+'-'+label.replaceAll(' ','');const l=make('label',label);l.htmlFor=id;const input=make(type);input.id=id;if(type==='input')input.type='text';input.value=value;editor.append(l,input);return input;};
  const to=field('Recipient',draft.to),subject=field('Subject',draft.subject),body=field('Message',draft.body,'textarea');
  const resume=make('select');resume.setAttribute('aria-label','Resume to attach');populateResumes(resume,draft.attachmentIds[0]);editor.append(make('p','Approved resume to attach'),resume);
  const payload=()=>({id:draft.id,to:to.value,subject:subject.value,body:body.value,attachmentIds:resume.value?[resume.value]:[]});
  editor.append(make('p','Sending uploads this message and selected resume to the recipient through the account shown above.','review-warning'));
  const unchanged=()=>to.value===draft.to&&subject.value===draft.subject&&body.value===draft.body&&resume.value===(draft.attachmentIds[0]||'')&&draft.attachmentIds.length<2;
  const actions=make('div',undefined,'actions');actions.append(action('Save draft',async()=>{const saved=await api('/api/drafts/update',payload());draft=saved.draft;seen=saved.hash;notify('Draft saved, here and in your Gmail.');}),action('Approve & send now',async()=>{
    const ready=async()=>{if(!unchanged()){const saved=await api('/api/drafts/update',payload());draft=saved.draft;seen=saved.hash;}return seen;};
    const result=await approveAndSend({id:draft.id,to:to.value,resume:resume.value&&resume.selectedOptions[0]?.textContent,ready});
    if(!result)return;editor.remove();await afterSending(draft.id,result);
  },''));
  const close=make('button','Close','secondary');close.type='button';close.onclick=()=>{editor.remove();renderDrafts();};actions.append(close);
  editor.append(actions);card.append(editor);bringIntoView(editor);
}
// The chosen resume as it is saved. The last choice of one is remembered while each application gets the closest.
function chosenResume() {const id=$('default-resume').value;return $('default-resume').options.length<2?{}:id?{resumeId:id,resumePick:'always'}:{resumePick:'closest'};}
// What removing a resume means for the applications that wait with it.
function removalText(file,ready) {
  const count=automationState.drafts.filter(draft=>['review','outbox'].includes(draft.status)&&draft.attachmentIds.includes(file.id)).length;if(!count)return '';
  const others=ready-(file.approved?1:0)>0;return ` It is attached to ${count===1?'1 waiting application, which':`${count} waiting applications, which`} ${others?`${count===1?'gets':'get'} your other approved resume instead`:'cannot be sent until you add another resume'}.`;
}
function renderResumes() {
  // Keep the settings list in step with the library; a removed resume must not stay selectable.
  showDefaultResume();
  const main=mainResume(),ready=automationState.attachments.filter(file=>file.approved&&file.mimeType!=='application/x-tex').length;
  $('resume-rule').textContent=main?`${main.name} goes with your applications.`:ready?'Each application gets the approved resume closest to the job.':automationState.attachments.length?'No resume is approved yet, so applications have none to attach. Approve one below.':'Upload your resume above. It fills your profile and goes with your applications.';
  const root=$('resumes-list');root.replaceChildren();
  for(const file of automationState.attachments) {
    const card=make('article',undefined,'record');card.dataset.id=file.id;card.append(make('h3',file.name),make('p',`${file.id===main?.id?'Goes with your applications':file.approved?'Approved for use':'Needs review'} · ${sizeText(file.size)}`,'meta'));
    const preview=make('details');preview.append(make('summary','See the text InboxPilot read'),make('p',file.textPreview,'resume-preview'));card.append(preview);
    const actions=make('div',undefined,'actions');
    actions.append(action('Download / review',async()=>{const result=await api('/api/resumes/file',{id:file.id});const bytes=Uint8Array.from(atob(result.data),c=>c.charCodeAt(0));downloadData(result.name,bytes,result.mimeType);}));
    if(!file.approved)actions.append(action('Approve this resume',async()=>{await api('/api/resumes/approve',{id:file.id,sha256:file.sha256,makeDefault:!automationState.settings.resumeId&&!automationState.attachments.some(item=>item.approved&&item.mimeType!=='application/x-tex')});notify('Resume approved. It can now be attached to applications.');}));
    if(file.approved&&file.id!==main?.id&&file.mimeType!=='application/x-tex')actions.append(action('Use for my applications',async()=>{await api('/api/resumes/default',{id:file.id});notify('Your applications go out with this resume now.');}));
    actions.append(action('Fill my profile from this',()=>window.fillFromLibrary(file.id,file.name)));
    actions.append(action('Remove',async()=>{if(!await askUser({title:'Remove this resume?',text:`${file.name} will be removed from InboxPilot. This cannot be undone.${removalText(file,ready)}`,yes:'Remove',danger:true}))return;await api('/api/resumes/remove',{id:file.id});notify('Resume removed.');}));card.append(actions);root.append(card);
  }
}
// Local models plus the top free models of every cloud provider the person has connected and allowed.
function fillModelSelect(select,value) {fillGroups(select,modelGroups(value),'Choose a model',value);}
function renderStyle() {
  const style=automationState.style||{examples:[]};
  $('style-status').textContent=style.elsewhere?'Your style was learned from another account and is used in every letter. Choose that account, or All accounts, to see the letters.':style.examples.length?`Learned from ${style.examples.length} of your sent applications (${style.accountEmail||'Gmail'}, ${dateText(style.learnedAt)}). New drafts follow their structure and tone, using only facts from your resume.`:'Not learned yet. InboxPilot reads your Sent mail (read-only) and keeps a few of your own application letters on this computer as style references.';
  $('style-examples').hidden=!style.examples.length;$('style-list').replaceChildren(...style.examples.map(example=>{
    const item=make('article',undefined,'record');item.append(make('h3',example.subject),make('p',dateText(example.sentAt),'meta'),make('p',example.body,'resume-preview'));
    if(example.id){const remove=make('button','Don’t use this letter','secondary');remove.type='button';remove.onclick=function(){perform(this,async()=>{const accountId=$('scan-account').value||automationState.accounts[0]?.id;if(!accountId)throw new Error('Connect a Gmail account under Accounts & schedules first.');notify('Removing it and reading your Sent mail (read-only) for a replacement…');const result=await updateSignatureFrom(await api('/api/style/exclude',{accountId,id:example.id}));notify(`Removed. Your style now comes from ${result.learned} other applications.`);});};item.append(remove);}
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
      const others=automationState.cloud.some(item=>item.id!==provider.id&&item.configured&&!item.coolingUntil);
      if(provider.coolingUntil)card.append(make('p',others?`Free quota used up; InboxPilot will use another provider until ${dateText(provider.coolingUntil)}.`:`Free quota used up until ${dateText(provider.coolingUntil)}. To keep scanning before then, choose a local model or add another provider’s free key.`,'review-warning'));
      else if(provider.lastError)card.append(make('p',`Last problem: ${provider.lastError}`,'review-warning'));
    }
    const link=make('a','Get a free API key');link.href=provider.keyUrl;link.target='_blank';link.rel='noopener noreferrer';card.append(link);
    const key=make('input');key.type='password';key.autocomplete='off';key.placeholder=provider.configured?'Paste a new key to replace it':'Paste your API key';key.setAttribute('aria-label',`${provider.label} API key`);
    const consent=make('label',undefined,'check-label'),box=make('input');box.type='checkbox';consent.append(box,` Send email, resume and profile text to ${provider.label} when this model is selected`);
    const actions=make('div',undefined,'actions');
    actions.append(action(provider.configured?'Replace key':'Save & test key',async()=>{const result=await api('/api/cloud/save',{provider:provider.id,apiKey:key.value,consent:box.checked});key.value='';notify(`${provider.label} key works: ${result.freeModels} free models found${result.best.length?`, strongest ${result.best[0]}`:''}. The top ${Math.min(10,result.freeModels)} are now in the Active model list above and under Scan schedule in Accounts & schedules.`);document.dispatchEvent(new Event('cloud-changed'));},''));
    if(provider.configured)actions.append(
      action('Use for scanning',async()=>{await api('/api/settings',{model:provider.model});await loadAutomation(false);$('schedule-model').value=provider.model;notify(`${provider.label} will be used for scanning, drafts and resume reading, starting with its strongest free model. To pick one model, use the list under Scan schedule in Accounts & schedules.`);}),
      action('Refresh models',async()=>{const result=await api('/api/cloud/refresh',{provider:provider.id});document.dispatchEvent(new Event('cloud-changed'));notify(`${result.freeModels} free models; strongest: ${result.best.slice(0,5).join(', ')||'none'}.`);}),
      action('Remove key',async()=>{if(!await askUser({title:`Remove your ${provider.label} key?`,text:'InboxPilot will stop using this service. You can add the key again at any time.',yes:'Remove key',danger:true}))return;await api('/api/cloud/remove',{provider:provider.id});document.dispatchEvent(new Event('cloud-changed'));notify(`${provider.label} key removed from this computer.`);}));
    card.append(key,consent,actions);root.append(card);
  }
}
function renderAccounts() {
  $('shared-app-hint').hidden=!automationState.oauthConfigured;
  const root=$('accounts-list');root.replaceChildren();
  if(automationState.authError)root.append(make('p',`Last connection attempt failed: ${automationState.authError}`,'review-warning'));
  for(const account of automationState.accounts) {
    const card=make('article',undefined,'record');card.dataset.id=account.id;card.append(make('h3',account.email),make('p',`Last complete scan: ${dateText(account.lastScan)}`,'meta'));
    if(account.personalClient)card.append(make('p','Signs in with its own Personal-mode Google app.','field-hint'));
    if((account.scopes||[]).includes(SCOPE.drafts))card.append(make('p','Keeps your application drafts and sends them.','field-hint'));
    else if((account.scopes||[]).includes(SCOPE.send))card.append(make('p','Can send what you approve. To keep drafts in this Gmail and to use Automatic, tick “Keep application drafts in this Gmail and send them” above, then choose Connect again.','review-warning'));
    if(account.scanCursor)card.append(make('p','More messages are queued for the next scan.'));
    if(account.lastError&&!GOOGLE_SETUP.includes(account.mcp?.code)&&!(account.mcp?.asks&&/Answer Google/.test(account.lastError)))card.append(lineWithWay(account.lastError,'review-warning','accounts'));
    card.append(...googleRulesPart(account));
    // Signing in again keeps the account's Google app and permissions, and adds any permission ticked above.
    const scopes=account.scopes||[];
    const actions=make('div',undefined,'actions');const chosen=automationState.settings.account==='all'||automationState.settings.account===account.id;
    if(!chosen)card.append(make('p',`Not chosen: InboxPilot fetches and shows only ${chosenEmail()} now.`,'field-hint'));
    actions.append(chosen?action('Scan account',()=>{showView('automation');return runScan(account.id);}):action('Use this account',()=>chooseAccount(account.id)),action('Connect again',()=>startGoogleSignIn({accountId:account.id,calendar:$('grant-calendar').checked||scopes.includes(SCOPE.calendar),send:$('grant-send').checked||scopes.includes(SCOPE.send)||scopes.includes(SCOPE.drafts)})),action('Disconnect account',async()=>{if(!await askUser({title:`Disconnect ${account.email}?`,text:'InboxPilot stops reading this account and removes everything it made from its mail from this PC: summaries, applications, answers, and the writing style learned from it. Nothing in your Gmail changes.',yes:'Disconnect',danger:true}))return;const result=await api('/api/accounts/remove',{id:account.id});notify(result.revoked?'Account disconnected. Google has cancelled InboxPilot’s access, and everything made from its mail was removed here.':result.queued?'Account disconnected, and everything made from its mail was removed here. Google could not be reached, so InboxPilot keeps trying to cancel its access and notes the result in Activity.':'Account disconnected here, but InboxPilot could not reach Google to cancel its access. Remove InboxPilot at myaccount.google.com/permissions.',!result.revoked&&!result.queued);}));card.append(actions);root.append(card);
  }
}
function renderSuggestions() {
  const root=$('suggestions-list');root.replaceChildren();
  for(const suggestion of automationState.suggestions.slice().reverse()) {
    const job=automationState.alerts.find(alert=>alert.id===suggestion.alertId);
    const state={pending:'Waiting for your review',approved:'Approved — LaTeX exported for Overleaf',rejected:'Declined — your existing resume stays in use'}[suggestion.status]||suggestion.status;
    const card=make('article',undefined,'record');card.dataset.id=suggestion.id;card.append(make('h3',suggestion.status==='pending'?'Resume changes to review':'Resume changes'),make('p',`${state}${job?` · for “${job.subject}”`:''}`,'meta'));
    for(const text of suggestion.explanation)card.append(make('p',text));
    card.append(make('p','Proposed skill order: '+suggestion.skills.join(', ')),make('p','The export highlights verified skills and preserves the original resume content. Review the compiled layout before approving a new PDF.','field-hint'));
    const actions=make('div',undefined,'actions');
    if(suggestion.status==='pending')actions.append(action('Approve & export LaTeX',async()=>{const result=await api('/api/resumes/suggestion',{id:suggestion.id,action:'approve'});downloadData(result.name,result.latex,'application/x-tex');notify(result.message);}),action('Keep existing resume',async()=>{const result=await api('/api/resumes/suggestion',{id:suggestion.id,action:'reject'});notify(result.message);}));
    if(suggestion.latex)actions.append(action('Download approved LaTeX',async()=>downloadData('resume-suggested.tex',suggestion.latex,'application/x-tex')));
    card.append(actions);root.append(card);
  }
}
async function perform(button,fn,refresh=true) {button.disabled=true;try{const then=await fn();if(refresh)await loadAutomation(false);if(typeof then==='function')then();}catch(error){notify(friendlyError(error),true);}finally{button.disabled=false;}}
for(const view of ['automation','applications','ask','profile','accounts'])$(view+'-tab').addEventListener('click',()=>showView(view));
$('begin-profile').onclick=()=>showView('profile');
$('automation-refresh').onclick=()=>loadAutomation(false);$('applications-refresh').onclick=function(){perform(this,()=>api('/api/drafts/sync',{}));};$('refresh-accounts').onclick=()=>loadAutomation(true);$('alert-filter').onchange=renderAlerts;
// The account chosen here decides what is fetched and what every page shows.
async function chooseAccount(accountId) {
  await api('/api/accounts/choose',{account:accountId});await loadAutomation(false);document.dispatchEvent(new Event('account-chosen'));
  notify(accountId==='all'?'InboxPilot now fetches and shows mail from all your accounts.':`InboxPilot now fetches and shows only ${chosenEmail()}.`);
}
$('scan-account').onchange=function(){const value=this.value;if(!value)return;perform(this,async()=>{try{await chooseAccount(value);}catch(error){await loadAutomation(false);throw error;}},false);};
async function runScan(accountId) {
  if(!accountId)throw new Error('Choose a Gmail account to scan.');
  const important=$('scan-mode').value!=='all';
  $('automation-status').textContent=important?'Sorting your new mail…':'Scanning your mail…';$('scan-now').disabled=true;notify(important?'Sorting your new mail. Only the important emails are read and shown here.':'Reading every new email in full. This takes longer.');
  // Show progress and new alerts while the scan runs; a cloud model can take about half a minute per email.
  watchScan();
  const result=await api('/api/scan',{accountId});
  if(result.failed?.length)notify(`${result.failed.map(item=>automationState.accounts.find(account=>account.id===item.accountId)?.email||'One account').join(', ')} could not be scanned: ${result.failed[0].message}`,true);
  // You may be on another page by the time it ends.
  const brief=onView('automation')?undefined:{label:'Show it',go:()=>goTo('automation')};
  const drafts=result.drafted?`, ${result.drafted} application ${result.drafted===1?'draft':'drafts'} to review`:'';
  if(result.mode==='important'&&result.checked)return notify(`Sorted ${result.checked} new ${result.checked===1?'email':'emails'}: ${result.handled?`${result.handled} important ${result.handled===1?'one is':'ones are'} on your brief`:'nothing important'}${drafts}${result.more?'. More are queued for the next scan':''}.`,false,brief);
  notify(result.handled?`Scanned ${result.handled} new ${result.handled===1?'email':'emails'}${result.more?'; more are queued for the next scan':''}.`:result.more?'Older emails are still being read; more are queued for the next scan.':'No new emails since your last scan.',false,result.handled?brief:undefined);
}
const SCAN_NOW={label:'Scan now',go:()=>{goTo('automation','scan-now');$('scan-now').click();}};
const listOf=id=>$(id).value.split(/[,\n]/).map(value=>value.trim()).filter(Boolean);
// Automatic is a decision of its own, so InboxPilot asks before it is switched on.
const askAutomatic=minutes=>askUser({title:'Let InboxPilot send applications by itself?',text:`Applications that pass all eleven checks go out from your personal Gmail${minutes?` after ${minutes} ${minutes===1?'minute':'minutes'}. You can cancel each one until then`:' straight away'}. Anything else waits for you, and you can switch back to Manual at any time.`,yes:'Switch to Automatic',no:'Keep Manual'});
$('applications-mode').onchange=function(){
  const mode=this.value;
  perform(this,async()=>{
    try {
      if(mode==='automatic'&&!await askAutomatic(automationState.settings.undoMinutes)){this.value='manual';return;}
      await api('/api/settings',{applications:mode});$('rules-applications').value=mode;
      const left=mode==='manual'&&Object.values(automationState.settings.sources||{}).includes('automatic');
      notify(mode==='automatic'?'Applications are now automatic. The ones that pass every check go out by themselves.':left?'Applications are now manual, except for the source you set to Automatic under Accounts & schedules.':'Applications are now manual. Each one waits for you.');
    }
    catch(error){this.value=mode==='automatic'?'manual':'automatic';throw error;}
  });
};
async function resumeSending() {
  const waiting=automationState.drafts.filter(draft=>draft.status==='outbox').length;
  if(!await askUser({title:'Resume sending?',text:waiting?`${waiting} ${waiting===1?'application waits':'applications wait'} to go out. You can still cancel ${waiting===1?'it':'each one'} before it is sent.`:'Applications can go out again, as you have set it up.',yes:'Resume sending',no:'Not yet'}))return;
  await api('/api/sending/resume',{});notify('Sending is on again.');
}
$('sending-pause').onclick=function(){perform(this,async()=>{if(automationState?.sending?.paused)return resumeSending();await api('/api/sending/pause',{});notify('All sending is paused. Nothing goes out until you resume.');});};
$('sending-resume').onclick=function(){perform(this,resumeSending);};
$('emergency-stop').onclick=function(){perform(this,async()=>{
  if(!await askUser({title:'Stop everything now?',text:'InboxPilot stops all sending, signs out of every Gmail account at Google and, if you set a passphrase, locks your data. You will need to connect your accounts again.',yes:'Stop everything',danger:true}))return;
  const result=await api('/api/sending/stop',{});
  notify(result.byHand.length?`Sending has stopped. Google could not be reached for ${result.byHand.join(' and ')}. Open your Google Account’s security page and remove InboxPilot there.`:result.waiting.length?'Sending has stopped. Google could not be reached, so InboxPilot keeps trying to cancel its access.':`Sending has stopped${result.signedOut.length?' and InboxPilot is signed out of your Gmail':''}.`,!!result.byHand.length);
  await loadAutomation(true);if(result.locking)setTimeout(checkLock,1500);
},false);};
$('scan-now').onclick=function(){perform(this,()=>runScan($('scan-account').value));};
$('scan-mode').onchange=function(){const mode=this.value;perform(this,async()=>{try{await api('/api/settings',{scanMode:mode});}catch(error){this.value=mode==='all'?'important':'all';throw error;}automationState.settings.scanMode=mode;notify(mode==='all'?'Scans now read every email in full.':'Scans now show only important emails.');});};
$('upload-resume').onclick=function(){perform(this,async()=>{const file=$('resume-upload').files[0];if(!file)throw new Error('Choose a resume file first.');if(file.size>8*1024**2)throw new Error('Choose a file smaller than 8 MB.');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=65536)binary+=String.fromCharCode(...bytes.subarray(i,i+65536));const {id}=await api('/api/resumes/upload',{name:file.name,data:btoa(binary),tags:$('resume-tags').value});$('resume-upload').value='';notify('Resume added. Approve it before it is attached to applications.');return ()=>bringIntoView(cardIn('resumes-list',id));});};
$('save-profile').onclick=function(){perform(this,async()=>{const profile=Object.fromEntries(['name','email','identity','skills','projects','interests','persona'].map(key=>[key,$('profile-'+key).value]));await api('/api/profile',{...profile,confirmed:$('profile-confirmed').checked});notify('Your details are saved.');});};
$('save-oauth').onclick=function(){perform(this,async()=>{const {waiting}=await api('/api/oauth/config',{clientId:$('oauth-client').value.trim(),clientSecret:$('oauth-secret').value.trim()});$('oauth-secret').value='';notify(waiting?`Google app details saved. Now choose Connect again on ${waiting===1?'your account':'each account'}. Nothing is removed.`:'Google app details saved. Connect an account next.');return ()=>bringIntoView(waiting?'accounts-list':'connect-google');});};
// Google sign-in happens in the browser (Google does not allow it inside apps). Until it finishes, check for the new
// account every few seconds, then show it here and, in the desktop app, bring the InboxPilot window back to the front.
let googleWatch=null,googleCheck=null;
function stopGoogleWatch() {clearInterval(googleWatch);googleWatch=null;if(googleCheck)document.removeEventListener('app-activated',googleCheck);googleCheck=null;}
function watchGoogleConnection(done=null) {
  stopGoogleWatch();
  const known=new Set((automationState?.accounts||[]).map(account=>account.id+'|'+account.connectedAt)),started=Date.now();
  const check=async()=>{
    if(Date.now()-started>10*60000){stopGoogleWatch();return;}
    let state;try{state=await api('/api/automation/state');}catch{return;}
    if(googleCheck!==check)return;
    const added=state.accounts.find(account=>!known.has(account.id+'|'+account.connectedAt));
    if(!added&&!state.authError)return;
    stopGoogleWatch();automationState=state;renderAutomation();
    if(added){
      const there=()=>goTo('accounts',()=>cardIn('accounts-list',added.id));
      if(added.personalClient){$('personal-secret').value='';$('personal-details').open=false;}done?.('');
      notify(`Gmail connected: ${added.email}.`,false,onView('accounts')?null:{label:'Show it',go:there});if(onView('accounts'))there();
    }else if(!done?.(state.authError))notify(state.authError,true);
    bringAppToFront();
  };
  googleCheck=check;googleWatch=setInterval(check,2500);document.addEventListener('app-activated',check);
}
const SCOPE={calendar:'https://www.googleapis.com/auth/calendar.events',send:'https://www.googleapis.com/auth/gmail.send',drafts:'https://www.googleapis.com/auth/gmail.compose'};
async function startGoogleSignIn(options) {
  if(!options.accountId&&!await askBeforeConnecting())return;
  const result=await api('/api/oauth/connect',{calendar:$('grant-calendar').checked,send:$('grant-send').checked,...options,desktop:!!desktopHost});
  window.open(result.url,'_blank','noopener,noreferrer');watchGoogleConnection();
  notify(desktopHost?'Finish signing in to Google in your browser. InboxPilot comes back here when you are done.':'Finish signing in to Google in the new tab. This page updates when you are done.');
}
// One click when your own Google app is saved; otherwise the window that makes one in a few clicks (google-ui.js).
$('connect-google').onclick=function(){perform(this,async()=>{if(automationState?.oauthConfigured)return startGoogleSignIn({});if(await askBeforeConnecting())openConnectWindow({});});};
$('connect-personal').onclick=function(){perform(this,()=>startGoogleSignIn({personal:{clientId:$('personal-client').value.trim(),clientSecret:$('personal-secret').value.trim()}}));};
// Opened again from the Start menu or the browser: show what changed while the window was in the background.
document.addEventListener('app-activated',()=>{if(!googleWatch&&automationState)loadAutomation(false);});
function showSyncFields(){$('schedule-interval-row').hidden=$('schedule-sync').value!=='interval';$('schedule-times-row').hidden=$('schedule-sync').value!=='times';}
$('schedule-sync').onchange=showSyncFields;
$('save-schedule').onclick=function(){perform(this,async()=>{const chosen=[$('rules-applications').value,$('rules-recruiter').value,$('rules-placement').value];if(chosen.includes('automatic')&&!automationState.sending?.automatic&&!await askAutomatic(Number($('rules-undo').value)))return;if(!await askFewerDays(Number($('schedule-keep').value)))return;await api('/api/settings',{enabled:$('schedule-enabled').checked,sync:$('schedule-sync').value,intervalMinutes:Number($('schedule-interval').value),jobPortals:$('schedule-portals').value.split(',').map(v=>v.trim()).filter(Boolean),times:$('schedule-times').value.split(',').map(v=>v.trim()).filter(Boolean),timezone:$('schedule-zone').value.trim(),query:$('schedule-query').value,lookbackDays:Number($('schedule-lookback').value),keepDays:Number($('schedule-keep').value),model:$('schedule-model').value,calendar:$('schedule-calendar').checked,notifications:$('schedule-notifications').checked,reminderMinutes:Number($('reminder-minutes').value),autoDraft:$('auto-draft').checked,...chosenResume(),applications:$('rules-applications').value,sources:{recruiter:$('rules-recruiter').value,placement:$('rules-placement').value},undoMinutes:Number($('rules-undo').value),dailyCap:Number($('rules-cap').value),quietHours:{on:$('rules-quiet').checked,from:$('rules-quiet-from').value,to:$('rules-quiet-to').value},onlyTo:listOf('rules-only'),blocked:listOf('rules-blocked'),automaticCloud:$('rules-cloud').checked,template:$('application-template').value,signature:$('application-signature').value});notify('Schedule and permissions saved.');});};
$('learn-style').onclick=function(){perform(this,async()=>{const accountId=$('scan-account').value||automationState.accounts[0]?.id;if(!accountId)throw new Error('Connect a Gmail account under Accounts & schedules first.');notify('Reading your Sent mail (read-only)…');const result=updateSignatureFrom(await api('/api/style/learn',{accountId}));notify(`Learned your style from ${result.learned} sent applications. Nothing was sent or changed in Gmail.`);});};
$('clear-style').onclick=function(){perform(this,async()=>{await api('/api/style/clear',{});notify('Learned style removed from this computer.');});};
$('enable-startup').onclick=function(){perform(this,async()=>{await api('/api/startup',{enabled:true});notify('InboxPilot will start after you sign in to Windows.');});};
$('disable-startup').onclick=function(){perform(this,async()=>{await api('/api/startup',{enabled:false});notify('InboxPilot no longer starts with Windows.');});};
$('open-overleaf').onclick=function(){perform(this,async()=>{const result=await api('/api/overleaf/project',{url:$('overleaf-url').value.trim(),authorized:$('overleaf-authorized').checked});window.open(result.url,'_blank','noopener,noreferrer');notify('Your Overleaf project is open. Add your approved changes there.');});};
// Opened from a notice about one application: show its card.
document.addEventListener('open-application',async event=>{
  applicationsGroup='all';showView('applications');await loadAutomation(false);
  if(automationState.drafts.find(draft=>draft.id===event.detail)?.status==='sent'){
    if(editing($('applications-list'))){notify('That application was sent. Close the letter you are editing, then choose Sent.');return;}
    applicationsGroup='sent';renderApplications();
  }
  const card=[...$('applications-list').children].find(item=>item.dataset.id===event.detail);if(!card){const text=elsewhereText().trim();if(text)notify(text);return;}
  bringIntoView(card);
});
// Opened from a Windows notification about something else: the update, an email, or what you asked for in Ask.
document.addEventListener('open-place',async event=>{
  const [,place,id='']=/^([a-z]+)-?(.*)$/.exec(event.detail)||[];
  if(place==='update'){await loadUpdate();showUpdate();}
  else if(place==='ask')window.askShow?.(id);
  else if(place==='applications'){showView('applications');await loadAutomation(false);}
  else if(place==='email'){$('alert-filter').value='all';showView('automation');await loadAutomation(false);showEmail(id);}
  else showView('automation');
});
// The card of one email, also when its group is closed or longer than what is shown.
function showEmail(id) {
  const alert=automationState?.alerts.find(item=>item.id===id);if(!alert){const text=elsewhereText().trim();if(text)notify(text);return;}
  const {level}=alert.priority;groupOpen[level]=true;if(!cardIn('alerts-list',id)){groupAll.add(level);renderAlerts();}
  bringIntoView(cardIn('alerts-list',id));
}
document.addEventListener('session-ready',()=>loadAutomation(true));
document.addEventListener('models-ready',()=>{
  const select=$('schedule-model');fillModelSelect(select,select.value||automationState?.settings.model||selected);
});
