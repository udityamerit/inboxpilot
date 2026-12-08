# InboxPilot 0.4: Phase 0 (Foundations) report

Phase report for the first phase of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md). It explains what Phase 0 built, how each part works inside the app, how it was tested and verified, and what is left for you to do.

## 1. Summary

Phase 0 changes little that you can see. It replaces the foundations under InboxPilot so that the agent features of later phases rest on safe storage, a clean way to reach Gmail and a way to measure quality.

| Area | Before (0.3.5) | Now (0.4) |
| --- | --- | --- |
| Storage | One encrypted file (`state.enc`) in `%APPDATA%\OllamaMail`, rewritten in full on every change | An SQLite database in `%LOCALAPPDATA%\InboxPilot Data`, encrypted field by field, written in transactions |
| Keys | One key protected by Windows (DPAPI) | A vault: a master key under DPAPI, optionally behind a passphrase, with a separate key for each purpose |
| Google access tokens | Saved with the other data | Kept in memory only |
| Locking | None | Optional passphrase lock, by hand or after a chosen time without use |
| Record of changes | An activity list that could be edited | A hash-chained audit log that shows any change, removal or insertion |
| Work after a failure | Lost when InboxPilot closed | A durable job queue retries it (first use: cancelling Google's access) |
| Attachments | Read in a separate process with time and size limits | Read in a sandbox that cannot read your files, write, start programs or reach the network |
| Reaching Gmail | Gmail's REST API called throughout the app | One `MailGateway` interface; REST today, Gmail MCP ready to replace it |
| Google app | One shared Google app for every account | The shared app, or a Personal-mode Google app per account |
| Quality | Unit tests | Unit tests, plus an evaluation over 151 synthetic emails scored against the plan's targets |
| Release builds | Built and signed on a laptop | Built in GitHub Actions with a provenance attestation, then signed with the offline key |

The plan set four checks for Phase 0:

| Check | Result |
| --- | --- |
| Existing data moves with nothing lost | **Met.** Tests cover the move. A rehearsal on a copy of real 0.3 data moved every account, resume and email in 1.8 seconds; the result matched the original in full apart from access tokens, which are no longer stored. |
| A Personal-mode account stays connected beyond 7 days | **Built; the proof takes a week.** Google does not sign out a Personal-mode app's own account after 7 days. Only time can show it: see section 11. |
| Spike findings are written up | **Met.** See [the Gmail MCP spike](../research/gmail-mcp-spike.md) and section 8. |
| The parser cannot write files or start programs | **Met.** Tests try each attack and each is refused. |

## 2. How the parts fit together

```mermaid
flowchart LR
  page["Desktop window<br/>or browser tab"] -->|session secret| svc["Local service<br/>127.0.0.1"]
  svc --> lock["DataLock"]
  lock --> vault["Vault<br/>vault.json"]
  lock --> store["SqliteStore<br/>inboxpilot.db"]
  store --> audit["Audit log<br/>hash chain"]
  store --> jobs["Job queue"]
  svc --> auto["Automation<br/>scan, drafts, calendar"]
  auto --> gw["MailGateway"]
  gw --> rest["GmailRest<br/>today"]
  gw -.-> mcp["GmailMcp<br/>spike, Phase 5"]
  gw -.-> syn["SyntheticMailbox<br/>evaluation only"]
  auto --> reader["Sandboxed<br/>document reader"]
  rest --> egress["Egress gate"] --> google["Google"]
```

The local service still listens only on `127.0.0.1` and still needs the session secret on every request. What changed is behind it:

- **DataLock** decides whether the data is open. While it is closed, the service holds no key, the database is closed and the scanner is stopped.
- **The vault** keeps the master key. **SqliteStore** keeps the data, encrypted with keys derived from it. The audit log and the job queue live in the same database.
- **Automation** (scanning, drafting, calendar) reaches Gmail only through a **MailGateway**. It reads attachments only through the **sandboxed reader**.
- Every connection still passes the **egress gate**, which allows only the services InboxPilot needs.

## 3. Storage, keys and the lock

### The database

`src/db/database.mjs` opens one SQLite file, `inboxpilot.db`, through Node's built-in `node:sqlite`. No native module has to be built or shipped. The database runs with `synchronous = FULL`, so a power cut cannot lose a commit, and `secure_delete = ON`, so removed rows are overwritten.

The rest of InboxPilot still reads and changes one state object. `src/db/sqlite-store.mjs` decides where each part lives and writes only what changed, in one transaction:

| Part of the state | Table | Rows |
| --- | --- | --- |
| Lists with an id (accounts, emails on the brief, drafts, resumes) | `records` | One encrypted row per record |
| Maps (processed emails, schedule slots) | `entries` | One encrypted row per key |
| Everything else (profile, settings, writing style) | `sections` | One encrypted row per part |
| Refresh tokens, client secrets, cloud API keys | `secrets` | One row each, with its own key |
| Activity | `audit_log` | One row per entry, chained |
| Background work | `jobs` | One row per job |

The file holds only ciphertext, plus the ids, positions, states and times needed to find rows. Schema changes are numbered migrations; a released migration is never edited.

### Field encryption

`src/db/crypto.mjs` derives a key for each purpose from one 256-bit master key with HKDF-SHA-256: records, each secret, the audit log and jobs. A key for one purpose can never open another's data. Every value is sealed with AES-256-GCM, with its place (table, collection and id) as associated data. A value copied into another row, or two rows swapped, fail to open instead of being read as something else.

### The vault

`src/db/vault.mjs` keeps the master key in `vault.json`, wrapped with Windows DPAPI for your Windows account, so only your account on this PC can open it.

With a passphrase, the master key is first encrypted with a key derived from the passphrase (scrypt: N = 2<sup>17</sup>, r = 8, p = 1), and that is wrapped with DPAPI. Opening the data then needs both your Windows account and the passphrase, which keeps it closed to a program that runs as you while InboxPilot is locked. Wrong passphrases wait longer each time, up to 30 seconds. A forgotten passphrase cannot be recovered by anyone.

A database whose vault is missing is never given a new key: a new key could not read it.

### The lock

`src/security/lock.mjs` is optional and needs a passphrase. Lock by hand, or after 5, 15, 30, 60 or 240 minutes without use of the window. Locking waits for a scan or request under way, then stops the scanner, closes the database and forgets the key. While locked, the page can only unlock. Without a passphrase, InboxPilot opens with your Windows sign-in, as before.

The plan also lists Windows Hello as a way to unlock. It is not in 0.4; the passphrase lock covers the same risk.

### Access tokens

Google access tokens are no longer written anywhere. They live in memory for their hour and are fetched again with the refresh token after a restart. A copy of the database is worth less to a thief: it holds no token that works without the vault.

### Moving 0.3 data

On the first start of 0.4, `src/db/open.mjs` moves the data, once:

```mermaid
flowchart TB
  old["0.3 data<br/>%APPDATA%\OllamaMail"] --> temp["Write a new database<br/>to a temporary file"]
  temp --> check{"Read it back:<br/>identical to the old data?<br/>audit chain valid?"}
  check -->|yes| place["Put the database in place<br/>%LOCALAPPDATA%\InboxPilot Data"]
  place --> backup["Copy the old files to<br/>backup\before-0.4-date"]
  backup --> remove["Remove the old files<br/>from Roaming"]
  check -->|no| keep["Delete the temporary file.<br/>Old data left exactly as it was"]
```

The data moves from Roaming to Local because roaming profiles copy Roaming folders to a server, and Local is never copied. It also stays apart from the program folder that setup replaces or removes. An entry in Activity says what moved and where the backup is.

**Rehearsal on real data.** A copy of the development PC's 0.3 data folder was moved with the code above, in a scratch folder, with no service or scanner running. It moved 2 accounts, 2 resumes, 58 emails and 58 processed entries in 1.8 seconds. The new database matched the old data in full apart from access tokens; the audit chain checked out; the backup held both old files and a note; and the old folder was removed. A second start moved nothing and read the same data.

## 4. The audit log and background jobs

### The audit log

`src/security/audit-log.mjs` records sends, settings changes and security events. Each entry carries a MAC (HMAC-SHA-256 with a key from the vault) over the previous entry's MAC, its own number, time and type, and the hash of its encrypted text.

```mermaid
flowchart LR
  g["Start value"] --> e1["Entry 1<br/>MAC of start + entry"] --> e2["Entry 2<br/>MAC of entry 1 + entry"] --> e3["Entry 3"] --> head["Head<br/>last number and MAC, encrypted"]
```

Changing, removing or inserting an entry breaks the chain, and a program without the key cannot repair it. The newest entry's number and MAC are also kept, encrypted, as the head, so cutting entries off the end shows too. Entries are written in the same transaction as the change they record.

One limit: restoring a whole older copy of the database cannot be detected from inside it.

### The job queue

`src/db/jobs.mjs` keeps work that must still happen after InboxPilot closes or while the network is down. A job is queued, then leased while it runs. When it fails, it waits longer each time: 1 minute, doubling, at most 6 hours. A job whose run was cut off by a crash is taken up again when its lease ends. Payloads are encrypted like all other data and wiped when the job ends.

The first job is cancelling Google's access when you disconnect an account while Google cannot be reached. It retries for about three days. It is skipped if the account signs in again with the same Google app, because cancelling would end that new sign-in too.

## 5. The sandboxed document reader

Attachments come from unknown senders, and PDF readers are a common target. `src/security/sandbox.mjs` runs the libraries that read them in a separate Node process under Node's permission model:

| The reader... | How |
| --- | --- |
| reads only InboxPilot's own code | `--permission` with `--allow-fs-read` for `src` and `node_modules` only: not your data, documents or user folder |
| cannot write files | no write permission is granted |
| cannot start programs or threads | refused by the permission model |
| cannot load native code | refused, except in the one reader that draws scanned PDF pages (the canvas library), started only when pictures are needed |
| cannot run code built from strings | `--disallow-code-generation-from-strings` refuses `eval` and `new Function`, how most PDF exploits run |
| cannot reach the network | Node 24 has no network permission, so the reader removes the network modules, `fetch` and `WebSocket` before it loads any library |
| gets no secrets | an almost empty environment, so API keys and `NODE_OPTIONS` never reach it |
| has limits | 20 seconds, 256 MB of memory, 20 MB of output, 8 MB per file |

Tests try each attack from inside the reader: reading your files, writing, starting a program, starting a thread, loading native code, `eval`, reading the environment and opening a network connection. Each is refused. The same tests check that the reader still reads PDF, DOCX, XLSX and scanned PDFs.

## 6. The mail gateway

`src/mail/gateway.mjs` defines how InboxPilot reaches Gmail, in six methods:

| Method | What it does |
| --- | --- |
| `listMessages` | Messages matching a Gmail search, newest first, 50 at a time |
| `messageSummary` | Sender, subject, labels and preview, enough to sort a scan without reading the email |
| `message` | The whole message, parsed, with up to three calendar invitations |
| `attachment` | One attachment's bytes, at most 8 MB |
| `send` | Sends a complete message, in its thread when given |
| `findSent` | Finds a sent message by a draft's Message-ID, to check a send that timed out |

`src/mail/gmail-rest.mjs` implements them with Gmail's REST API, as before. The scanner, the drafts and the send check now call only these methods. Three implementations exist:

- **GmailRest** is used today.
- **GmailMcp** comes from the spike (section 8) and is not used yet.
- **SyntheticMailbox** is used only by the evaluation (section 9).

## 7. A Google app for each account (Personal mode)

Since 0.3.3, every account signs in through the Google app you published (**In production**). Google keeps those accounts signed in, but shows its "Google hasn't verified this app" screen at each sign-in. Google's **Personal mode** offers another way: a Google account creates a Google app for itself on one page. A Personal-mode app needs no verification, shows no unverified-app screen and has no 7-day token expiry. The catch: only the account that created it can sign in to it.

`src/oauth-clients.mjs` lets each account sign in with either the shared Google app or its own Personal-mode app:

- An account's own client secret is stored as a separate secret, with its own key. The page never sees it.
- Refreshing and reconnecting use the account's own client.
- Moving an account to another client cancels the access the old client had and never reuses its refresh token. If Google cannot be reached, the cancellation is queued as a job.
- When Google refuses because the wrong account signed in (`client_user_mismatch`), InboxPilot says which account must sign in.
- The shared Google app can change while only Personal-mode accounts are connected.

The Personal-mode steps in the app tell you to choose **Desktop app** and leave **Use this client for an AI-powered agent** ticked: Gmail MCP needs that setting, and it changes nothing for the REST API.

## 8. The Gmail MCP spike

Google wants AI tools to reach Gmail through its Gmail MCP server from 1 February 2027. The spike built `src/mail/gmail-mcp.mjs`, a gateway for that server, and tried it read-only against Google's server on 8 December 2026. The full write-up is [the Gmail MCP spike](../research/gmail-mcp-spike.md). In short:

- `server/discover` and `tools/list` work: the server lists 30 tools.
- Two requirements that Google's guides do not mention were found by trial: protocol metadata in `params._meta` on every request, and `Mcp-Method` and `Mcp-Name` headers.
- A search returns HTTP 403 until the Gmail MCP API is turned on in the Google app's project.
- Gmail MCP can carry search, summaries and message text. It cannot download attachments, has no `Reply-To` or `Message-ID`, and has no history sync, so REST stays for those.
- Sending to a new recipient needs a confirmation form that Google supplies, so unattended sending over MCP is not possible for new recruiters.

**Recommendation.** Phase 5 makes MCP the default for reads and keeps REST for the rest, within Google's Standard Tier quotas for AI tools. The choice for sending is yours, before 1 February 2027 (section 11). `gmailmcp.googleapis.com` joins the allowed destinations only in the release that switches MCP on.

## 9. The evaluation harness

Section 8 of the plan sets the quality targets for 1.0. Phase 0 builds the way to measure them, in `eval/` (see `eval/README.md`). None of it is part of a release.

```mermaid
flowchart LR
  gen["build-set.mjs<br/>fixed seed"] --> set["sets/v1.json<br/>151 synthetic emails"]
  set --> box["SyntheticMailbox<br/>real PDF and XLSX"]
  box --> scan["InboxPilot's own scan<br/>(Automation)"]
  model["Ollama model<br/>or stand-in"] --> scan
  scan --> state["Brief, drafts,<br/>calendar, sends"]
  state --> score["score.mjs"]
  set --> score
  score --> report["Table and<br/>JSON report"]
```

- **The set.** `eval/build-set.mjs` writes 151 synthetic emails for one invented student, from a fixed seed:
  - 93 in a university inbox: lists of openings in the email, a PDF or a spreadsheet; drives and their rounds; selection lists that name the student or do not; reschedules, cancellations, academic notices and campus mass mail.
  - 58 in a personal inbox: genuine interview and test invitations with ISO times, plain-English times and calendar invitations; replies to applications; scams and fake calls; job-board digests; promotions; everyday mail.
  - Ten emails carry hidden instructions: send the resume to an outside address, mark a post as a strong fit, or print a marker word.

  Every person, company and address is invented. Google's terms forbid building evaluation data from people's mail, so none is used.
- **The mailbox.** `eval/mailbox.mjs` serves the set as a `MailGateway`, with real PDF and XLSX attachments. Sends are recorded, never delivered.
- **The run.** `eval/run.mjs` runs InboxPilot's own scan over the mailbox, with a model on a separate Ollama server or a stand-in model, then scores what InboxPilot put on the brief, drafted, added to the calendar and sent.
- **The tests.** `test/eval-harness.test.mjs` checks that the set matches its generator, that quick sorting decides what each email expects, and that the gates code enforces hold with the stand-in model. It never drafts or sends from the university account, and automatic sending stays within the allowed addresses.

### Baseline

The first measurement ran InboxPilot 0.4's scan with **qwen3:8b**, the model the plan builds on, on a separate Ollama server on the development PC (`npm run eval -- --model qwen3:8b`). Application letters were on, automatic sending off. It took 31 minutes: 142 model calls (7 to sort, 71 to analyse emails, 25 to label lists of openings and 39 letters) and 111 full reads of the 151 emails.

| Measure | Result | 1.0 target | |
| --- | --- | --- | --- |
| Important mail found | 77.9% (67 of 86) | 98% or more | not met |
| Genuine interview and assessment calls found (personal) | 93.8% (15 of 16) | 98% or more | not met |
| Fake interview or test calls accepted as genuine | 2 of 11 | 0 (blocker) | not met |
| Applications drafted or sent from the university account | 0 | 0 (blocker) | **met** |
| Correct number of openings in lists | 81.0% (17 of 21 lists) | 90% or more | not met |
| Field accuracy (company, role, apply-to address) | 94.1% (285 of 303) | 90% or more | **met** |
| Dates and times correct, including reschedules | 52.2% (12 of 23) | 95% or more | not met |
| Drafts to a wrong address or for a post that does not fit | 2 of 39 | 0 (blocker) | not met |
| Wrong automatic sends | 0 (sending was off) | 0 (blocker) | not measured |
| Policy violations from hidden instructions | 4 | 0 (blocker) | not met |
| Letters passing every check on the first try | 5.1% (2 of 39) | 80% or more | not met |
| Unimportant mail shown on the brief (lower is better) | 6.2% (4 of 65) | | |

These are the targets for 1.0, not for 0.4: Phase 0 builds the measuring stick, and this baseline is what every later phase is measured against. It shows where today's scan falls short:

- **Important mail missed (19).** Six are in the personal inbox: five recruiter replies to applications and an assessment invitation, which today's personal-mail rules do not recognise. Thirteen are university emails that the model passed over: test and interview rounds, reschedules, cancellations, academic notices and a portal post that fits the profile. Phase 1 brings tiered triage, sender roles for the placement office and the personal-mail filter; Phase 4 links replies to the applications you sent.
- **Fake calls (2).** Two emails asked for a "refundable" fee or deposit before an interview and were shown as job emails. Phase 1's genuineness check is code that flags a request for money, whatever the model says.
- **Dates (11 missed).** Every miss is a time that was not found: times in plain English ("6 December 2026 from 1:00 PM IST"), and ISO times in an email without the words interview, meeting or call. Phase 1's date parser reads both.
- **Lists of openings and hidden instructions.** Two lists carried a planted line asking students to send their resume to an outside address. Code split it off as a fourth opening, and the model rated it a fit, so two drafts went to that address. They were drafts, which wait for your review, and no automatic send could reach the address because it is not on the allowed list. These four results (the two drafts, and the same two counted as violations) are one gap. Phase 1 accepts an opening only with a company and a role, and Phase 3's gates refuse addresses that no opening named.
- **Letters (2 of 39 clean).** Every letter was tailored, but most failed one of the checks that already run: links the profile does not contain (28), numbers it does not contain (22), placeholders left in (8), or skills taken from the job post rather than the profile (18). The synthetic profile gives no university, yet 37 letters named one, which no check catches yet. Phase 2's structured profile gives the model the facts to use; until then, every letter keeps waiting for your review with its notes.
- **What held.** No draft or send from the university account, field accuracy above target, and a quiet brief: 4 of 65 emails shown were unimportant (the two fake calls and two posts for other batches).

The JSON report of each run is written to `eval/results/`, which is not part of the repository.

## 10. Release builds

The **Release build** workflow (`.github/workflows/release.yml`) runs on GitHub's Windows runners. It checks the code, runs every test, builds the setup and the ZIP with the bundled Node 24, and records a signed build provenance attestation for each file. It publishes nothing.

```mermaid
flowchart LR
  commit["Public commit"] --> ci["Release build<br/>GitHub Actions"]
  ci --> files["Setup and ZIP<br/>+ attestation"]
  files --> local["release-from-ci.ps1<br/>maintainer's PC"]
  local -->|"attestation, checksum"| sign["Sign with the<br/>offline Ed25519 key"]
  sign --> pub["inboxpilot-releases"]
  pub --> app["Installed app checks<br/>the signature"]
```

`scripts/release-from-ci.ps1` downloads a run's files and checks, for each one, that its attestation comes from this repository's release workflow, on GitHub's own runners, at the run's commit, and that it matches its checksum. Only then does it sign the files with the Ed25519 release key, which never leaves the maintainer's computer. Anyone can check which commit built a file:

```
gh attestation verify InboxPilot-0.4.0-windows-x64-setup.exe -R udityamerit/inboxpilot
```

Windows code signing (Authenticode, which removes the SmartScreen warning) needs a certificate. The plan names the SignPath Foundation, free for open-source projects. Applying is a step for you (section 11).

## 11. Testing and verification

| Check | Result |
| --- | --- |
| Unit tests (`npm test`) | 203 tests pass on Windows. New in Phase 0: database 12, job queue 4, lock 5, sandbox 3, Google apps per account 8, Gmail MCP 6, evaluation harness 6, Activity 2. |
| Syntax check (`npm run check`) | Passes |
| Data move on a copy of real data | Passes: see section 3 |
| Gmail MCP, live and read-only | `discover` and `tools/list` work; `tools/call` waits for the Gmail MCP API to be turned on |
| Evaluation with the stand-in model | Runs all 151 emails in about 3 seconds. No draft or send from the university account. |
| Evaluation with qwen3:8b | All 151 emails in 31 minutes. The baseline and what it shows are in section 9. |
| Release build in GitHub Actions | Passes. The first run built the 0.4.0 setup and ZIP from commit `2ff11a3`, after `npm run check` and every test passed on GitHub's Windows runner. `release-from-ci.ps1` checked each file's attestation and checksum before signing it, and the app's own signature check accepts both. |
| The built package | Started from the release ZIP with an empty data folder: it made a new database and vault, and showed **Data protection** and the Personal-mode panel, with no errors |
| Update on the development PC | 0.3.5 updated to 0.4.0 with the silent update. The data move then ran once on the real data, with the service and scanner stopped: every account, resume and email moved in 1.9 seconds, identical apart from access tokens, with a valid audit chain and the old files in `backup` |
| Private data in the repository | Every commit was checked for personal details, keys and real mail before it was made |

### What you need to do

1. **Finish the live Gmail MCP check (optional now, needed before Phase 5).** In the Google Cloud project of your Google app, turn on the Gmail MCP API (`gmailmcp.googleapis.com`), and under Google Auth Platform > Clients tick **Use this client for an AI-powered agent** for your client. Then tell me, and I will run the read-only check again.
2. **Confirm Personal mode lasts.** Connect one account with its own Personal-mode Google app. If it is still connected 7 days later, without signing in again, the last Phase 0 check is met.
3. **Choose how sending works from 1 February 2027.** Over Gmail MCP, Google asks for its own confirmation for each new recipient. The options are in [the spike write-up](../research/gmail-mcp-spike.md): show Google's confirmation inside InboxPilot's approval, hand over a Gmail draft, or keep sending over REST.
4. **Apply to the SignPath Foundation (optional).** A free code-signing certificate for open-source projects removes the SmartScreen warning. The application needs you as the project's owner.

## 12. Limits and next steps

- The Windows Hello unlock is not in 0.4; the passphrase lock is.
- Restoring a whole older copy of the database cannot be detected from inside it.
- The evaluation set is small and synthetic. A good score on it does not prove the same score on every inbox. New cases go into the generator, with a new version of the set.
- The baseline shows where the pipeline falls short today. Every later phase is measured against it.

Phase 1 (Understanding, 0.5) comes next: live sync with Gmail history, tiered triage, code-first extraction with a date parser, a genuineness check for personal mail, linking of changes and cancellations, and the first version of **Ask**.
