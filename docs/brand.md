# InboxPilot identity

InboxPilot helps students, employees and job seekers turn email into a clear next step. The identity combines an inbox tray with a folded navigation arrow, connecting incoming information with forward action.

- Navy `#173F50`: primary mark and wordmark.
- Teal `#2C8C83`: folded arrow detail.
- Mint `#B8E4DC`: arrow face.
- White `#FFFFFF` and mist `#F3F6F8`: supporting surfaces.
- Wordmark: Segoe UI Semibold, with tightened spacing. Distributed logos use outlined letterforms, so they do not require a font download.

Use the horizontal logo on light backgrounds and the white-wordmark version on dark backgrounds. The compact icon is for favicons and app tiles. Keep clear space of at least one quarter of the icon width. Minimum icon size: 24 px; minimum horizontal logo width: 140 px. Do not stretch, rotate, add shadows or recolor individual letters. The brand is written **InboxPilot**, with capital I and P and no space.

Tagline: **Your inbox. A clear next step.**

`public/logo.svg`, `public/logo-dark.svg` and `public/icon.svg` are production assets. `scripts/build-brand.mjs` recreates vector masters and transparent PNG exports in `output/branding/inboxpilot` beside the source project. The original master references Segoe UI Semibold; the distributed SVGs contain paths. The design extends the app's native vector system; no generated raster artwork or external network assets are required.

## Compatibility during the rename

Existing `%APPDATA%\OllamaMail` data, the previous model-preference key and stable sent-message IDs are retained so the rename does not orphan resumes, settings or uncertain-send reconciliation. `INBOXPILOT_DATA_DIR` is now the preferred environment override; `OLLAMA_MAIL_DATA_DIR` continues to work. Windows startup is named InboxPilot when enabled again, replacing the prior Ollama Mail startup task.
