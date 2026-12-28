// App health: live charts of what InboxPilot and this PC use, what went wrong, and the report to share (src/health.mjs,
// src/metrics.mjs). Nothing is measured while this page is closed.
(() => {
  const el = id => document.getElementById(id), SVG = 'http://www.w3.org/2000/svg';
  const node = (tag, text, className) => { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item; };
  const draw = (tag, values, parent) => { const item = document.createElementNS(SVG, tag); for (const [key, value] of Object.entries(values)) item.setAttribute(key, value); parent?.append(item); return item; };
  const GB = 1024 ** 3, gb = bytes => bytes < GB ? `${Math.round(bytes / 1024 ** 2)} MB` : `${(bytes / GB).toFixed(1)} GB`, percent = value => `${Math.round(value)}%`;
  const EVERY = 2500, KEEP = 73, W = 300, H = 84;
  const PANELS = [
    { id: 'cpu', title: 'Processor', share: now => now.cpu?.used, words: now => percent(now.cpu.used), own: now => percent(now.cpu.own) },
    { id: 'memory', title: 'Memory', share: now => now.memory.used / now.memory.total * 100, words: now => `${gb(now.memory.used)} of ${gb(now.memory.total)}`, own: now => gb(now.memory.own) },
    { id: 'gpu', title: 'Graphics chip', share: now => now.gpu?.used, words: now => percent(now.gpu.used), own: () => '' },
    { id: 'video', title: 'Graphics memory', share: now => now.gpu?.total ? now.gpu.memory / now.gpu.total * 100 : undefined, words: now => `${gb(now.gpu.memory)} of ${gb(now.gpu.total)}`, own: () => '' },
  ];
  let samples = [], timer = 0, open = false, charts = null;

  // One small area chart: the last three minutes, from 0 to 100 percent, one line of one colour, with the value in words.
  function chart(panel) {
    const card = node('article', undefined, 'live-card'), head = node('div', undefined, 'live-head'), value = node('strong', '–'), own = node('p', '', 'live-own'), plot = node('div', undefined, 'live-plot'), tip = node('div', undefined, 'live-tip');
    head.append(node('h3', panel.title), value);
    const svg = draw('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', tabindex: '0' });
    for (const share of [0, 50, 100]) draw('line', { x1: 0, x2: W, y1: yOf(share), y2: yOf(share), class: 'live-grid' }, svg);
    const area = draw('path', { class: 'live-area' }, svg), line = draw('path', { class: 'live-line' }, svg), cross = draw('line', { y1: 0, y2: H, class: 'live-cross' }, svg);
    tip.hidden = true; plot.append(svg, node('span', '100%', 'live-top'), node('span', '0', 'live-bottom'), tip); card.append(head, plot, own);
    const point = x => {
      const from = KEEP - samples.length, index = Math.max(from, Math.min(KEEP - 1, Math.round(x * (KEEP - 1)))), sample = samples[index - from], share = sample && panel.share(sample);
      if (!Number.isFinite(share)) return hide();
      const at = index / (KEEP - 1); cross.setAttribute('x1', at * W); cross.setAttribute('x2', at * W); cross.classList.add('on');
      const ago = Math.round((Date.now() - new Date(sample.at)) / 1000); tip.replaceChildren(node('strong', panel.words(sample)), node('span', ago < 4 ? 'now' : `${ago} seconds ago`)); tip.hidden = false; tip.style.left = `${Math.min(82, Math.max(18, at * 100))}%`; spot = index;
    }, hide = () => { tip.hidden = true; cross.classList.remove('on'); spot = -1; };
    let spot = -1;
    svg.addEventListener('pointermove', event => { const box = svg.getBoundingClientRect(); point((event.clientX - box.left) / box.width); });
    svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide); svg.addEventListener('focus', () => point(1));
    svg.addEventListener('keydown', event => { if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return; event.preventDefault(); point(((spot < 0 ? KEEP - 1 : spot) + (event.key === 'ArrowLeft' ? -1 : 1)) / (KEEP - 1)); });
    return { panel, card, update() {
      const now = samples.at(-1), share = now && panel.share(now), known = Number.isFinite(share); card.hidden = !known && !now?.waiting && ['gpu', 'video'].includes(panel.id);
      value.textContent = known ? panel.words(now) : '–'; own.textContent = known && panel.own(now) ? `InboxPilot and its model: ${panel.own(now)}` : panel.id === 'gpu' && now?.gpu ? now.gpu.name : panel.id === 'video' && now?.gpu ? now.gpu.shared ? 'Shared with the PC’s memory' : 'The chip’s own memory' : ''; own.title = own.textContent;
      svg.setAttribute('aria-label', known ? `${panel.title}: ${panel.words(now)} now. Highest in the last three minutes: ${percent(Math.max(...values(panel)))}.` : `${panel.title}: measuring`);
      const points = samples.map((sample, index) => [(KEEP - samples.length + index) / (KEEP - 1) * W, panel.share(sample)]).filter(([, at]) => Number.isFinite(at)).map(([x, at]) => [x.toFixed(1), yOf(at).toFixed(1)]);
      line.setAttribute('d', points.length ? `M${points.map(pair => pair.join(' ')).join('L')}` : ''); area.setAttribute('d', points.length > 1 ? `M${points[0][0]} ${yOf(0)}L${points.map(pair => pair.join(' ')).join('L')}L${points.at(-1)[0]} ${yOf(0)}Z` : '');
    } };
  }
  const yOf = share => H - 2 - Math.max(0, Math.min(100, share)) / 100 * (H - 4), values = panel => samples.map(panel.share).filter(Number.isFinite);

  function modelLine(now) {
    const { model } = now; if (!model) return 'No model is chosen yet.';
    if (model.online) return 'Your model runs online, so it uses nothing on this PC.';
    return { graphics: 'Your model is loaded and runs on the graphics chip. That is the fastest way.', processor: 'Your model is loaded and runs on the processor. Answers take longer, and other programs may feel slower meanwhile.', both: 'Your model is loaded. It is too large for the graphics memory, so the processor does a part of the work. A smaller model would answer faster.' }[model.runsOn] || 'Your model is not loaded right now, so it uses no memory. It loads when there is something to read.';
  }
  function renderLive() {
    if (!charts) { charts = PANELS.map(chart); el('live-charts').replaceChildren(...charts.map(item => item.card)); }
    for (const item of charts) item.update();
    const now = samples.at(-1); el('live-model').textContent = modelLine(now); el('live-state').textContent = now.waiting ? 'Measuring the graphics chip…' : 'Live';
    el('live-rows').replaceChildren(...PANELS.filter(panel => values(panel).length).map(panel => { const row = node('tr'), list = values(panel); for (const cell of [panel.title, panel.words(now), percent(list.reduce((sum, item) => sum + item, 0) / list.length), percent(Math.max(...list)), panel.own(now) || 'Not measured']) row.append(node('td', cell)); return row; }));
  }
  async function measure() {
    clearTimeout(timer); if (!open || document.hidden) return;
    try { const now = await api('/api/health/live'); if (now.cpu) { samples = [...samples, now].slice(-KEEP); renderLive(); } } catch { el('live-state').textContent = 'Not measured right now'; }
    clearTimeout(timer); timer = setTimeout(measure, samples.length ? EVERY : 600);
  }

  const seconds = ms => ms < 1000 ? 'under a second' : ms < 90000 ? `${ms < 10000 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)} seconds` : `${Math.round(ms / 60000)} minutes`;
  async function loadRecord() {
    try { renderRecord(await api('/api/health')); } catch (error) { el('health-summary').textContent = friendlyError(error); }
  }
  function renderRecord(state) {
    const { problems } = state, since = new Date(state.since).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }), real = problems.filter(item => item.weight !== 'guidance');
    el('health-summary').textContent = real.length ? `${real.length} ${real.length === 1 ? 'kind of problem' : 'kinds of problems'} since ${since}, the most important first.` : `Nothing went wrong since ${since}.`;
    el('health-problems').replaceChildren(...real.slice(0, 12).map(item => { const card = node('article', undefined, 'record'); card.append(node('span', item.areaName, 'badge'), node('h3', item.why), node('p', `${item.count === 1 ? 'Once' : `${item.count} times`}, last on ${new Date(item.last).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Code for the developer: ${item.code}`, 'meta')); return card; }));
    const times = Object.values(state.times);
    if (!times.length) { el('health-times').replaceChildren(node('p', 'Nothing was measured yet. The times appear after your next scan or question.', 'empty-note')); return; }
    const table = node('table', undefined, 'ask-table'), head = node('tr'), body = node('tbody'), wrap = node('div', undefined, 'ask-table-wrap'); for (const column of ['Task', 'Usually', 'Slow ones']) head.append(node('th', column)); table.append(node('thead')); table.tHead.append(head);
    for (const item of times) { const row = node('tr'); for (const cell of [item.label, seconds(item.median), seconds(item.slow)]) row.append(node('td', cell)); body.append(row); }
    table.append(body); wrap.append(table); el('health-times').replaceChildren(wrap);
  }

  document.addEventListener('view-shown', event => {
    open = event.detail === 'health'; clearTimeout(timer);
    if (open) { samples = []; if (charts) for (const item of charts) item.update(); measure(); loadRecord(); }
  });
  document.addEventListener('visibilitychange', () => { if (open && !document.hidden) measure(); });
  document.addEventListener('DOMContentLoaded', () => {
    el('health-tab').addEventListener('click', () => showView('health'));
    el('health-save').onclick = async function () {
      this.disabled = true;
      try { const report = await api('/api/health/report', {}); downloadData(report.name, Uint8Array.from(atob(report.data), char => char.charCodeAt(0)), 'application/zip'); notify('Health report saved to your Downloads. It holds nothing about you or your mail.'); }
      catch (error) { notify(friendlyError(error), true); } finally { this.disabled = false; }
    };
    el('health-clear').onclick = async () => {
      if (!await askUser({ title: 'Clear this record?', text: 'The problems and times kept so far are removed. Save a report first if you want to share them.', yes: 'Clear', danger: true })) return;
      try { renderRecord(await api('/api/health/clear', {})); notify('Cleared.'); } catch (error) { notify(friendlyError(error), true); }
    };
  });
})();
