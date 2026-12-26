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
    if (!hub.sources.length) { root.append(make('p', 'Nothing imported yet. Matching uses the details below until you import a source.', 'empty-note')); return; }
    for (const source of hub.sources) {
      const card = make('article', undefined, 'record');
      card.append(make('h3', `${source.label}: ${source.name}`), make('p', `Imported ${dateText(source.importedAt)} · ${source.passages} ${source.passages === 1 ? 'passage' : 'passages'} · ${source.facts} ${source.facts === 1 ? 'fact' : 'facts'} accepted`, 'meta'));
      const actions = make('div', undefined, 'actions');
      actions.append(action('Remove from knowledge base', async () => { if (!confirm(`Remove ${source.name} from the knowledge base? Facts you accepted from it stay in your profile.`)) return; await api('/api/profile/sources/remove', { id: source.id }); notify('Source removed from the knowledge base.'); }));
      card.append(actions); root.append(card);
    }
  }
  function renderItems(hub) {
    const root = el('hub-items'); root.replaceChildren();
    const groups = [['projects', 'Projects', item => [`${item.name}${item.role ? ` (${item.role})` : ''}`, [item.summary, item.stack.length ? `Stack: ${item.stack.join(', ')}` : '', item.link].filter(Boolean).join(' · ')]],
      ['experience', 'Experience', item => [[item.role, item.organization].filter(Boolean).join(' – ') + (item.dates ? ` (${item.dates})` : ''), [item.summary, item.tools.length ? `Tools: ${item.tools.join(', ')}` : ''].filter(Boolean).join(' · ')]],
      ['achievements', 'Achievements', item => [item.title, item.detail]]];
    let any = false;
    for (const [kind, title, describe] of groups) {
      const items = hub.hub[kind]; if (!items.length) continue; any = true;
      const box = make('details', undefined, 'hub-group'); box.open = kind === 'projects';
      box.append(make('summary', `${title} (${items.length})`));
      for (const item of items) {
        const [head, body] = describe(item), row = make('div', undefined, 'hub-item');
        const text = make('div'); text.append(make('strong', head)); if (body) text.append(make('p', body, 'meta'));
        row.append(text, action('Remove', async () => { await api('/api/profile/hub/remove', { kind, id: item.id }); notify(`${head} was removed from your profile.`); }, 'text-button'));
        box.append(row);
      }
      root.append(box);
    }
    if (!any) root.append(make('p', 'No projects, experience or achievements yet. Import your master profile, a resume or GitHub to add them.', 'empty-note'));
  }
  function renderKnowledge(hub) {
    const k = hub.knowledge, sources = hub.sources.length;
    el('hub-knowledge-status').textContent = !k.passages ? 'Empty. Import a source to fill it.'
      : k.mode === 'meaning' ? `${k.passages} passages from ${sources} ${sources === 1 ? 'source' : 'sources'}, searched by meaning with ${k.model.replace(/:latest$/, '')} on this computer (${k.embedded} of ${k.passages} indexed).`
      : k.model ? `${k.passages} passages from ${sources} ${sources === 1 ? 'source' : 'sources'}. ${k.model} is installed; choose Rebuild search index to search them by meaning.`
      : k.offline ? `${k.passages} passages from ${sources} ${sources === 1 ? 'source' : 'sources'}, searched by the words they share with a job while Ollama is not running. Searching by meaning resumes once it runs.`
      : `${k.passages} passages from ${sources} ${sources === 1 ? 'source' : 'sources'}, searched by the words they share with a job. Install nomic-embed-text (about 270 MB) to search them by meaning.`;
    el('hub-embed-model').hidden = !!k.model || k.offline;
    el('hub-rebuild').hidden = !k.passages || !k.model || k.embedded === k.passages;
  }
  window.renderProfileHub = () => {
    const hub = hubState(); if (!hub) return;
    renderMeter(hub); renderSources(hub); renderItems(hub); renderKnowledge(hub);
  };

  // ---------- The structured fields ----------
  window.fillProfileHub = () => {
    const hub = hubState()?.hub; if (!hub) return;
    const a = hub.academics, p = hub.preferences;
    for (const [id, value] of [['hub-degree', a.degree], ['hub-branch', a.branch], ['hub-university', a.university], ['hub-graduation', a.graduationYear], ['hub-cgpa', a.cgpa], ['hub-scale', a.cgpaScale || '10'], ['hub-class10', a.class10], ['hub-class12', a.class12], ['hub-backlogs', a.backlogs], ['hub-phone', hub.phone], ['hub-link-github', hub.links.github], ['hub-link-linkedin', hub.links.linkedin], ['hub-link-portfolio', hub.links.portfolio], ['hub-link-leetcode', hub.links.leetcode], ['hub-roles', p.targetRoles.join(', ')], ['hub-domains', p.domains.join(', ')], ['hub-skip', p.skipCompanies.join(', ')], ['hub-never', hub.neverClaim.join(', ')], ['hub-minfit', String(p.minFit)]]) el(id).value = value || '';
    el('hub-type-internship').checked = p.jobTypes.includes('Internship'); el('hub-type-fulltime').checked = p.jobTypes.includes('Full-time');
  };
  el('hub-save').onclick = function () { perform(this, async () => {
    await api('/api/profile/hub', {
      phone: el('hub-phone').value,
      links: { github: el('hub-link-github').value, linkedin: el('hub-link-linkedin').value, portfolio: el('hub-link-portfolio').value, leetcode: el('hub-link-leetcode').value },
      academics: { degree: el('hub-degree').value, branch: el('hub-branch').value, university: el('hub-university').value, graduationYear: el('hub-graduation').value.trim(), cgpaScale: el('hub-scale').value.trim() || '10', cgpa: el('hub-cgpa').value.trim(), class10: el('hub-class10').value.trim(), class12: el('hub-class12').value.trim(), backlogs: el('hub-backlogs').value.trim() },
      preferences: { targetRoles: listText(el('hub-roles').value), jobTypes: [el('hub-type-internship').checked ? 'Internship' : '', el('hub-type-fulltime').checked ? 'Full-time' : ''].filter(Boolean), domains: listText(el('hub-domains').value), skipCompanies: listText(el('hub-skip').value), minFit: Number(el('hub-minfit').value) },
      neverClaim: listText(el('hub-never').value),
    });
    notify('Education, links and preferences saved.');
  }); };

  // ---------- Imports and the merge review ----------
  function describe(change) {
    const value = change.proposed;
    if (change.kind === 'set') return [`${change.label}: ${value}`, change.current ? `Now: ${change.current}` : ''];
    if (change.field === 'projects') return [`${value.name}${value.role ? ` (${value.role})` : ''}${change.current ? ' — updates your entry' : ''}`, [value.summary, value.stack?.length ? `Stack: ${value.stack.join(', ')}` : '', value.link].filter(Boolean).join(' · ')];
    if (change.field === 'experience') return [`${[value.role, value.organization].filter(Boolean).join(' – ')}${value.dates ? ` (${value.dates})` : ''}${change.current ? ' — updates your entry' : ''}`, [value.summary, value.tools?.length ? `Tools: ${value.tools.join(', ')}` : ''].filter(Boolean).join(' · ')];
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
    if (!review) { root.append(make('p', 'Import a source to review its facts here.', 'empty-note')); return; }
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
    if (!review.changes.length) root.append(make('p', 'No new facts to add.', 'empty-note'));
    if (review.sections.length) {
      const box = make('details', undefined, 'hub-group'), used = review.sections.filter(section => section.use).length;
      box.append(make('summary', `Sections for the knowledge base (${used} of ${review.sections.length} chosen)`));
      box.append(make('p', 'Ticked sections become passages that matching and letters can draw on. Personal details are never used.', 'field-hint'));
      for (const section of review.sections) box.append(checkboxRow(section.path, `${section.locked ? 'Never used · ' : ''}${section.label}${section.project ? ` · ${section.project}` : ''} · ${section.chars.toLocaleString()} characters`, { section: section.id }, section.use, section.locked));
      root.append(box);
    }
    const confirmRow = make('label', undefined, 'check-label'), confirmBox = make('input'); confirmBox.type = 'checkbox'; confirmBox.id = 'hub-review-confirm';
    confirmRow.append(confirmBox, ' I checked the selected facts and approve their use');
    const buttons = make('div', undefined, 'button-row'), apply = make('button', 'Apply selected'), discard = make('button', 'Discard', 'secondary');
    apply.onclick = function () { perform(this, async () => {
      const accept = [...root.querySelectorAll('input[data-change]')].filter(input => input.checked).map(input => input.dataset.change);
      const sections = [...root.querySelectorAll('input[data-section]')].filter(input => input.checked && !input.disabled).map(input => input.dataset.section);
      const result = await api('/api/profile/merge', { id: review.id, accept, sections, confirmed: confirmBox.checked });
      review = null; renderReview(); await loadAutomation(true);
      notify([`Applied ${result.applied} ${result.applied === 1 ? 'fact' : 'facts'}; ${result.passages} ${result.passages === 1 ? 'passage is' : 'passages are'} in the knowledge base${result.mode === 'meaning' ? ', searchable by meaning' : ''}.`, ...result.notes].join(' '));
    }); };
    discard.onclick = async () => { await api('/api/profile/discard', { id: review.id }).catch(() => {}); review = null; renderReview(); };
    buttons.append(apply, discard); root.append(confirmRow, buttons);
  }
  const showReview = result => { review = result; renderReview(); el('hub-review-panel').scrollIntoView({ behavior: 'smooth', block: 'start' }); notify(result.changes.length ? `Found ${result.changes.length} ${result.changes.length === 1 ? 'fact' : 'facts'} to review.` : 'Nothing new was found in this source.'); };
  window.reviewImport = showReview;

  el('hub-import').onclick = function () { perform(this, async () => {
    const file = el('hub-file').files[0];
    if (!file) throw new Error('Choose a file first.');
    if (file.size > 8 * 1024 ** 2) throw new Error('Choose a file smaller than 8 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer()); let binary = '';
    for (let i = 0; i < bytes.length; i += 65536) binary += String.fromCharCode(...bytes.subarray(i, i + 65536));
    if (/\.(?:pdf|docx)$/i.test(file.name)) notify('Reading the file. A resume is read with your scanning model, which can take a minute or two.');
    showReview(await api('/api/profile/import', { name: file.name, data: btoa(binary) }));
    el('hub-file').value = '';
  }); };
  el('hub-github-read').onclick = function () { perform(this, async () => { showReview(await api('/api/profile/import/github', { username: el('hub-github').value, consent: el('hub-github-ok').checked })); }); };
  el('hub-portfolio-read').onclick = function () { perform(this, async () => { showReview(await api('/api/profile/import/portfolio', { url: el('hub-portfolio').value, consent: el('hub-portfolio-ok').checked })); }); };
  el('hub-template').onclick = async () => { const response = await fetch('/master_profile_template.md'); downloadData('master_profile.md', await response.text(), 'text/markdown'); };

  // ---------- The knowledge base ----------
  el('hub-rebuild').onclick = function () { perform(this, async () => { const result = await api('/api/profile/knowledge/rebuild', {}); await loadAutomation(false); notify(result.model ? `${result.embedded} ${result.embedded === 1 ? 'passage was' : 'passages were'} indexed with ${result.model}.` : 'No embedding model is installed yet.'); }); };
  el('hub-embed-model').onclick = () => { showView('setup'); el('download-model').value = 'nomic-embed-text'; notify('Select Download to install nomic-embed-text, then come back and choose Rebuild search index.'); el('download-model').focus(); };
  const search = async () => {
    const root = el('hub-search-results'), result = await api('/api/profile/knowledge/search', { query: el('hub-search').value });
    root.replaceChildren(make('p', result.mode === 'meaning' ? `Closest by meaning (${String(result.model).replace(/:latest$/, '')}):` : result.mode === 'words' ? 'Closest by shared words:' : 'The knowledge base is empty.', 'meta'));
    for (const item of result.results) { const card = make('article', undefined, 'record'); card.append(make('h3', item.path), make('p', `${item.category} · ${item.byMeaning ? 'similarity' : 'word match'} ${item.score}`, 'meta'), make('p', item.text, 'resume-preview')); root.append(card); }
  };
  el('hub-search-go').onclick = function () { perform(this, search); };
  el('hub-search').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); el('hub-search-go').click(); } });
})();
