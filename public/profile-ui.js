// The profile hub: imports with a merge review, the completeness meter, the knowledge base and the structured fields.
// Uses the page's shared helpers (api, notify, make, action, perform, loadAutomation) from app.js and automation-ui.js.
(() => {
  const el = id => document.getElementById(id);
  let review = null;
  const hubState = () => automationState?.profileHub || null;
  const listText = value => value.split(',').map(item => item.trim()).filter(Boolean);

  // ---------- Completeness, sources, entries and the knowledge base ----------
  function renderMeter(hub) {
    const meter = hub.completeness;
    el('hub-percent').textContent = `${meter.percent}%`;
    el('hub-bar').style.width = `${meter.percent}%`;
    const missing = meter.items.filter(item => !item.done), root = el('hub-missing');
    root.replaceChildren(...(missing.length ? missing.map(item => { const line = make('li'); line.append(make('strong', item.label), make('span', ` — ${item.why}`)); return line; }) : [make('li', 'Your profile has everything matching and letters use.')]));
  }
  function renderSources(hub) {
    const root = el('hub-sources'); root.replaceChildren();
    if (!hub.sources.length) { root.append(make('p', 'Nothing yet. Upload your resume to start.', 'empty-note')); return; }
    for (const source of hub.sources) {
      const card = make('article', undefined, 'record');
      card.append(make('h3', `${source.label}: ${source.name}`), make('p', `Read ${dateText(source.importedAt)} · ${source.facts} ${source.facts === 1 ? 'detail' : 'details'} used`, 'meta'));
      const actions = make('div', undefined, 'actions');
      actions.append(action('Remove', async () => { if (!await askUser({ title: 'Remove this file?', text: `InboxPilot will stop using the text of ${source.name}. The details already in your profile stay.`, yes: 'Remove', danger: true })) return; await api('/api/profile/sources/remove', { id: source.id }); notify('File removed.'); }));
      card.append(actions); root.append(card);
    }
  }
  function renderItems(hub) {
    const root = el('hub-items'); root.replaceChildren();
    const groups = [['projects', 'Projects', item => [`${item.name}${item.role ? ` (${item.role})` : ''}`, [item.points?.length ? '' : item.summary, item.stack.length ? `Stack: ${item.stack.join(', ')}` : '', item.link].filter(Boolean).join(' · '), item.points]],
      ['experience', 'Experience', item => [[item.role, item.organization].filter(Boolean).join(' – ') + (item.dates ? ` (${item.dates})` : ''), [item.points?.length ? '' : item.summary, item.tools.length ? `Tools: ${item.tools.join(', ')}` : ''].filter(Boolean).join(' · '), item.points]],
      ['achievements', 'Achievements', item => [item.title, item.detail]]];
    let any = false;
    for (const [kind, title, describe] of groups) {
      const items = hub.hub[kind]; if (!items.length) continue; any = true;
      const box = make('details', undefined, 'hub-group'); box.open = kind === 'projects';
      box.append(make('summary', `${title} (${items.length})`));
      for (const item of items) {
        const [head, body, points] = describe(item), row = make('div', undefined, 'hub-item');
        const text = make('div'); text.append(make('strong', head)); if (points?.length) { const list = make('ul', undefined, 'hub-points'); list.append(...points.map(point => make('li', point))); text.append(list); } if (body) text.append(make('p', body, 'meta'));
        row.append(text, action('Remove', async () => { await api('/api/profile/hub/remove', { kind, id: item.id }); notify(`${head} was removed from your profile.`); }, 'text-button'));
        box.append(row);
      }
      root.append(box);
    }
    if (!any) root.append(make('p', 'No projects, experience or achievements yet. Upload your resume to add them.', 'empty-note'));
  }
  let checks = 0;
  function renderKnowledge(hub) {
    const k = hub.knowledge, sources = hub.sources.length;
    if (k.checking && checks < 8) { checks++; setTimeout(() => loadAutomation(false), 2500); }
    el('hub-knowledge-status').textContent = k.checking && k.passages ? 'Checking how jobs are matched…' : !k.passages ? 'Nothing yet. Upload your resume to start.'
      : k.mode === 'meaning' ? `InboxPilot compares each job with your own work from ${sources} ${sources === 1 ? 'file' : 'files'}, by what it means and not only by shared words.`
      : k.model ? 'Choose Update matching to compare jobs with your work by meaning, not only by shared words.'
      : k.offline ? 'Matching works by shared words while Ollama is not running. It improves by itself once Ollama runs.'
      : 'Matching works by shared words. Get better matching downloads a small free model (about 270 MB), so jobs are compared with your work by meaning.';
    el('hub-embed-model').hidden = !!k.model || k.offline || k.checking;
    el('hub-rebuild').hidden = !k.passages || !k.model || k.embedded === k.passages;
  }
  window.renderProfileHub = () => {
    const hub = hubState(); if (!hub) return;
    renderMeter(hub); renderSources(hub); renderItems(hub); renderKnowledge(hub);
    if (el('resume-working').hidden) showConfirm();
  };

  // ---------- The structured fields ----------
  window.fillProfileHub = () => {
    const hub = hubState()?.hub; if (!hub) return;
    const a = hub.academics, p = hub.preferences;
    for (const [id, value] of [['hub-degree', a.degree], ['hub-branch', a.branch], ['hub-university', a.university], ['hub-graduation', a.graduationYear], ['hub-cgpa', a.cgpa], ['hub-scale', a.cgpaScale || '10'], ['hub-class10', a.class10], ['hub-class12', a.class12], ['hub-backlogs', a.backlogs], ['hub-phone', hub.phone], ['hub-link-github', hub.links.github], ['hub-link-linkedin', hub.links.linkedin], ['hub-link-portfolio', hub.links.portfolio], ['hub-link-leetcode', hub.links.leetcode], ['hub-roles', p.targetRoles.join(', ')], ['hub-domains', p.domains.join(', ')], ['hub-skip', p.skipCompanies.join(', ')], ['hub-never', hub.neverClaim.join(', ')], ['hub-minfit', String(p.minFit)], ['hub-askfit', String(p.askMinFit || 75)]]) el(id).value = value || '';
    el('hub-askfit-on').checked = p.askMinFit > 0; el('hub-askfit-row').hidden = !p.askMinFit;
    // Your resume's GitHub and portfolio links are ready to read, if you want more from them.
    const user = hub.links.github.match(/^https:\/\/(?:www\.)?github\.com\/([\w-]+)\/?$/i)?.[1] || '';
    if (user) el('hub-github').value = user;
    if (hub.links.portfolio) el('hub-portfolio').value = hub.links.portfolio;
    el('hub-type-internship').checked = p.jobTypes.includes('Internship'); el('hub-type-fulltime').checked = p.jobTypes.includes('Full-time');
  };
  const saveHub = () => {
    if (!formsFilled) throw new Error('Your details are still loading. Try again in a moment.');
    return api('/api/profile/hub', {
      phone: el('hub-phone').value,
      links: { github: el('hub-link-github').value, linkedin: el('hub-link-linkedin').value, portfolio: el('hub-link-portfolio').value, leetcode: el('hub-link-leetcode').value },
      academics: { degree: el('hub-degree').value, branch: el('hub-branch').value, university: el('hub-university').value, graduationYear: el('hub-graduation').value.trim(), cgpaScale: el('hub-scale').value.trim() || '10', cgpa: el('hub-cgpa').value.trim(), class10: el('hub-class10').value.trim(), class12: el('hub-class12').value.trim(), backlogs: el('hub-backlogs').value.trim() },
      preferences: { targetRoles: listText(el('hub-roles').value), jobTypes: [el('hub-type-internship').checked ? 'Internship' : '', el('hub-type-fulltime').checked ? 'Full-time' : ''].filter(Boolean), domains: listText(el('hub-domains').value), skipCompanies: listText(el('hub-skip').value), minFit: Number(el('hub-minfit').value), askMinFit: el('hub-askfit-on').checked ? Number(el('hub-askfit').value) : 0 },
      neverClaim: listText(el('hub-never').value),
    });
  };
  el('hub-askfit-on').onchange = () => { el('hub-askfit-row').hidden = !el('hub-askfit-on').checked; };
  // How the fit score works, with your own numbers in it.
  el('fit-rules').addEventListener('toggle', async () => {
    if (!el('fit-rules').open) return;
    try {
      const { rules } = await api('/api/profile/fit-rules', {});
      el('fit-rules-list').replaceChildren(...rules.map(rule => { const card = document.createElement('article'), title = document.createElement('h3'), list = document.createElement('ul'); title.textContent = rule.title; list.append(...rule.lines.map(line => { const item = document.createElement('li'); item.textContent = line; return item; })); card.append(title, list); return card; }));
    } catch (error) { notify(friendlyError(error), true); }
  });
  el('hub-save').onclick = function () { perform(this, async () => { await saveHub(); notify('Education, links and preferences saved.'); }); };

  // ---------- Imports and the merge review ----------
  function describe(change) {
    const value = change.proposed;
    if (change.kind === 'set') return [`${change.label}: ${value}`, change.current ? `Now: ${change.current}` : ''];
    if (change.field === 'projects') return [`${value.name}${value.role ? ` (${value.role})` : ''}${change.current ? ' — updates your entry' : ''}`, [value.summary, value.stack?.length ? `Stack: ${value.stack.join(', ')}` : '', value.link].filter(Boolean).join(' · ')];
    if (change.field === 'experience') return [`${[value.role, value.organization].filter(Boolean).join(' – ')}${value.dates ? ` (${value.dates})` : ''}${change.current ? ' — updates your entry' : ''}`, [value.points?.length ? value.points.join(' · ') : value.summary, value.tools?.length ? `Tools: ${value.tools.join(', ')}` : ''].filter(Boolean).join(' · ')];
    if (change.field === 'achievements') return [value.title, value.detail];
    return [String(value), change.detail || ''];
  }
  function checkboxRow(text, detail, data, checked, disabled = false) {
    const row = make('label', undefined, 'check-label hub-check'), box = make('input');
    box.type = 'checkbox'; box.checked = checked; box.disabled = disabled; Object.assign(box.dataset, data);
    const words = make('span'); words.append(make('span', text)); if (detail) words.append(make('small', detail, 'meta'));
    row.append(box, words); return row;
  }
  function renderReview() {
    const root = el('hub-review'); root.replaceChildren();
    el('hub-review-panel').hidden = !review; if (!review) return;
    root.append(make('p', `${review.source.name}`, 'meta'));
    for (const line of review.notes) root.append(make('p', line, 'field-hint'));
    const groups = new Map();
    for (const change of review.changes) { const name = change.kind === 'set' ? 'Details' : change.label; if (!groups.has(name)) groups.set(name, []); groups.get(name).push(change); }
    for (const [name, changes] of groups) {
      // Short items (skills, roles) sit in columns; the details group is always open, since it holds your name and marks.
      const short = changes.every(change => change.kind !== 'set' && typeof change.proposed === 'string' && change.proposed.length <= 40);
      const box = make('details', undefined, `hub-group${short ? ' hub-compact' : ''}`); box.open = name === 'Details' || changes.length <= 12 || short;
      const summary = make('summary', `${name} (${changes.length})`); box.append(summary);
      const toggles = make('div', undefined, 'button-row');
      const all = state => () => { for (const input of box.querySelectorAll('input[data-change]')) input.checked = state; };
      const select = make('button', 'Select all', 'text-button'), none = make('button', 'Select none', 'text-button'); select.onclick = all(true); none.onclick = all(false);
      toggles.append(select, none); box.append(toggles);
      for (const change of changes) { const [text, detail] = describe(change); box.append(checkboxRow(text, detail, { change: change.id }, change.checked)); }
      root.append(box);
    }
    if (!review.changes.length) root.append(make('p', 'Nothing new to add.', 'empty-note'));
    if (review.sections.length) {
      const box = make('details', undefined, 'hub-group'), used = review.sections.filter(section => section.use).length;
      box.append(make('summary', `Text InboxPilot can learn from (${used} of ${review.sections.length} parts)`));
      box.append(make('p', 'InboxPilot can use the ticked parts to match jobs and write letters. Personal details are never used.', 'field-hint'));
      for (const section of review.sections) box.append(checkboxRow(section.path, `${section.locked ? 'Never used · ' : ''}${section.label}${section.project ? ` · ${section.project}` : ''}`, { section: section.id }, section.use, section.locked));
      root.append(box);
    }
    const confirmRow = make('label', undefined, 'check-label'), confirmBox = make('input'); confirmBox.type = 'checkbox'; confirmBox.id = 'hub-review-confirm';
    confirmRow.append(confirmBox, ' I checked these details');
    const buttons = make('div', undefined, 'button-row'), apply = make('button', 'Use selected'), discard = make('button', 'Skip', 'secondary');
    apply.onclick = function () { perform(this, async () => {
      const accept = [...root.querySelectorAll('input[data-change]')].filter(input => input.checked).map(input => input.dataset.change);
      const sections = [...root.querySelectorAll('input[data-section]')].filter(input => input.checked && !input.disabled).map(input => input.dataset.section);
      const result = await api('/api/profile/merge', { id: review.id, accept, sections, confirmed: confirmBox.checked });
      review = null; renderReview(); await loadAutomation(true);
      notify([`${result.applied} ${result.applied === 1 ? 'detail' : 'details'} added to your profile.`, ...result.notes].join(' '));
    }); };
    discard.onclick = async () => { await api('/api/profile/discard', { id: review.id }).catch(() => {}); review = null; renderReview(); };
    buttons.append(apply, discard); root.append(confirmRow, buttons);
  }
  const showReview = result => { review = result; renderReview(); el('hub-review-panel').scrollIntoView({ behavior: 'smooth', block: 'start' }); notify(result.changes.length ? `Found ${result.changes.length} ${result.changes.length === 1 ? 'detail' : 'details'}. Choose the ones to use.` : 'Nothing new was found.'); };

  // ---------- Your resume fills your profile ----------
  const STEPS = { reading: 'Reading your resume…', roles: 'Working out which roles suit you…', saving: 'Filling in your profile…' };
  async function toBase64(file) {
    const bytes = new Uint8Array(await file.arrayBuffer()); let binary = '';
    for (let i = 0; i < bytes.length; i += 65536) binary += String.fromCharCode(...bytes.subarray(i, i + 65536));
    return btoa(binary);
  }
  function showFilled(result) {
    const root = el('resume-result'), names = { Details: 'Contact and education', 'Student or employee IDs': ['ID', 'IDs'], Skills: ['skill', 'skills'], Projects: ['project', 'projects'], Experience: ['job or internship', 'jobs and internships'], Achievements: ['achievement', 'achievements'] };
    root.replaceChildren(make('h3', result.filled ? 'Your profile is filled in' : 'Your profile already has everything in this resume'));
    if (result.found.length) {
      const list = make('ul', undefined, 'resume-found');
      for (const item of result.found) if (names[item.label]) list.append(make('li', item.label === 'Details' ? names.Details : `${item.count} ${names[item.label][item.count === 1 ? 0 : 1]}`));
      root.append(list);
    }
    if (result.roles.length) {
      root.append(make('p', 'Roles that suit you, based on your resume:'));
      const list = make('ul', undefined, 'resume-roles');
      for (const role of result.roles) { const line = make('li'); line.append(make('strong', role.title)); if (role.because.length) line.append(make('span', ` — ${role.because.join(', ')}`)); else if (role.stated) line.append(make('span', ' — named in your resume')); list.append(line); }
      root.append(list);
    }
    if (result.jobTypes.length) root.append(make('p', `Looking for: ${result.jobTypes.map(type => type === 'Internship' ? 'internships' : 'full-time jobs').join(' and ')}. Change this under Education, links and preferences.`));
    if (result.missing.length) root.append(make('p', `Not in your resume, so left empty: ${result.missing.join(', ')}. Add them below if you can; many drives ask for them.`));
    if (result.resume?.used) root.append(make('p', `${result.resume.name} goes with your applications from now on. You can choose another one under Resumes to attach.`));
    else if (result.resume?.why === 'kind') root.append(make('p', 'This file only fills your profile. It is not sent with your applications; upload your resume as a PDF for that.', 'field-hint'));
    else if (result.resume?.why) root.append(make('p', `This resume is not attached to your applications yet. ${result.resume.why}`, 'field-hint'));
    for (const line of result.notes) root.append(make('p', line, 'field-hint'));
    root.hidden = false;
  }
  function showConfirm() { el('resume-confirm').hidden = !hubState()?.reviewPending && !(automationState && !automationState.profile.confirmed && automationState.profile.name); }
  async function fillFrom(body, name) {
    if (!el('resume-working').hidden) return;
    el('resume-result').hidden = true; el('resume-confirm').hidden = true; el('hub-review-panel').hidden = true;
    el('resume-file-name').textContent = name; el('resume-step').textContent = STEPS.reading;
    el('resume-working').hidden = false; el('hub-file').disabled = true;
    const watch = setInterval(async () => { try { const { step } = await api('/api/profile/resume/progress', {}); if (STEPS[step]) el('resume-step').textContent = STEPS[step]; } catch { /* The result still arrives. */ } }, 1500);
    try {
      const result = await api('/api/profile/resume', body);
      await loadAutomation(true);
      showFilled(result); showConfirm();
      if (result.review) { review = result.review; renderReview(); }
      notify(result.filled ? 'Your profile is filled in. Check it, then choose Everything is correct.' : 'Nothing new was found in this resume.');
    } catch (error) { notify(friendlyError(error), true); el('resume-file-name').textContent = 'PDF or Word, up to 8 MB. You can also drop it here.'; }
    finally { clearInterval(watch); el('resume-working').hidden = true; el('hub-file').disabled = false; el('hub-file').value = ''; }
  }
  async function useFile(file) {
    if (!file) return;
    if (!/\.(?:pdf|docx|txt|tex|md)$/i.test(file.name)) return notify('Choose your resume as a PDF or Word file.', true);
    if (file.size > 8 * 1024 ** 2) return notify('Choose a file smaller than 8 MB.', true);
    await fillFrom({ name: file.name, data: await toBase64(file) }, file.name);
  }
  el('hub-file').onchange = () => useFile(el('hub-file').files[0]);
  const drop = el('resume-drop');
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, event => { event.preventDefault(); drop.classList.add('over'); });
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('over'));
  drop.addEventListener('drop', event => { event.preventDefault(); useFile(event.dataTransfer?.files?.[0]); });
  window.fillFromLibrary = (id, name) => { el('resume-fill-title').scrollIntoView({ behavior: 'smooth', block: 'center' }); return fillFrom({ id }, name); };
  // One choice confirms everything shown in the two forms, with any corrections made there.
  el('resume-correct').onclick = function () { perform(this, async () => {
    await saveHub();
    await api('/api/profile', { ...Object.fromEntries(['name', 'email', 'identity', 'skills', 'projects', 'interests', 'persona'].map(key => [key, el('profile-' + key).value])), confirmed: true });
    await loadAutomation(true); el('resume-confirm').hidden = true;
    notify(mainResume() ? `Your profile is confirmed. ${mainResume().name} goes with your applications.` : 'Your profile is confirmed.');
  }, false); };

  // Pressing the button is what lets InboxPilot open GitHub or your page, once.
  // GitHub allows a set number of requests an hour for one internet connection. When they are used up your click still counts:
  // InboxPilot waits, and reads your projects by itself as soon as it may.
  let githubWait = 0;
  async function readGitHub(username, clicked = true) {
    clearTimeout(githubWait);
    let found;
    try { found = await api('/api/profile/import/github', { username, consent: true }); }
    catch (error) {
      if (!error.again) throw error;
      // A list you are choosing from stays until you are done with it.
      const later = () => { if (review) githubWait = setTimeout(later, 60000); else readGitHub(username, false).catch(problem => { if (problem.status === 423) githubWait = setTimeout(later, 60000); else notify(friendlyError(problem), true); }); };
      githubWait = setTimeout(later, Math.max(0, error.again - Date.now()) + 5000);
      const time = new Date(error.again).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (clicked) notify(`GitHub allows no more requests from your internet connection until ${time}. InboxPilot reads your projects by itself then, if you leave it open.`, false, null);
      return;
    }
    if (clicked || !el('profile-view').hidden) { showReview(found); return; }
    review = found; renderReview();
    notify('Your projects from GitHub are here. Choose the ones to use.', false, { label: 'Open Profile & resumes', go: () => { showView('profile'); el('hub-review-panel').scrollIntoView({ block: 'start' }); } });
  }
  el('hub-github-read').onclick = function () { perform(this, () => readGitHub(el('hub-github').value.trim())); };
  el('hub-portfolio-read').onclick = function () { perform(this, async () => { showReview(await api('/api/profile/import/portfolio', { url: el('hub-portfolio').value.trim(), consent: true })); }); };

  // ---------- The knowledge base ----------
  el('hub-rebuild').onclick = function () { perform(this, async () => { const result = await api('/api/profile/knowledge/rebuild', {}); await loadAutomation(false); notify(result.model ? 'Matching is up to date.' : 'Choose Get better matching first.'); }); };
  el('hub-embed-model').onclick = () => { el('download-model').value = 'nomic-embed-text'; notify('Select Download selected model. When it finishes, come back and choose Update matching.'); goTo('setup', 'download-model'); };
  const search = async () => {
    const root = el('hub-search-results'), result = await api('/api/profile/knowledge/search', { query: el('hub-search').value });
    root.replaceChildren(make('p', result.results.length ? 'Closest matches:' : 'Nothing found. Upload your resume first, or try other words.', 'meta'));
    for (const item of result.results) { const card = make('article', undefined, 'record'); card.append(make('h3', item.path), make('p', item.category, 'meta'), make('p', item.text, 'resume-preview')); root.append(card); }
  };
  el('hub-search-go').onclick = function () { perform(this, search); };
  el('hub-search').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); el('hub-search-go').click(); } });
})();
