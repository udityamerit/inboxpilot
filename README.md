# InboxPilot — Windows automation preview 0.2.1

A local Gmail assistant for students, employees and job seekers. Ollama is the runtime; Llama is one model family. The app discovers installed local text models across families, including Qwen, Gemma, Llama and Mistral. No cloud model fallback is used.

## Start on Windows

1. Extract the entire Windows x64 ZIP to a permanent folder. Double-click **Start InboxPilot.cmd**. Node.js and document parsers are bundled; no npm install is needed.
2. Open `http://127.0.0.1:3210`. Keep the launcher running. Closing the browser does not stop scans.
3. In **Model & setup**, select and test an installed text model. The app detects Ollama and attempts to start it when installed but stopped. If missing, install it through the official **Get Ollama** link. Downloads start only when requested; existing model files are reused.
4. In **Profile & resumes**, upload your resume, review its extracted text and approve the file. Extract your profile or enter your name, email, student/employee ID, skills, projects and interests. Check the facts and save.
5. In **Accounts & schedules**, configure Google access and connect Gmail, as described below.
6. Choose scan times, time zone, model, search scope and permissions. Save the schedule. Use **Scan now** for the first run.
7. Choose **Start with Windows** to register a task for your Windows sign-in. Keep the installation in the same folder; disable startup before moving it and enable it again afterward.

Scans run while Windows is awake and the local service is running. They cannot run while the computer is off. On resume, missed same-day scan slots are combined into a catch-up scan. New and recently changed mail is fetched with overlap and deduplicated. Each scan processes up to 50 messages; remaining pages continue on later ticks. Initial lookback is configurable from 1 to 90 days. This preview does not import unlimited historical mail or chat services.

Use 24-hour times: **00:00 means midnight; 12:00 means noon**. Multiple Gmail accounts retain separate scan progress and drafts. Leave the Gmail search scope empty to include mail outside the inbox (Spam and Trash remain excluded).

## Connect Gmail

For this development preview, use your own Google Cloud project:

1. Enable Gmail API and, if wanted, Google Calendar API.
2. Configure the OAuth consent screen and add your account as a test user when using testing mode.
3. Create an OAuth client of type **Desktop app**. Enter its client ID and client secret in the app's Google app setup panel. Do not paste credentials into a public issue or chat.
4. Choose whether to grant Calendar creation and email sending, then connect an account. Complete Google's consent screen and return to **Refresh accounts**.

The desktop flow uses a temporary loopback callback, state and PKCE. Tokens are stored encrypted for the Windows account. A revoked or expired grant requires reconnecting. Public distribution still needs maintained OAuth configuration and any applicable Google verification; this ZIP is not a certified public release. See [Google's desktop OAuth documentation](https://developers.google.com/identity/protocols/oauth2/native-app).

## Daily assistant

- Classifies jobs, interviews, tests, shortlists, webinars and general messages using your confirmed profile. Importance is an estimate; open the source email to verify consequential details.
- Reads text PDFs, DOCX, XLSX, CSV and plain text attachments. Finds exact student/employee IDs and email addresses; name-only matches are marked possible.
- Reads PNG/JPEG and scanned PDFs with an installed local vision model. OCR results are possible matches, not verified identity matches. Scanned PDF OCR covers at most the first three pages.
- Shows Windows notifications for important messages and reminders before explicit events. Focus Assist, notification settings and a sleeping computer can affect delivery.
- Can add Calendar events after permission. Automatic dates require a supported UTC calendar invitation or explicit ISO timestamps with offsets. Ambiguous dates, recurring invitations, time-zone-only invitations and cancellations need review.
- Prepares recruiter application drafts when the source requests an application/resume. Review the account, recipient, message and attachment before **Approve & send now**.
- Optional automatic sending requires exact recruiter addresses, an approved resume, a confirmed profile and your approved template. It uses that template rather than unreviewed generated prose. Changed rules or files invalidate prior approval. Uncertain Gmail sends are held for Sent-mail reconciliation, never blindly retried.

Model quality varies. Run the readiness test for your model. All local completion models are selectable; embedding-only and cloud-backed entries are visibly excluded. Memory guidance is an estimate. Models do not receive shell, filesystem or sending tools; application code enforces actions separately.

## Resume library and Overleaf

The library holds multiple PDF, DOCX, TXT or LaTeX files: 8 MB per file and 100 MB total raw-file allowance. Parsed text, base64 encoding, summaries and encryption add disk overhead. New files start unapproved. Suggestions highlight verified skills and preserve original content; they do not invent credentials or promise a higher selection rate.

Approve a suggestion to export LaTeX, or choose **Keep existing resume**. The current approved resume remains in use until a new compiled PDF is imported, reviewed, approved and selected in your application rules.

**Direct Overleaf browser editing is not implemented.** Save an authorized project link, download approved LaTeX, import it into Overleaf, compile and review the PDF, then upload that PDF. The app does not read your Chrome login session or modify an Overleaf account. See [Overleaf project downloads](https://docs.overleaf.com/managing-projects-and-files/downloading-a-project).

## Local data and limits

Settings, OAuth tokens, profiles, resumes, summaries, drafts and activity remain encrypted in `%APPDATA%\OllamaMail` for compatibility with the previous name. The InboxPilot rename preserves your existing data. AES-GCM protects state; Windows DPAPI protects its key. This directory is tied to your Windows account and is not a portable backup. Keep its files together. Deleting it removes local data and requires reconnecting accounts; it does not delete Gmail messages or exported resumes.

The InboxPilot logo, favicon and brand guidelines are included in `public/` and `docs/brand.md`. If you previously enabled Windows startup, disable it in the old app before switching installation folders, then enable it in InboxPilot. The new startup registration replaces the legacy task.

The server binds only to loopback with Host/origin checks, an API token, no-store responses and a content security policy. This does not protect against malware running as your Windows user. Google receives authorized Gmail/Calendar operations; analysis uses local Ollama. Exports, browser/OS storage and Ollama have their own storage behavior.

Attachment processing is bounded to six files per message, 8 MB per file, 120,000 extracted characters and spreadsheet row/column limits. Failed/truncated parsing is shown for review. Parser processes have a timeout and bounded JavaScript heap; they are not an operating-system sandbox. Password-protected or unsupported files need a supported text export. Do not treat the assistant as proof every row/page was examined.

The package is unsigned Windows x64 software, not a signed installer. Clean-machine certification, automatic updating, direct Overleaf automation, other mail providers and Bedrock are pending. Real Google consent, sending and Calendar insertion require live acceptance testing with an authorized account.

## Development

Requires Windows and Node.js 22+:

```powershell
npm ci
npm start
npm test
npm run check
npm run test:automation
```

`test:automation` uses synthetic mail, real local Ollama and a simulated Google adapter; it sends no real emails. `test:live` checks the manual workspace against a running app. Set `MODEL` to select a model. See `docs/verification.md` for observed results and untested areas.

The UI is buildless. `ollama.mjs` handles models; `automation.mjs` handles scans/rules; `google.mjs` handles OAuth/Gmail/Calendar; `store.mjs` encrypts persistence; `documents.mjs` runs parser subprocesses. The provider contract is `generate({model,messages,schema,signal})`; a future explicit Bedrock adapter can implement it. Bedrock is not connected.

Package with `scripts/package-windows.ps1 -NodeLicense <exact-runtime-license-file>`. It bundles Node, code and parser dependencies, but excludes user data, test fixtures and model weights. Third-party licenses accompany the runtime/dependencies.
