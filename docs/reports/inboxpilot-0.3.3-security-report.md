# InboxPilot 0.3.3: security and production report

Phase report for the first step of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md): **Security and production**. It explains what changed, how each part works inside the app, how it was tested and what remains open.

## 1. Summary

0.3.3 closes the security findings S1, S2, S3, S8 and S9 from the plan's review (section 7.2) and makes the app meet the production standard: nothing in it is a test, a sample or a preview. It also ships the self-installing updates built for 0.3.2, which was never published.

| Area | Before (0.3.2) | Now (0.3.3) |
| --- | --- | --- |
| Session secret | Any program on the PC could read it from `/api/session` | Never served over HTTP. The desktop window gets it on a private pipe; a browser tab gets it once through a one-time link |
| Network | Each module called the internet directly | One gate with an allow list. Every connection is listed in **Network activity** |
| Disconnecting Gmail | Tokens deleted on the PC only | Tokens revoked at Google too |
| Logs | Could contain anything a module printed | Tokens, keys, the session secret and email addresses are masked |
| Updates | Checked with a SHA-256 checksum | Also need InboxPilot's Ed25519 release signature |
| Repository | Tests run by hand | `SECURITY.md`, CodeQL, Dependabot, a Windows test workflow, secret scanning with push protection |
| Product | "Try a sample email", preview labels | Removed. The sidebar shows the version |

## 2. How InboxPilot runs

