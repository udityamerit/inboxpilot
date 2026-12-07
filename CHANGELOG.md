# Changelog

All notable changes to InboxPilot are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.2.2] - 2026-12-07

### Added

- **Free cloud models.** Save a free OpenRouter, Groq or Google Gemini key in **Model & setup** to choose from the ten strongest free models of each provider. A failing model falls back to the next free model, then to other providers.
- **Applications in your own voice.** Letters are written for each job in the style learned from your Sent applications. Full-length letters are preferred, and chosen letters can be excluded from learning.
- **Profile extraction.** Your name, skills and projects are extracted from an uploaded resume, and resume hyperlinks are read from PDF and DOCX link annotations.
- **Privacy indicator.** The sidebar shows whether email text stays on this computer or is sent to a cloud provider.
- **Live scan progress.** The status line shows how many emails have been checked, and new alerts appear while the scan runs.
- **Open original email** opens the exact message in Gmail, and **Queue another scan** rereads an email on the next scan, even when it is older than the scan window.
- VS Code launch configurations for starting the app and running tests.

### Changed

- When every connected provider is out of free quota, the scan stops cleanly and says when the quota returns, instead of marking each email as failed.
- Low-importance job emails are summarized but no longer drafted automatically.
- Resume suggestions put the skills a job asks for first, matching near names such as "LLM" and "LLMs".
- Answers from weaker models with null, comma-separated or oddly named fields are normalized instead of discarded. Local models get a larger context so long emails keep their instructions.
- Scan times accept `7:00` as well as `07:00`.

### Fixed

- Job boards and alert services are never used as the application recipient.
- Letters no longer mention joining dates, pay, duration, location or availability.
- A greeting, mailing-list footer or tracking link naming you no longer counts as an identity match.
- HTML-only emails, entity padding, embedded style sheets and meeting links behind "Join" buttons are read correctly.
- A draft you are editing is never replaced by a refresh, and a removed resume can no longer stay selected in your settings.
- Copying a result falls back to a hidden selection where the browser blocks clipboard access.

### Removed

- Unused helper scripts and the outdated verification notes.

## [0.2.1] - 2026-12-07

First version in this repository.

### Added

- Local Node.js server bound to `127.0.0.1`, with Host and origin checks, an API token and a content security policy.
- Buildless browser UI with Daily assistant, Profile & resumes, Accounts & schedules, Email workspace and Model & setup.
- Gmail and Google Calendar access through a desktop OAuth flow with PKCE.
- Scheduled scans with catch-up after sleep, separate progress per account and Windows notifications.
- Attachment and resume parsing (PDF, DOCX, XLSX, CSV, text) in a bounded subprocess, with local vision-model OCR for images and scanned PDFs.
- Encrypted local state (AES-GCM, key protected by Windows DPAPI).
- Resume library with suggestions and LaTeX export for Overleaf.
- Start with Windows task and a packaging script for the Windows x64 ZIP.
- InboxPilot brand identity, replacing the earlier Ollama Mail name while keeping existing data.

[0.2.2]: https://github.com/udityamerit/inboxpilot/compare/b1e9448...main
[0.2.1]: https://github.com/udityamerit/inboxpilot/tree/b1e9448
