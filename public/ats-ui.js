// The ATS score page: choose a resume, compare it with a job if you like, and see what software reads in it (src/ats.mjs).
(() => {
  const el = id => document.getElementById(id);
  const node = (tag, text, className) => { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item; };
  const LEVELS = { strong: 'Strong', partial: 'Can be better', low: 'Needs work' }, STATES = { good: 'Good', partly: 'Partly', missing: 'To fix' };
  let file = null, loaded = false;

  const ready = () => { el('ats-check').disabled = !(file || el('ats-resume').value); };
  function choose(next) {
    if (!next) return;
    if (next.size > 8 * 1024 * 1024) { notify('Choose a resume smaller than 8 MB.', true); return; }
    file = next; el('ats-file-name').textContent = next.name; el('ats-resume').value = ''; ready();
  }
  // Your own resumes and the jobs in your mail, as they are now.
  async function load() {
    try {
      const { parts, jobs } = await api('/api/ats/jobs', {}), own = automationState?.attachments || [], kept = el('ats-resume').value, against = el('ats-against').value;
      if (!loaded) { el('ats-parts').replaceChildren(...parts.map(part => { const line = node('li'); line.append(node('span', part.label), node('strong', `${part.points} points`)); return line; })); loaded = true; }
      el('ats-own').hidden = !own.length; el('ats-resume').replaceChildren(new Option('Choose one', ''), ...own.map(item => new Option(item.name, item.id))); el('ats-resume').value = own.some(item => item.id === kept) ? kept : '';
      const list = el('ats-against'), group = document.createElement('optgroup'); list.querySelector('optgroup')?.remove(); group.label = 'A job from your mail';
      group.append(...jobs.map(job => new Option(job.label, `job:${job.key}`))); if (jobs.length) list.append(group);
      list.value = against; if (list.selectedIndex < 0) list.value = '';
      ready();
    } catch (error) { notify(friendlyError(error), true); }
  }
  const bar = (got, points) => { const box = node('div', undefined, 'hub-bar'), fill = node('span'); box.setAttribute('aria-hidden', 'true'); fill.style.width = `${points ? Math.round(got / points * 100) : 0}%`; box.append(fill); return box; };
  const chips = (title, list, className) => { const box = node('div', undefined, 'keyword-group'); box.append(node('h3', title)); const row = node('ul', undefined, `resume-found ${className}`); row.append(...list.map(item => node('li', item))); box.append(row); return box; };

  function show(result) {
    const root = el('ats-result'), head = node('section', undefined, `form-panel ats-score ${result.level}`), number = node('div', undefined, 'ats-number'), words = node('div'), badge = node('span', LEVELS[result.level], `badge ats-${result.level}`);
    number.append(node('strong', String(result.score)), node('span', 'of 100'));
    words.append(badge, node('h2', result.verdict), node('p', `${result.name}${result.job?.role ? `, compared with ${[result.job.role, result.job.company].filter(Boolean).join(' at ')}` : ''}`, 'field-hint')); head.append(number, words);
    const columns = node('div', undefined, 'automation-columns'), left = node('section', undefined, 'form-panel'), right = node('div');
    left.append(node('h2', 'Points, part by part'));
    for (const part of result.parts) {
      const box = node('details', undefined, 'ats-part'), title = node('summary'), list = node('ul', undefined, 'ats-checks');
      title.append(node('span', part.label), node('strong', `${Math.round(part.got)} of ${part.points}`), bar(part.got, part.points)); box.append(title);
      for (const item of part.checks) { const line = node('li', undefined, item.state), text = node('div'); text.append(node('strong', item.title), node('span', item.detail)); if (item.fix) text.append(node('span', item.fix, 'fix')); line.append(text, node('span', STATES[item.state], 'step-state')); list.append(line); }
      box.append(list); box.open = part.got < part.points * 0.75; left.append(box);
    }
    if (result.fixes.length) { const box = node('section', undefined, 'form-panel'), list = node('ol', undefined, 'ats-fixes'); box.append(node('h2', 'What would help most')); for (const item of result.fixes) { const line = node('li'); line.append(node('strong', item.title), node('span', item.fix), node('small', Math.round(item.gain) > 1 ? `Up to ${Math.round(item.gain)} points` : 'Up to 1 point')); list.append(line); } box.append(list); right.append(box); }
    if (result.job?.matched.length || result.job?.missing.length) { const box = node('section', undefined, 'form-panel'); box.append(node('h2', 'Skills in this job')); if (result.job.matched.length) box.append(chips('In your resume', result.job.matched, 'has')); if (result.job.missing.length) box.append(chips('Not in your resume', result.job.missing, 'lacks'), node('p', 'Add only the ones you really have.', 'field-hint')); right.append(box); }
    const read = node('section', undefined, 'form-panel'), table = node('dl', undefined, 'ats-read'), { read: seen } = result;
    read.append(node('h2', 'What software reads'));
    for (const [label, value, hint] of [['Name', seen.name], ['Email', seen.email], ['Phone', seen.phone], ['City', seen.place], ['Headings', seen.sections.join(', ')], ['Skills', seen.skills.join(', '), seen.skillsFrom === 'text' ? 'Found in your text. Add a heading “Skills” so every system finds them.' : ''], ['Points about your work', seen.points ? String(seen.points) : ''], ['Length', `${seen.words} words${seen.pages ? `, ${seen.pages} ${seen.pages === 1 ? 'page' : 'pages'}` : ''}`], ['Links', seen.links]]) {
      const cell = node('dd', Array.isArray(value) ? undefined : value || 'Not found', value?.length ? '' : 'lacks');
      if (Array.isArray(value)) { if (value.length) { const listOf = links => { const list = node('ul', undefined, 'ats-links'); list.append(...links.map(link => { const line = node('li'); line.append(node('strong', link.label), node('span', link.address)); return line; })); return list; };
        cell.append(listOf(value.slice(0, 8))); if (value.length > 8) { const more = node('details', undefined, 'card-more'); more.append(node('summary', `Show ${value.length - 8} more ${value.length === 9 ? 'link' : 'links'}`), listOf(value.slice(8))); cell.append(more); } } else cell.textContent = 'Not found'; }
      if (hint) cell.append(node('small', hint, 'field-hint')); table.append(node('dt', label), cell);
    }
    read.append(table, node('p', 'If something here is wrong or missing, other software is likely to miss it too.', 'field-hint')); right.append(read);
    columns.append(left, right); root.replaceChildren(head, columns); root.hidden = false; head.tabIndex = -1; head.focus({ preventScroll: true }); head.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  async function check() {
    const button = el('ats-check'), against = el('ats-against').value, words = button.textContent; button.disabled = true; button.textContent = 'Checking…';
    try {
      const body = { ...(file ? { name: file.name, data: await dataOf(file) } : { resumeId: el('ats-resume').value }), ...(against === 'text' ? { job: el('ats-text').value } : against.startsWith('job:') ? { jobKey: against.slice(4) } : {}) };
      if (against === 'text' && !body.job.trim()) { el('ats-text').focus(); throw new Error('Paste the job post, or choose something else to compare with.'); }
      show(await api('/api/ats/check', body));
    } catch (error) { notify(friendlyError(error), true); } finally { button.textContent = words; ready(); }
  }
  const dataOf = source => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = () => reject(new Error('This file could not be read. Choose it again.')); reader.readAsDataURL(source); });

  document.addEventListener('view-shown', event => { if (event.detail === 'ats') load(); });
  document.addEventListener('DOMContentLoaded', () => {
    const drop = el('ats-drop'); el('ats-tab').addEventListener('click', () => showView('ats'));
    el('ats-file').onchange = () => choose(el('ats-file').files[0]);
    for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, event => { event.preventDefault(); drop.classList.add('over'); });
    for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('over'));
    drop.addEventListener('drop', event => { event.preventDefault(); choose(event.dataTransfer.files[0]); });
    el('ats-resume').onchange = () => { if (el('ats-resume').value) { file = null; el('ats-file').value = ''; el('ats-file-name').textContent = 'PDF or Word, up to 8 MB. You can also drop it here.'; } ready(); };
    el('ats-against').onchange = () => { el('ats-text-row').hidden = el('ats-against').value !== 'text'; };
    el('ats-check').onclick = check;
  });
})();
