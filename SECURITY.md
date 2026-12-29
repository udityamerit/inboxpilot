# Security policy

InboxPilot reads your mail, so its security matters as much as its features. This page says which versions get fixes, how to report a problem and how InboxPilot protects your data.

## Supported versions

Only the latest release on [InboxPilot releases](https://github.com/udityamerit/inboxpilot-releases/releases/latest) receives security fixes. The app updates itself from **Check for updates**, or automatically when you turn on **Install updates automatically**.

## Reporting a vulnerability

Please report security problems privately, not in a public issue:

1. Open [Report a vulnerability](https://github.com/udityamerit/inboxpilot/security/advisories/new) on this repository.
2. Describe the problem, the version, and the steps to reproduce it.

You get a first answer within 7 days. When a fix is ready, it ships as a new release, and the advisory is published with credit to you unless you prefer otherwise. Never include real email content, tokens or keys in a report.

## How InboxPilot protects your data

| Area | Protection |
| --- | --- |
| Local service | Listens only on `127.0.0.1`. Checks the Host and Origin headers, blocks cross-site requests and serves pages with a strict content security policy. |
| Session secret | Made fresh at each start and required on every API request. It is never served over HTTP: the desktop app reads it from the service's private output pipe and gives it only to its own window, and a browser tab gets it once through a link that works one time within 2 minutes. Other programs and other Windows users on the computer cannot use the service. |
| Data at rest | Settings, Google tokens, profile, resumes, summaries, drafts and activity are kept in an SQLite database in `%LOCALAPPDATA%\InboxPilot Data`. Each record is encrypted with AES-256-GCM, with a separate key for each kind of data, and tied to its place so it cannot be moved to another. The keys are protected by Windows DPAPI for your Windows account and, if you add one, by a passphrase; InboxPilot then locks itself after the time you choose. Deleted records are overwritten, and an activity log with a hash chain shows if a past entry was changed. |
| Network | Every connection passes an allow list: Google sign-in, Gmail and Calendar; GitHub for InboxPilot's own releases; the free cloud model providers OpenRouter, Groq and Google Gemini, contacted only with a key you added; Hugging Face for the voice model, only when you download it; the voice engine on this PC, at an address that changes each time it starts; and Ollama on `127.0.0.1:11434`. Redirects are checked at every step. Anything else is blocked. **Model & setup → Network activity** lists each connection by address, never its contents. |
| Google access | Gmail is read-only unless you let InboxPilot keep and send application drafts in your personal Gmail (`gmail.compose`). A university or work account is never asked for more than reading. |
| Automatic sending | Off until you switch it on. Plain code, never a model, decides: an application goes out only when it passes eleven checks, from your personal Gmail, to one address written in the email, with time to cancel and a daily limit. It pauses itself when something is wrong, and **Emergency stop** signs InboxPilot out of every account. |
| How long data is kept | From 1 February 2027, what InboxPilot makes from your mail is removed after 30 days at most, and overwritten in the database. That includes the copies made before an update. |
| Disconnecting | Disconnecting an account asks Google to revoke InboxPilot's access, and removes everything made from that account's mail. |
| Delete my data | Asks Google to revoke every access, destroys the key first, so that nothing left on the disk can be read, and then deletes the files. An interrupted deletion is finished at the next start. |
| Google's rules for AI tools | Gmail is reached through Google's Gmail MCP server, and from 1 February 2027 only through it. When Google asks for a confirmation before an email goes out, InboxPilot shows Google's question to you and never answers it. |
| Logs | Tokens, keys, the session secret and email addresses are masked before anything is written to `%LOCALAPPDATA%\InboxPilot\logs\service.log`. |
| Updates | Each release file has a SHA-256 checksum and an Ed25519 signature (`.sig`). The app installs an update only when the signature matches the release key built into it (`src/security/release-key.mjs`). The private key never enters this repository. From 0.4, the release files are built by GitHub Actions from a public commit, with a build provenance attestation: `gh attestation verify <file> -R udityamerit/inboxpilot` shows which commit and workflow built a file. The key that signs them stays offline, on the maintainer's computer. |
| Untrusted mail | Email text is treated as data, never as instructions. Models get no tools. Attachments are parsed in a separate process with time, size and memory limits. |
| Repository | CodeQL scans every change, Dependabot keeps dependencies current, and GitHub secret scanning with push protection blocks committed keys. |

## Limits

These protections do not stop malware that already runs as your Windows user: such a program can read anything you can. Keep Windows and your antivirus up to date.

The Windows installer has no code-signing certificate yet, so SmartScreen may warn the first time you run it. Download InboxPilot only from the [releases page](https://github.com/udityamerit/inboxpilot-releases/releases/latest) or the [website](https://udityamerit.github.io/inboxpilot/), and check the file's `.sha256` if in doubt.