InboxPilot has three parts on your PC. **InboxPilot.exe** is a small Windows program (C#, WinForms) that draws the window with Microsoft Edge WebView2. It starts the **local service**, a Node.js program that does all the work: Gmail, models, scans, drafts and updates. The **page** shown in the window is plain HTML and JavaScript; it asks the service for everything through `http://127.0.0.1:3210/api/...`.

```mermaid
flowchart LR
  exe["InboxPilot.exe<br/>window (WebView2)"] -->|starts it, private pipe| svc["Local service<br/>Node.js on 127.0.0.1"]
  exe -->|shows| page["The page<br/>HTML and JavaScript"]
  page -->|/api + session secret| svc
  svc --> store[("Encrypted store<br/>AES-256-GCM, DPAPI key")]
  svc --> gate{{"Network gate<br/>allow list"}}
  gate --> google["Google: sign-in, Gmail, Calendar"]
  gate --> github["GitHub: InboxPilot releases"]
  gate --> cloud["Cloud models: only with your key"]
  gate --> ollama["Ollama on 127.0.0.1:11434"]
  gate -. blocked .-> other["Any other address"]
```

The service keeps its data in an **encrypted store** (`%APPDATA%\OllamaMail\state.enc`, AES-256-GCM, with its key protected by Windows DPAPI for your account). Since 0.3.3, everything the service sends to the internet passes the **network gate**.

## 3. The private session

### The problem (S1)

The local service listens only on `127.0.0.1`, so other computers cannot reach it. But every program on your own PC can, including programs run by **another Windows user** on a shared PC. Until 0.3.2 the page fetched the session secret from `/api/session`, and any such program could do the same, then read your drafts or send mail as you.

### How it works now

The service creates a new 256-bit secret each time it starts (`src/security/session.mjs`). Every API request must carry it in the `X-App-Token` header, and the service compares it in constant time. The secret never appears in any HTTP response except one: the exchange of a one-time link.

```mermaid
flowchart LR
  subgraph desktop["Desktop window"]
    s1["Service starts:<br/>new 256-bit secret"] -->|private pipe| e1["InboxPilot.exe"] -->|injects, read-only| w1["Its window"] -->|X-App-Token| a1["API"]
  end
  subgraph browser["Browser tab"]
    l2["One-time link<br/>#claim=code, 2 min, once"] --> t2["Browser tab"] -->|POST /api/session/claim| c2["Secret, once"] --> ss2[("sessionStorage<br/>this tab only")]
  end
  subgraph second["Second start"]
    j3[("service.json<br/>secret, DPAPI")] --> n3["New start"] --> d3["Desktop: passes it to its window"]
    n3 --> t3["Terminal: asks for a new link"]
  end
```

- **Desktop window.** InboxPilot.exe starts the service with private input and output pipes that only it can read. The service writes `session:<secret>` on its output once. InboxPilot.exe keeps the line out of its log and adds a small script to its own window that sets `window.inboxpilotSession` (read-only, and only on InboxPilot's own address). The page reads it at start.
- **Browser tab.** For `npm start`, or **Open in browser** when WebView2 is missing, the service makes a link like `http://127.0.0.1:3210/#claim=<code>`. The code works **once**, within **2 minutes**; at most 20 can be open. The page sends it to `POST /api/session/claim`, gets the secret back and keeps it in `sessionStorage`, which belongs to that tab only and is gone when the tab closes. The page removes the code from the address bar straight away.
- **Second start.** If InboxPilot is started while its service already runs, the new process must find the secret without asking over HTTP. The service writes it into `service.json`, encrypted with DPAPI for your Windows account, so only you can read it. A desktop start passes it to its window; a terminal start asks the running service for a new one-time link.

**If something goes wrong:** a used or expired link shows "This InboxPilot link has expired or was already used." A tab that is already connected stays connected. A request without the right secret gets HTTP 401, and the page shows **Not connected** with what to do next.

## 4. Network gate and Network activity

### The problem (S8)

Each module called `fetch` itself, so nothing guaranteed where data could go, and the Google token request followed redirects to any address.

### How it works now

At start, the service replaces Node's global `fetch` with the gate (`src/security/egress.mjs`). Every module and dependency goes through it, without code changes.

```mermaid
flowchart LR
  m["A module calls fetch"] --> q{"Allowed address?"}
  q -- no --> b["Blocked: EGRESS_BLOCKED, listed"]
  q -- yes --> s["Send and record<br/>no query, no body"] --> r{"Redirect?"}
  r -- "yes, at most 5" --> n["Next address<br/>credentials dropped if the site changes"] --> q
  r -- no --> a["Answer to the module"]
```

| Service | Addresses allowed | Why |
| --- | --- | --- |
| Google sign-in | `oauth2.googleapis.com` | Connects accounts, refreshes and revokes tokens |
| Gmail | `gmail.googleapis.com` | Reads mail; sends only what you approve |
| Google Calendar | `www.googleapis.com/calendar/` | Adds events you approve |
| Updates | InboxPilot's releases on `api.github.com` and `github.com`, and GitHub's download servers | Checks for and downloads new versions |
| OpenRouter, Groq, Google Gemini | Their API addresses | Free cloud models, contacted only with a key you added |
| Ollama | `http://127.0.0.1:11434` only | Your local model |

- Only `https` is allowed, except Ollama on this computer.
- **Redirects are checked at every hop.** The gate follows them itself (at most 5), checks each new address against the list and drops `Authorization` and `Cookie` headers when the site changes.
- A blocked request fails before anything leaves the PC, with the error `EGRESS_BLOCKED`.
- **Network activity** (in **Model & setup**) shows the last 150 connections: time, service, method, host, path, result and duration. It never shows query strings, headers or bodies, so searches, tokens and mail text cannot appear there.

## 5. Disconnect means disconnect (S2)

When you remove an account, the service first sends its refresh token to Google's revoke endpoint, then deletes the account, its tokens, summaries and drafts from the store.

- Google answers OK, or says the token was already invalid: the app reports that Google cancelled the access.
- Google cannot be reached: the account is still removed on the PC, and the app tells you to remove InboxPilot at `myaccount.google.com/permissions`.

## 6. Clean logs (S9)

The desktop app writes the service's output to `%LOCALAPPDATA%\InboxPilot\logs\service.log`, so anything printed could stay on disk. `src/security/redact.mjs` wraps `console.log`, `info`, `warn` and `error` as soon as the service starts, and masks:

| What | Example after masking |
| --- | --- |
| Bearer tokens, Google access and refresh tokens | `Bearer [hidden]` |
| Google client secrets and API keys, cloud keys, GitHub tokens | `[hidden]` |
| 64-character secrets, such as the session secret | `[hidden]` |
| Secrets in addresses (`code=`, `token=`, `key=`, `claim=` and similar) and in JSON fields | `code=[hidden]` |
| Email addresses | `a***@example.com` (the domain stays, so accounts can be told apart) |

The session line and the one-time link for a terminal are written directly to the output, not through `console`, so redaction cannot break them and InboxPilot.exe never logs the session line.

## 7. Signed updates (S3)

A checksum proves a file arrived intact, but not who made it: whoever could change the release page could change both. 0.3.3 adds a signature that only the holder of InboxPilot's private release key can make.

```mermaid
flowchart LR
  subgraph build["When a release is built"]
    f["Installer and ZIP"] --> h["SHA-256"] --> sg["Sign with Ed25519<br/>private key, never in Git"] --> rp[("Release page<br/>file, .sha256, .sig")]
  end
  subgraph update["When the app updates"]
    v["New version?"] --> g["Get .sha256 and .sig"] --> c{"Signature valid?<br/>built-in public key"}
    c -- no --> x["Not installed, the app says why"]
    c -- yes --> d["Download, hash must match"] --> i["Install and reopen"]
  end
```

- **Signing.** `scripts/sign-release.mjs` signs the text `InboxPilot release v1`, the file name and its SHA-256 with an **Ed25519** key, and writes `<file>.sig` next to it. The private key is stored outside the repository, encrypted with DPAPI for the maintainer's Windows account. The build script signs both release files and stops if signing fails.
- **Checking.** The app contains the public key (`src/security/release-key.mjs`). Before it downloads an update, it fetches the `.sha256` and the `.sig`, and checks the signature. A missing or wrong signature stops the update with "This update is not signed with InboxPilot's release key". After the download, the file's hash must match the signed hash.
- **Changing the key later** needs one release signed with the old key that carries the new public key.

## 8. Repository protections

- **SECURITY.md** explains how to report a problem privately (GitHub private vulnerability reporting) and lists every protection.
- **CodeQL** scans the JavaScript, the C# desktop app and the workflows on every change and weekly.
- **Dependabot** proposes updates for npm packages and GitHub Actions weekly.
- **Tests workflow** runs the checks and all tests on Windows with Node 22 and 24, and fails if a secret file (`.env`, `.dpapi`, `state.enc`, `service.json`, client secrets) is ever committed.
- **Secret scanning with push protection** blocks pushes that contain keys or tokens.

## 9. Production cleanup

- Removed **Try a sample email** and the "Automation preview" and "Developer preview" labels. The sidebar shows the version.
- The model check says whether a model is accurate enough, without mentioning a sample.
- The steps to connect Gmail (with your Google app published, not in Testing) are the same in the app, the website, the README, the releases page and the release notes.
- The website, README and releases page describe the new security features.

## 10. Tests and verification

**Automated: 138 tests pass.** New in this phase:
- `test/security.test.mjs`: the session secret and one-time links; the allow list, blocked requests, recorded activity without queries, and redirects with credential stripping; redaction of logs and errors; revoking at Google online and offline.
- `test/server.test.mjs`: the secret is never served, links work once, Network activity.
- `test/instance.test.mjs`: a second start finds the secret and asks for a link.
- `test/updates.test.mjs`: updates with a missing, wrong or foreign signature are refused; a correctly signed update installs.

**Verified in the running app**, on development copies with their own data folders. The installed app and its data were not touched.

| Check | Result |
| --- | --- |
| Built the 0.3.3 installer and portable ZIP; C# desktop app compiled | Pass |
| Both release files signed; signatures verified against the built-in key; a changed hash is rejected | Pass |
| Desktop window receives the secret, read-only, and loads connected | Pass |
| `/api/session` returns no secret; requests without or with a wrong secret get 401 | Pass |
| Browser: one-time link connects a tab and disappears from the address bar | Pass |
| A used link in a new tab shows the expired message; in a connected tab, the tab stays connected | Pass |
| A fresh link pasted into an open tab connects it | Pass (fixed during verification) |
| Second start in desktop mode attaches to the running service with the same secret | Pass |
| Second start from a terminal prints a one-time link that works once | Pass |
| **Open in browser** request from the desktop app returns a working link | Pass (request replayed with the same .NET class) |
| Network activity lists Ollama, Updates (with each redirect) and Google connections | Pass |
| Read-only Gmail list through the gate: token refresh and Gmail allowed, other sites blocked | Pass |
| Service log contains no secret, session line, token or email address | Pass |
| Updater against the published 0.3.3 release: finds it, accepts its signature, downloads a file identical to the build; a wrong key is refused | Pass |

**Not covered yet:** installing a later version from inside 0.3.3, which is first possible when 0.3.4 is released. The signature and download steps were checked against the published release; the install step is covered by the tests.

**Found after the release:** installing 0.3.3 on the development PC failed at first, because an Ollama model runner that InboxPilot had left running kept the program folder in use. The same would have stopped updates installed from inside 0.3.3. [InboxPilot 0.3.4](inboxpilot-0.3.4-update-fix-report.md) removes the cause and lets setup replace a folder that is still in use.

## 11. What remains

- **Malware running as you** can read anything you can. The plan's next phase adds an optional passphrase or Windows Hello lock (S4) and a sandboxed attachment parser (S5).
- **No code-signing certificate** for the installer yet, so SmartScreen may warn on first install. Updates are protected by the release signature.
- **Unverified Google app:** Google shows its warning when you connect, and allows up to 100 accounts.
- The window still talks to the service over a local port, protected by the session secret. A named pipe that only your account can open is planned for a later phase.

## 12. Next phase

**Phase 0, Foundations (0.4):** the SQLite store with a one-time migration and backup, the mail gateway with a Gmail MCP spike, one OAuth client per account, a durable job queue, the evaluation harness, the vault in `%LOCALAPPDATA%` with access tokens only in memory, the sandboxed parser, a hash-chained audit log, an optional lock, and releases built and code-signed in GitHub Actions.
