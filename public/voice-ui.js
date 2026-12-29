// Voice for Ask: the microphone button beside the box. While you speak, your words appear in the box as text; when you
// stop, InboxPilot does what you said, or waits for you to check the text first. Answers can be read aloud. Uses the page's shared helpers (api, notify, askUser, showView).
(() => {
  const el = id => document.getElementById(id);
  const RATE = 16000, PIECE_SECONDS = 15, QUIET_STOP = 3, NOTHING_HEARD = 9;
  let state = null, session = null, poll = 0, wasDownloading = false;

  const megabytes = bytes => `${Math.round(bytes / 1024 ** 2)} MB`;
  const input = () => el('ask-input');

  // ---------- Setup and settings (Model & setup, and the first use in Ask) ----------
  async function load() {
    try { state = await api('/api/voice'); } catch { state = null; }
    render(); return state;
  }
  function render() {
    const button = el('voice-button');
    button.hidden = !state || (!state.supported && !state.groqKey);
    el('voice-section').hidden = !state || (!state.supported && !state.groqKey);
    if (!state) return;
    const job = state.download, busy = !!job?.active;
    el('voice-status').textContent = state.engine === 'groq' ? 'Ready. Groq turns your speech into text; your recordings are sent there.'
      : !state.supported ? 'Voice on this PC is not part of this copy of InboxPilot. You can use Groq instead.'
      : state.installed ? `Ready. Your speech is turned into text on this PC${state.runsOn === 'graphics' ? ', by its graphics chip' : state.runsOn === 'processor' ? ', by its processor' : ''}. Recordings are never saved or sent anywhere.`
      : busy ? '' : `Not set up yet. InboxPilot downloads its voice model once (${megabytes(state.bytes)}). After that, voice works without internet and your recordings never leave this PC.`;
    el('voice-download').hidden = state.installed || busy || !state.supported;
    el('voice-remove').hidden = !state.installed;
    el('voice-cancel').hidden = !busy || !!job.checking;
    for (const place of ['voice', 'voice-setup']) {
      el(`${place}-progress`).hidden = !busy;
      if (busy) {
        el(`${place}-bar`).value = Math.floor(job.completed / job.total * 100);
        el(`${place}-progress-text`).textContent = job.checking ? 'Checking the download…' : `Downloading the voice model: ${megabytes(job.completed)} of ${megabytes(job.total)}`;
      }
    }
    el('voice-error').textContent = job?.error || ''; el('voice-error').hidden = !job?.error;
    el('voice-setup-error').textContent = job?.error || ''; el('voice-setup-error').hidden = !job?.error;
    el('voice-setup-start').hidden = busy; el('voice-setup-start').textContent = job?.error ? 'Try again' : 'Download';
    el('voice-setup-later').textContent = busy ? 'Continue in the background' : 'Not now';
    el('voice-place-local').checked = state.provider === 'local'; el('voice-place-groq').checked = state.provider === 'groq';
    el('voice-place-local').disabled = !state.supported; el('voice-place-groq').disabled = !state.groqKey;
    el('voice-groq-hint').textContent = state.groqKey ? 'Faster on a slow PC, but it needs internet, sends your recordings to Groq, and has a daily limit.' : 'To use it, add your free Groq key under Free cloud AI models above.';
    el('voice-groq-consent-row').hidden = !state.groqKey; el('voice-groq-consent').checked = state.groqConsent;
    el('voice-graphics-row').hidden = !state.canUseGraphics || state.provider !== 'local'; el('voice-graphics').checked = state.graphics;
    el('voice-auto').checked = state.runSpoken; el('voice-read').checked = state.readAloud; el('voice-read-row').hidden = !voiceForReading();
    clearTimeout(poll);
    if (busy) { wasDownloading = true; poll = setTimeout(load, 700); }
    else if (wasDownloading) {
      wasDownloading = false;
      if (state.installed) { if (el('voice-setup').open) el('voice-setup').close(); notify('Voice is ready. Select the microphone in Ask and speak.', false, onView('ask') ? null : { label: 'Open Ask', go: () => window.askShow() }); }
    }
  }
  const startDownload = async () => { try { state = await api('/api/voice/download', {}); render(); } catch (error) { notify(friendlyError(error), true); } };
  const save = async change => { try { state = await api('/api/voice/settings', change); render(); return true; } catch (error) { notify(friendlyError(error), true); await load(); return false; } };

  // ---------- Listening ----------
  const setMode = (mode, text = '') => {
    const button = el('voice-button'), listening = mode === 'listening';
    el('ask-compose').dataset.voice = mode;
    button.setAttribute('aria-pressed', String(listening));
    button.setAttribute('aria-label', listening ? 'Stop listening' : 'Speak');
    button.title = listening ? 'Stop listening' : 'Speak (Alt+V)';
    button.disabled = mode === 'starting' || mode === 'writing';
    el('voice-live').hidden = mode === 'idle';
    el('voice-text').textContent = text;
    el('voice-stop').hidden = el('voice-discard').hidden = !listening;
  };
  function micProblem(error) {
    if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') return 'No microphone was found. Connect one, then try again.';
    if (error?.name === 'NotReadableError' || error?.name === 'AbortError') return 'Your microphone is being used by another app. Close that app, then try again.';
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'InboxPilot is not allowed to use your microphone. In Windows Settings, open Privacy & security, then Microphone, and turn on access for desktop apps.';
    return 'Your microphone could not be started. Check that it is connected, then try again.';
  }
  const toSound = (pieces, from, to) => {
    const length = pieces.slice(from, to).reduce((sum, piece) => sum + piece.length, 0), out = new Int16Array(length);
    let at = 0;
    for (const piece of pieces.slice(from, to)) for (const value of piece) out[at++] = Math.max(-1, Math.min(1, value)) * 32767;
    return out;
  };
  async function read(sound, final, signal) {
    const response = await fetch(`/api/voice/transcribe?final=${final ? 1 : 0}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-App-Token': token }, body: sound, signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || 'Your words could not be read this time. Try again, or type your question.');
    return result;
  }
  // The box shows what you had typed, then what you have said so far.
  function show(current) {
    const spoken = [...current.done, current.latest].filter(Boolean).join(' '), before = current.before.trimEnd();
    const next = [before, spoken].filter(Boolean).join(' ');
    current.cut = next.length > 500;
    input().value = next.slice(0, 500); input().scrollTop = input().scrollHeight;
  }

  async function start() {
    if (session || sendingNow()) return;
    quiet();
    if (!state) await load();
    if (!state) return;
    if (!state.ready) { openSetup(); return; }
    const current = session = { before: input().value, pieces: [], from: 0, done: [], latest: '', heard: false, floor: 0.004, lastSpeech: 0, readTo: 0, seconds: 0, live: state.live, reading: null, ended: false };
    setMode('starting', 'Starting your microphone…');
    // The engine loads while the microphone starts, so your first words do not wait for it.
    const ready = api('/api/voice/prepare', {}).then(engine => { current.live = current.live && engine.live !== false; }).catch(error => { current.problem = error; });
    try {
      // The recorder is ready before the microphone opens, so the first word is not lost.
      current.context = new AudioContext({ sampleRate: RATE });
      const recorder = Promise.all([current.context.audioWorklet.addModule('/voice-capture.js'), current.context.resume()]);
      recorder.catch(() => {});
      await Promise.race([recorder, new Promise(resolve => setTimeout(resolve, 1500))]);
      current.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      await recorder;
      const source = current.context.createMediaStreamSource(current.stream), node = new AudioWorkletNode(current.context, 'inboxpilot-capture', { numberOfOutputs: 0 });
      node.port.onmessage = event => hear(current, event.data);
      source.connect(node);
      current.stream.getAudioTracks()[0].onended = () => { if (session === current && !current.ended) finish(); };
    } catch (error) { release(current); session = null; setMode('idle'); notify(micProblem(error), true); return; }
    if (session !== current) { release(current); return; }
    setMode('listening', 'Listening… ask, or say what to do.');
    await ready;
    if (current.problem && session === current) { discard(false); notify(friendlyError(current.problem), true); return; }
    if (current.live) follow(current);
  }
  function release(current) {
    current.ended = true;
    for (const track of current.stream?.getTracks() || []) { track.onended = null; track.stop(); }
    current.context?.close().catch(() => {});
  }
  // Each piece of sound: how loud it is, whether someone is speaking, and whether they have stopped.
  function hear(current, piece) {
    if (current.ended) return;
    current.pieces.push(piece); current.seconds += piece.length / RATE;
    const level = Math.sqrt(piece.reduce((sum, value) => sum + value * value, 0) / piece.length);
    current.floor = level < current.floor ? level : Math.min(0.02, current.floor * 1.002 + 0.000002);
    if (level > Math.max(0.01, current.floor * 3)) { current.heard = true; current.lastSpeech = current.seconds; }
    el('voice-level').value = Math.min(100, Math.round(level * 500));
    const quiet = current.seconds - current.lastSpeech;
    if (Math.floor(current.seconds) !== current.shown) { current.shown = Math.floor(current.seconds); el('voice-text').textContent = `${current.heard ? 'Listening…' : 'Listening… ask, or say what to do.'} 0:${String(Math.min(59, current.shown)).padStart(2, '0')}`; }
    if (!current.heard && current.seconds > NOTHING_HEARD) { discard(false); notify('InboxPilot did not hear anything. Check that the right microphone is chosen in Windows sound settings, then try again.', true); return; }
    if (current.heard && quiet > QUIET_STOP || current.seconds > (state?.maxSeconds || 60) - 1) finish();
  }
  // While you speak, reads what was said so far again and again, so the words appear as you go. A long question is kept
  // in parts, split where you paused, so each reading stays quick.
  async function follow(current) {
    while (!current.ended) {
      const to = current.pieces.length, started = current.seconds;
      const partSeconds = toSoundSeconds(current, to), paused = current.seconds - current.lastSpeech > 0.6;
      const newSpeech = current.heard && current.lastSpeech > current.readTo;
      if (!newSpeech || partSeconds < 0.8) { await new Promise(resolve => setTimeout(resolve, 120)); continue; }
      const closing = (partSeconds > PIECE_SECONDS && paused) || partSeconds > PIECE_SECONDS + 9;
      current.controller = new AbortController(); current.readingFrom = started;
      try {
        const result = await (current.reading = read(toSound(current.pieces, current.from, to), closing, current.controller.signal));
        if (session !== current) return;
        current.readTo = started; current.latest = result.text;
        if (closing) { if (result.text) current.done.push(result.text); current.latest = ''; current.from = to; }
        show(current);
      } catch (error) {
        if (current.ended || session !== current) return;
        current.failures = (current.failures || 0) + 1;
        if (current.failures > 2) return; // The finished recording is still read when you stop.
        await new Promise(resolve => setTimeout(resolve, 400));
      } finally { current.reading = null; }
    }
  }
  const toSoundSeconds = (current, to) => current.pieces.slice(current.from, to).reduce((sum, piece) => sum + piece.length, 0) / RATE;

  // Stops listening and reads the rest. Returns whether there is text to ask.
  async function finish({ ask = false } = {}) {
    const current = session;
    if (!current || current.finishing) return current?.finishing;
    return current.finishing = (async () => {
      release(current);
      setMode('writing', 'Writing what you said…');
      let failed = null, note = '';
      try {
        // A reading under way that already covers everything you said is the final one.
        if (current.reading) { if (current.lastSpeech <= current.readingFrom) await current.reading.catch(() => {}); else current.controller?.abort(); }
        const rest = toSound(current.pieces, current.from, current.pieces.length);
        const covered = current.live && current.latest && current.lastSpeech <= current.readTo;
        if (current.heard && !covered && rest.length > RATE * 0.3) { const result = await read(rest, true); current.latest = result.text; note = result.note || ''; }
      } catch (error) { failed = error; }
      if (session !== current) return false;
      show(current); session = null; setMode('idle');
      const said = current.done.length > 0 || !!current.latest;
      if (failed) notify(failed instanceof TypeError ? friendlyError(failed) : failed.message, true);
      else if (!said) notify('InboxPilot did not catch any words. Try again a little closer to the microphone, or type it.', true);
      else if (current.cut) notify('You can say up to 500 characters at a time, so the end was left out. Check the text, then choose Ask.');
      else if (note) notify(note);
      input().focus(); input().setSelectionRange(input().value.length, input().value.length);
      if (said) window.askSpoken?.();
      // What was cut short is not done without a look at it.
      if (said && !failed && !ask && !current.cut && state?.runSpoken) window.askNow?.();
      return said && !failed;
    })();
  }
  function discard(restore = true) {
    const current = session; if (!current) return;
    session = null; current.controller?.abort(); release(current);
    // Only Cancel takes the words back out; anything typed meanwhile always stays.
    if (restore) input().value = current.before;
    setMode('idle');
  }
  // ---------- Reading aloud ----------
  // Only voices that are on this PC: what is read out never leaves it.
  function voiceForReading() {
    const voices = window.speechSynthesis?.getVoices().filter(voice => voice.localService && /^en/i.test(voice.lang)) || [];
    return voices.find(voice => voice.default) || voices.find(voice => voice.lang === navigator.language) || voices[0] || null;
  }
  function quiet() { try { window.speechSynthesis?.cancel(); } catch { /* Nothing is being read. */ } }
  window.refreshVoice = () => load();
  window.quiet = quiet;
  window.readAloud = text => {
    const voice = state?.readAloud && !session ? voiceForReading() : null; if (!voice || !text) return;
    quiet(); const words = new SpeechSynthesisUtterance(String(text).slice(0, 1500)); words.voice = voice; words.lang = voice.lang; window.speechSynthesis.speak(words);
  };
  const sendingNow = () => el('ask-send').disabled;
  function openSetup() { render(); el('voice-setup').showModal(); }

  // For ask-ui.js: Ask or Enter while listening first finishes what you were saying.
  window.voiceInput = { active: () => !!session, finish: () => finish({ ask: true }), stop: () => discard(false) };

  document.addEventListener('DOMContentLoaded', () => {
    if (!el('voice-button')) return;
    el('voice-button').onclick = () => session ? finish() : start();
    el('voice-stop').onclick = () => finish(); el('voice-discard').onclick = () => { discard(); input().focus(); };
    // Typing takes over: what was said so far stays, and you carry on by hand.
    input().addEventListener('input', () => { if (session && !session.finishing) discard(false); });
    document.addEventListener('keydown', event => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyV' && !el('ask-view').hidden && !document.querySelector('dialog[open]')) { event.preventDefault(); if (!el('voice-button').disabled && !el('voice-button').hidden) el('voice-button').click(); }
      else if (event.key === 'Escape' && session && !session.finishing) { event.preventDefault(); discard(); }
      else if (event.key === 'Escape') quiet();
    });
    // Leaving Ask turns the microphone off.
    document.addEventListener('view-shown', event => { if (event.detail !== 'ask') { discard(false); quiet(); } });
    window.addEventListener('pagehide', () => { discard(false); quiet(); });
    // Windows names its voices a moment after the page opens.
    window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (state) render(); });
    el('ask-tab').addEventListener('click', load); el('setup-tab').addEventListener('click', load);
    el('voice-setup-start').onclick = startDownload; el('voice-setup-later').onclick = () => el('voice-setup').close();
    el('voice-download').onclick = startDownload;
    el('voice-cancel').onclick = async () => { state = await api('/api/voice/download/cancel', {}).catch(() => state); wasDownloading = false; render(); };
    el('voice-remove').onclick = async () => {
      if (!await askUser({ title: 'Remove the voice model?', text: `This frees ${megabytes(state.bytes)} on your PC. To use voice here again, InboxPilot downloads it again.`, yes: 'Remove', danger: true })) return;
      try { state = await api('/api/voice/remove', {}); render(); notify('Voice model removed.'); } catch (error) { notify(friendlyError(error), true); }
    };
    el('voice-place-local').onchange = async () => { if (await save({ provider: 'local' })) notify('Your speech is now turned into text on this PC.'); };
    const chooseGroq = async () => {
      if (!el('voice-place-groq').checked) return;
      if (!el('voice-groq-consent').checked) { notify('Tick “Send my recordings to Groq” to use it.'); return; }
      if (await save({ provider: 'groq', groqConsent: true })) notify('Groq now turns your speech into text.');
    };
    el('voice-place-groq').onchange = chooseGroq;
    el('voice-groq-consent').onchange = () => el('voice-groq-consent').checked ? chooseGroq() : state?.provider === 'groq' ? save({ provider: 'local' }) : undefined;
    el('voice-graphics').onchange = event => save({ graphics: event.target.checked });
    el('voice-auto').onchange = event => save({ runSpoken: event.target.checked });
    el('voice-read').onchange = event => { if (!event.target.checked) quiet(); save({ readAloud: event.target.checked }); };
    setMode('idle');
  });
  document.addEventListener('session-ready', load);
})();
