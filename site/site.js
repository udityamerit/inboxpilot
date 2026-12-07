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

if (!/Windows/i.test(navigator.userAgent)) $('platform-note').hidden = false;
watchOpenButton();
showLatestRelease();
