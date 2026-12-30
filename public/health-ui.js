// App health: live charts of what InboxPilot itself uses, what went wrong, and the report to share (src/health.mjs,
// src/metrics.mjs). Nothing is measured while this page is closed.
(() => {
  const el = id => document.getElementById(id), SVG = 'http://www.w3.org/2000/svg';
  const node = (tag, text, className) => { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item; };
  const draw = (tag, values, parent) => { const item = document.createElementNS(SVG, tag); for (const [key, value] of Object.entries(values)) item.setAttribute(key, value); parent?.append(item); return item; };
  const GB = 1024 ** 3, gb = bytes => bytes < GB ? `${Math.round(bytes / 1024 ** 2)} MB` : `${(bytes / GB).toFixed(1)} GB`, percent = value => value > 0 && value < 1 ? 'under 1%' : `${Math.round(value)}%`, SIZES = [...[100, 200, 300, 500, 750].map(size => size * 1024 ** 2), ...[1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 64, 128].map(size => size * GB)];
  const EVERY = 2500, KEEP = 73, W = 300, H = 84;
  const PANELS = [
    { id: 'cpu', title: 'Processor used by InboxPilot', words: percent, steps: [5, 10, 25, 50, 100] },
    { id: 'memory', title: 'Memory used by InboxPilot', words: gb, steps: SIZES },
    { id: 'gpu', title: 'Graphics chip used by InboxPilot', words: percent, steps: [5, 10, 25, 50, 100] },
    { id: 'video', title: 'Graphics memory used by InboxPilot', words: gb, steps: SIZES },
  ];
  let samples = [], timer = 0, open = false, charts = null;

  // One small area chart: the last three minutes, one line of one colour, with the value in words. The top of the chart
  // is the next round number above the highest value, so small amounts can be seen too.
  function chart(panel) {
    const card = node('article', undefined, 'live-card'), head = node('div', undefined, 'live-head'), value = node('strong', '–'), own = node('p', '', 'live-own'), plot = node('div', undefined, 'live-plot'), tip = node('div', undefined, 'live-tip');
    head.append(node('h3', panel.title), value);
    const svg = draw('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', tabindex: '0' });
    for (const part of [0, 0.5, 1]) draw('line', { x1: 0, x2: W, y1: yOf(part), y2: yOf(part), class: 'live-grid' }, svg);
    const area = draw('path', { class: 'live-area' }, svg), line = draw('path', { class: 'live-line' }, svg), cross = draw('line', { y1: 0, y2: H, class: 'live-cross' }, svg);
    const top = node('span', '', 'live-top'); tip.hidden = true; plot.append(svg, top, node('span', '0', 'live-bottom'), tip); card.append(head, plot, own);
    const point = x => {
      const from = KEEP - samples.length, index = Math.max(from, Math.min(KEEP - 1, Math.round(x * (KEEP - 1)))), sample = samples[index - from];
      if (!Number.isFinite(valueOf(panel, sample))) return hide();
      const at = index / (KEEP - 1); cross.setAttribute('x1', at * W); cross.setAttribute('x2', at * W); cross.classList.add('on');
      const ago = Math.round((Date.now() - new Date(sample.at)) / 1000); tip.replaceChildren(node('strong', panel.words(sample[panel.id].used)), node('span', parts(panel, sample)), node('span', ago < 4 ? 'now' : `${ago} seconds ago`)); tip.hidden = false; tip.style.left = `${Math.min(82, Math.max(18, at * 100))}%`; spot = index;
    }, hide = () => { tip.hidden = true; cross.classList.remove('on'); spot = -1; };
    let spot = -1;
    svg.addEventListener('pointermove', event => { const box = svg.getBoundingClientRect(); point((event.clientX - box.left) / box.width); });
    svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide); svg.addEventListener('focus', () => point(1));
    svg.addEventListener('keydown', event => { if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return; event.preventDefault(); point(((spot < 0 ? KEEP - 1 : spot) + (event.key === 'ArrowLeft' ? -1 : 1)) / (KEEP - 1)); });
    return { panel, card, update() {
      const now = samples.at(-1), known = Number.isFinite(valueOf(panel, now)), highest = Math.max(0, ...values(panel)), limit = panel.steps.find(step => step >= highest) || highest; card.hidden = !known && !now?.waiting && ['gpu', 'video'].includes(panel.id);
      value.textContent = known ? panel.words(now[panel.id].used) : '–'; own.textContent = known ? parts(panel, now) : ''; own.title = own.textContent; top.textContent = panel.words(limit);
      svg.setAttribute('aria-label', known ? `${panel.title}: ${panel.words(now[panel.id].used)} now. ${parts(panel, now)}. Highest in the last three minutes: ${panel.words(highest)}.` : `${panel.title}: measuring`);
      const points = samples.map((sample, index) => [(KEEP - samples.length + index) / (KEEP - 1) * W, valueOf(panel, sample)]).filter(([, at]) => Number.isFinite(at)).map(([x, at]) => [x.toFixed(1), yOf(at / limit).toFixed(1)]);
      line.setAttribute('d', points.length ? `M${points.map(pair => pair.join(' ')).join('L')}` : ''); area.setAttribute('d', points.length > 1 ? `M${points[0][0]} ${yOf(0)}L${points.map(pair => pair.join(' ')).join('L')}L${points.at(-1)[0]} ${yOf(0)}Z` : '');
    } };
  }
  const yOf = part => H - 2 - Math.max(0, Math.min(1, part)) * (H - 4), valueOf = (panel, sample) => sample?.[panel.id]?.used, values = panel => samples.map(sample => valueOf(panel, sample)).filter(Number.isFinite);
  const parts = (panel, sample) => `The app ${panel.words(sample[panel.id].app)} · AI model ${panel.words(sample[panel.id].model)}${panel.id === 'video' && sample.video.shared ? ' · taken from the PC’s memory' : ''}`;

  function modelLine(now) {
    const { model } = now; if (!model) return 'No model is chosen yet.';
    if (model.online) return 'Your model runs online, so it uses nothing on this PC.';
    return { graphics: 'Your model is loaded and runs on the graphics chip. That is the fastest way.', processor: 'Your model is loaded and runs on the processor. Answers take longer, and other programs may feel slower meanwhile.', both: 'Your model is loaded. It is too large for the graphics memory, so the processor does a part of the work. A smaller model would answer faster.' }[model.runsOn] || 'Your model is not loaded right now, so it uses next to no memory. It loads when there is something to read.';
  }
  function renderLive() {
    if (!charts) { charts = PANELS.map(chart); el('live-charts').replaceChildren(...charts.map(item => item.card)); }
    for (const item of charts) item.update();
    const now = samples.at(-1); el('live-model').textContent = modelLine(now); el('live-state').textContent = now.waiting ? 'Measuring…' : 'Live';
    el('live-rows').replaceChildren(...PANELS.filter(panel => values(panel).length).map(panel => { const row = node('tr'), list = values(panel); for (const cell of [panel.title.replace(' used by InboxPilot', ''), ...['used', 'app', 'model'].map(key => now[panel.id] ? panel.words(now[panel.id][key]) : '–'), panel.words(list.reduce((sum, item) => sum + item, 0) / list.length), panel.words(Math.max(...list))]) row.append(node('td', cell)); return row; }));
  }
  async function measure() {
    clearTimeout(timer); if (!open || document.hidden) return;
    try { const now = await api('/api/health/live'); if (now.cpu) samples = [...samples, now].slice(-KEEP); if (samples.length) renderLive(); } catch { el('live-state').textContent = 'Not measured right now'; }
    clearTimeout(timer); timer = setTimeout(measure, samples.length ? EVERY : 600);
  }

  const seconds = ms => ms < 1000 ? 'under a second' : ms < 90000 ? `${ms < 10000 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)} seconds` : `${Math.round(ms / 60000)} minutes`;
  async function loadRecord() {
    try { renderRecord(await api('/api/health')); } catch (error) { el('health-summary').textContent = friendlyError(error); }
  }
  function renderRecord(state) {
    // What goes wrong now stands first. What an earlier version had, and what lay outside InboxPilot, is folded away below.
    const { outside, earlier } = state, real = state.problems.filter(item => item.weight !== 'guidance'), kinds = list => `${list.length} ${list.length === 1 ? 'kind of problem' : 'kinds of problems'}`, solved = earlier.filter(item => item.solved).length;
    const cards = list => list.slice(0, 12).map(item => {
      const card = node('article', undefined, 'record');
      card.append(node('span', item.areaName, 'badge')); if (item.solved) card.append(node('span', `Solved in ${item.solved}`, 'badge'));
      card.append(node('h3', item.why)); if (item.fix) card.append(node('p', item.fix));
      card.append(node('p', `${item.count === 1 ? 'Once' : `${item.count} times`}, last on ${new Date(item.last).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Code for the developer: ${item.code}`, 'meta')); return card;
    });
    const folded = (title, list) => { if (!list.length) return []; const box = node('details', undefined, 'card-more'), records = node('div', undefined, 'record-list'); records.append(...cards(list)); box.append(node('summary', title), records); return [box]; };
    el('health-summary').textContent = real.length ? `${kinds(real)} in the version you use now, ${state.version}, the most important first.` : `Nothing went wrong in the version you use now, ${state.version}.`;
    el('health-problems').replaceChildren(...cards(real));
    el('health-past').replaceChildren(
      ...folded(`Outside InboxPilot, such as a lost internet connection (${outside.length})`, outside),
      ...folded(`In earlier versions: ${kinds(earlier)}, ${solved === earlier.length ? earlier.length === 1 ? 'solved' : 'all solved' : solved ? `${solved} solved, the rest not seen in this version` : 'not seen in this version'}`, earlier));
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
      try { const report = await api('/api/health/report', {}); downloadData(report.name, Uint8Array.from(atob(report.data), char => char.charCodeAt(0)), 'application/zip'); notify(`Saved as ${report.name} in your Downloads folder. It holds nothing about you or your mail. Share it with the owner of InboxPilot.`); }
      catch (error) { notify(friendlyError(error), true); } finally { this.disabled = false; }
    };
    el('health-clear').onclick = async () => {
      if (!await askUser({ title: 'Clear this record?', text: 'The problems and times kept so far are removed. Save a report first if you want to share them.', yes: 'Clear', danger: true })) return;
      try { renderRecord(await api('/api/health/clear', {})); notify('Cleared.'); } catch (error) { notify(friendlyError(error), true); }
    };
  });
})();
