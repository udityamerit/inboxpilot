// Light, dark, or the same as Windows. It runs before the page is drawn, from a copy of the choice kept in this window, so
// the page never flashes in the other theme. The choice itself is one of InboxPilot's settings (automation-ui.js).
(() => {
  const KEY = 'inboxpilot-theme', dark = matchMedia('(prefers-color-scheme: dark)'), THEMES = ['light', 'dark', 'system'];
  let chosen = 'light';
  try { const kept = localStorage.getItem(KEY); if (THEMES.includes(kept)) chosen = kept; } catch { /* Light it is. */ }
  const show = () => {
    const now = chosen === 'system' ? dark.matches ? 'dark' : 'light' : chosen;
    document.documentElement.dataset.theme = now;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', now === 'dark' ? '#111A1F' : '#173F50');
    // The desktop app gives its title bar and its start screen the same theme.
    window.chrome?.webview?.postMessage(`theme:${now}`);
  };
  dark.addEventListener('change', show);
  window.appTheme = { get chosen() { return chosen; }, set(theme) {
    if (!THEMES.includes(theme) || theme === chosen) return;
    chosen = theme; try { localStorage.setItem(KEY, theme); } catch { /* It holds until this window closes. */ }
    show();
  } };
  show();
})();
