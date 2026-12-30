// Fills in the latest release's download links. Without this script, or when GitHub cannot be reached,
// every link still leads to the latest release page.
// GitHub's API allows 60 requests an hour per network address, which a campus or office network can use up, so
// latest.json, written when the page is deployed (.github/workflows/pages.yml), is the fallback.
const REPO = 'udityamerit/inboxpilot-releases';
const DOWNLOADS = `https://github.com/${REPO}/releases/download/`;

const $ = id => document.getElementById(id);
const sizeText = bytes => `${Math.round(bytes / 1048576)} MB`;
// Only direct download links of this repository's releases are used.
const ownAsset = asset => asset && typeof asset.browser_download_url === 'string' && asset.browser_download_url.startsWith(DOWNLOADS);

async function latestRelease() {
  for (const url of [`https://api.github.com/repos/${REPO}/releases/latest`, 'latest.json']) {
    try {
      const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
      if (!response.ok) continue;
      const release = await response.json();
      if (release && Array.isArray(release.assets)) return release;
    } catch {
      // Try the next source.
    }
  }
  return null;
}

async function showLatestRelease() {
  try {
    const release = await latestRelease();
    if (!release) return;
    const assets = release.assets.filter(ownAsset);
    const find = suffix => assets.find(asset => asset.name.endsWith(suffix));
    const version = String(release.tag_name || '').replace(/^v/, '');
    const setup = find('-windows-x64-setup.exe');
    const zip = find('-windows-x64.zip');
    const main = setup || zip;
    if (!main) return;

    $('download').href = main.browser_download_url;
    if (!setup) $('download-label').textContent = 'Download for Windows (ZIP)';
    $('download-meta').textContent = [/^\d+\.\d+\.\d+/.test(version) ? `Version ${version}` : '', sizeText(main.size), 'Windows 10 and 11, 64-bit'].filter(Boolean).join(' · ');
    const checksum = assets.find(asset => asset.name === `${main.name}.sha256`);
    if (checksum) $('checksum').href = checksum.browser_download_url;
    $('hash-command').textContent = `Get-FileHash .\\${main.name}`;
    if (zip) $('portable').href = zip.browser_download_url;
  } catch {
    // Offline, blocked or rate-limited: the links to the release page stay.
  }
}

// inboxpilot:// opens the installed app. Browsers stay silent when no app handles it, so a hint follows
// when the page still has the focus a moment later.
function watchOpenButton() {
  let left = false;
  window.addEventListener('blur', () => { left = true; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) left = true; });
  $('open-app').addEventListener('click', () => {
    left = false;
    $('open-hint').hidden = true;
    setTimeout(() => { if (!left && document.hasFocus()) $('open-hint').hidden = false; }, 2500);
  });
}

// On a narrow screen the menu lies over the page. It closes once a link is chosen, and when the window becomes wide
// enough to show every link.
function closeMenu() {
  const menu = $('menu');
  const close = () => { if (menu.matches(':popover-open')) menu.hidePopover(); };
  menu.addEventListener('click', event => { if (event.target.closest('a')) close(); });
  window.matchMedia('(max-width: 900px)').addEventListener('change', close);
}

// The introduction at the top plays its scenes in turn. data-scene picks the scene and starts its animations in
// style.css; the bar under the current button tells when it is over. With reduced motion nothing moves by itself, and
// the buttons still show each scene.
function playIntro() {
  const intro = $('intro'), controls = $('intro-controls'), toggle = $('intro-toggle');
  const steps = [...controls.querySelectorAll('[data-go]')];
  let paused = false, onScreen = true;
  const update = () => intro.classList.toggle('is-paused', paused || !onScreen);
  const show = scene => {
    // Taking the scene away for a moment restarts its animations, also when it was already the one shown.
    delete intro.dataset.scene;
    for (const step of steps) step.removeAttribute('aria-current');
    void intro.offsetWidth;
    intro.dataset.scene = scene;
    steps[scene].setAttribute('aria-current', 'step');
  };
  controls.addEventListener('animationend', event => {
    if (event.animationName === 'intro-progress') show((Number(intro.dataset.scene) + 1) % steps.length);
  });
  for (const step of steps) step.addEventListener('click', () => {
    // While paused, a chosen scene is shown complete instead of waiting at its first frame.
    intro.classList.toggle('is-still', paused);
    show(Number(step.dataset.go));
  });
  toggle.addEventListener('click', () => {
    paused = !paused;
    toggle.textContent = paused ? 'Play' : 'Pause';
    if (!paused && intro.classList.contains('is-still')) {
      intro.classList.remove('is-still');
      show(Number(intro.dataset.scene));
    }
    update();
  });
  new IntersectionObserver(entries => { onScreen = entries.at(-1).isIntersecting; update(); }).observe(intro);
  controls.hidden = false;
  show(0);
}

// The demo video. It is loaded only when someone plays it. A part next to it, or a link with data-demo elsewhere on the
// page, starts it at that moment, and the part being played is marked.
function playDemo() {
  const player = $('demo-player'), video = $('demo-video'), cover = $('demo-play'), parts = $('demo-parts');
  const steps = [...parts.querySelectorAll('[data-at]')];
  const start = at => {
    // Before the video has loaded there is no moment to go to yet.
    if (video.readyState) video.currentTime = at;
    else video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
    video.play().catch(() => { video.controls = true; cover.hidden = true; });
  };
  const mark = () => {
    const current = steps.findLast(step => Number(step.dataset.at) <= video.currentTime + .05);
    for (const step of steps) if (step === current) step.setAttribute('aria-current', 'true'); else step.removeAttribute('aria-current');
  };
  video.addEventListener('play', () => {
    const focused = document.activeElement === cover;
    video.controls = true;
    cover.hidden = true;
    if (focused) video.focus({ preventScroll: true });
    mark();
  });
  video.addEventListener('timeupdate', () => { if (cover.hidden) mark(); });
  cover.addEventListener('click', () => start(0));
  for (const step of steps) step.addEventListener('click', () => {
    start(Number(step.dataset.at));
    // On a narrow screen the parts are below the video.
    player.scrollIntoView({ block: 'nearest' });
  });
  for (const link of document.querySelectorAll('a[data-demo]')) link.addEventListener('click', () => start(Number(link.dataset.demo)));
  video.controls = false;
  cover.hidden = false;
  parts.hidden = false;
}

if (!/Windows/i.test(navigator.userAgent)) $('platform-note').hidden = false;
watchOpenButton();
playIntro();
playDemo();
showLatestRelease();
if ('popover' in HTMLElement.prototype) closeMenu();
