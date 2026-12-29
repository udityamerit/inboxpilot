# InboxPilot 1.0: plan for a placement and job-mail agent

**Status:** approved plan, revision 5 (27 December 2026: adds commands by chat and voice as Phase 4, see [the plan](command-mode-plan.md), and moves tracking after Google's rules) · **Date:** 8 December 2026 · **From:** InboxPilot 0.3.2 · **To:** InboxPilot 1.0

This plan turns InboxPilot from a mail scanner into an agent. It watches every mailbox you connect, understands placement and recruiting mail, keeps one up-to-date picture of your opportunities, tests and interviews, and acts for you. When it is sure, it sends a tailored application from the right account. When it is not, it asks you.

Contents: [1. Summary](#1-summary) · [2. The scenario](#2-the-scenario-step-by-step) · [3. Today](#3-where-inboxpilot-stands-today) · [4. Research](#4-what-the-research-says) · [5. Architecture](#5-target-architecture) · [6. Features](#6-feature-designs) · [7. Security](#7-security-privacy-and-guardrails) · [8. Quality](#8-quality-how-we-will-know-it-works) · [9. Speed](#9-speed-budget-for-50-emails) · [10. Roadmap](#10-roadmap) · [11. Presenting it](#11-presenting-it-to-recruiters) · [12. Risks](#12-risks) · [13. Questions](#13-questions-for-you) · [Sources](#sources)

---

## 1. Summary

| Capability | Today (0.3.2) | Target (1.0) |
| --- | --- | --- |
| **Understanding mail** | One category and one company/role/recruiter per email | Every opportunity in an email, including multi-recruiter digests. Each has role, type, eligibility, deadline, how to apply, contact and the quoted evidence. |
| **Placement office** | Treated like any other sender | Trusted sender role (ICDC/CDC). Always read in full and never filtered out. Later mails are linked to the drive they belong to. |
| **Changes** | Each email is a separate alert | "Postponed", "rescheduled" and "cancelled" update the existing test or interview, the calendar event and the reminder, and say what changed. |
| **Dates** | Only ISO timestamps or UTC calendar invites become events | "8th December, 10:00 AM" style dates are read, checked against the email text and placed in your time zone. |
| **Profile** | Six text fields plus resumes | A profile hub: academics (CGPA, branch, batch), skills, projects, links and preferences. Imports `master_profile.md`, PDF, DOCX, TXT, LaTeX, your portfolio and GitHub, with a completeness meter. |
| **Matching** | Keyword overlap | Eligibility rules (CGPA, branch, batch, backlogs) plus a fit score from retrieval over your profile (RAG), with reasons you can read |
| **Autonomy** | Review by default. Auto-send only to allow-listed addresses with a fixed template. | A **Manual / Automatic** switch. Automatic sends when every safety gate passes and holds anything uncertain in a review queue, with the reason and an undo window. Every draft is a real draft in your personal Gmail, shown in the app too. |
| **Accounts** | Replies go out from the account that received the email | Both accounts are read. Every application goes out from your personal mail, never from your university mail. Replies are tracked in both. |
| **Speed** | About 30 to 45 s per email, one email at a time | Code reads the structure first and the model only labels it: about 6 s for a 3-company digest (measured). Other emails keep moving while the model works. |
| **Scanning** | Fixed daily times | Both accounts at once. **Choose account:** University, Personal, or both (default). **Fetch:** Important (default) or All. Live, every N minutes or fixed times, plus quiet hours. |
| **Tracking** | List of drafts | Application tracker: applied, replied, test, interview, offer or rejected. Replies are detected in every account. |
| **Assistant** | None | **Ask**, a chat screen like ChatGPT's: "What tests do I have this week?", "Which companies shortlisted me?", "Did Company B reply?" Answers come as tables and cards built from your mail, events and tracker, each row linked to its source email. |
| **Storage** | One encrypted JSON file, rewritten on every change | Encrypted SQLite with retention rules and fast search |
| **Security** | Encrypted vault, protected sign-in and a session token, with gaps found in this review (7.2) | A network gate with Local only as the default, signed updates, sandboxed parsers, an optional passphrase lock and a tamper-evident audit log |
| **Quality** | 122 unit tests (all pass) | A measured evaluation set with accuracy figures published in the README |

**Design principle: the model proposes, the policy decides.** Models read, extract, judge and write. Plain code owns routing, permissions, sending and every step that cannot be undone. This is what lets InboxPilot be fully automatic without being reckless, and it is the part recruiters will ask about.

### Your rules (decided 7 and 8 December 2026)

These rules come from you. Where anything else in this plan differs, these rules win.

1. **Read both, send from personal only.** InboxPilot reads your university and personal accounts. Every application and every reply goes out from your personal account. It never sends from your university account, and it does not even ask Google for permission to send there.
2. **University mail: everything important.** Each email is checked against your profile, and every detail that matters is extracted: placement-office drives, tests, shortlists, results, postponements, recruiter openings, deadlines and document requests.
3. **Personal mail: only three things.** Genuine interview calls, genuine assessment or test calls, and replies from recruiters you applied to. Replies to your applications come first. Nothing else is opened.
4. **Job portals are noise.** Mail from Internshala, Indeed, Naukri and similar portals is skipped in both accounts and never applied to.
5. **Genuine only.** A fake interview or test call (fees, payment details, chat-app-only interviews, a sender that does not fit the company) is held back as a likely scam and never treated as real.
6. **Both accounts at once.** **Choose account** offers University mail, Personal mail, or University + Personal, which is the default. Both accounts are scanned at the same time.
7. **Important by default.** **Fetch** offers Important, which is the default, or All.
8. **Drafts live in Gmail.** Every draft InboxPilot writes is created in your personal account's Gmail Drafts and shown in the app as well. Sending sends that Gmail draft. There are no drafts that exist only inside the app.
9. **Never sit idle.** While the model reads one email, everything else keeps moving: other emails are synced, filtered, checked and linked, and each result appears as soon as it is ready.
10. **Ask anything.** A chat screen answers questions about your tests, shortlists, deadlines and replies in proper tables, from what InboxPilot has already read.
    Decided 27 December 2026: the chat and your voice will also **do** things, step by step, from one instruction ([Commands](command-mode-plan.md)).
11. **Production grade.** What users install is the finished product: no testing mode, no demo or sample data, no "preview" labels and nothing that can show false information. Testing happens only on development copies before a release.
12. **The account you choose is a strict limit** (27 December 2026). With one account chosen, only its mail is fetched and only what came from it is shown, everywhere in the app.

---

## 2. The scenario, step by step

Fifty emails arrive across your university and personal accounts while you are in class. This is what InboxPilot 1.0 does with them, using the defaults: both accounts, Important only. University mail is read for everything that matters to you. Personal mail is read only for interview calls, assessments and replies to your applications.

| Emails | What they are | What happens |
| --- | --- | --- |
| ~30 | Newsletters, promotions, social, receipts | Filtered in seconds using Gmail's own categories, the `List-Unsubscribe` header and sender history. No model call is needed. They appear under **Filtered**, each with a one-line reason, so you can check nothing important was hidden. |
| ~8 | Job-portal mail (Internshala, Indeed, Naukri) | Skipped from the sender alone, without opening the email. Listed under **Filtered** with the reason "job portal". Nothing is ever applied to. |
| 1 | Placement office: "Campus drive: Company A, B and C" | Three opportunities are created. Each is checked against your CGPA, branch and batch. A deadline reminder and the **Register** link are added. The agent does not email the companies, because campus drives are applied for through the placement process. |
| 1 | Placement office: shortlist (Excel attached) | Your registration number is found in row 14. A high-priority alert appears, the opportunity status becomes **Shortlisted**, and a notification is shown. |
| 1 | Placement office: "Online test postponed from 8 Dec 10:00 to 10 Dec 14:00" | The existing test event moves, the Google Calendar event and the reminder are updated, and you are told "Company A test moved from Mon 8 Dec 10:00 to Wed 10 Dec 14:00." |
| 1 | Placement office: test link for tomorrow | Event, link and a reminder 30 minutes before |
| 1 | Recruiter, in your university mail: "We are hiring for 4 roles at 4 companies. Send your CV to …" | Four opportunities. Two fit your profile, so two tailored letters are written with the right resume. Both are created as drafts in your personal Gmail. In **Automatic**, they are sent from there after a 10-minute undo window. In **Manual**, they wait in the review queue until you approve. |
| 2 | Replies to applications you sent earlier (one arrived in personal mail, one in university mail) | Both are linked to the original application. One is an interview invitation, so the status becomes **Interview** and an event is proposed. |
| 1 | Personal mail: an "interview call" from an unknown sender that asks for a registration fee | Held as a likely scam, with the reasons. No alert, no event, no reply. |
| ~4 | Everything else | University mail that matters is summarised in the daily brief. Other personal mail is not opened. |

---

## 3. Where InboxPilot stands today

### Worth keeping

InboxPilot 0.3.2 already has solid foundations, and the plan builds on them rather than replacing them:

- Local-first processing with Ollama, optional free cloud models with fallback, and a sidebar that shows where mail text goes.
- Encrypted state, with the key protected by Windows DPAPI.
- Strict JSON schemas, one bounded repair attempt, and checks that company and role really appear in the email.
- A strong letter checker ([application-writer.mjs](../../src/application-writer.mjs)): no pay, duration, location or availability talk, no invented numbers or links, a formal tone and no questions.
- Approval bound to a hash of the exact draft and attachments, an "uncertain send" state with reconciliation, and job boards and no-reply addresses blocked as recipients.
- Bounded attachment parsing in a separate process, OCR with a local vision model, and finding your ID in shortlist sheets.
- Writing style learned from your Sent mail, catch-up scans after sleep, a desktop app with in-app updates, and 122 passing tests.

### Gaps against your scenario

| Gap | Where in the code | Effect |
| --- | --- | --- |
| One analysis per email with a single `company`, `role` and `recruiterEmail` | [automation.mjs:15](../../src/automation.mjs#L15) | A digest of 4 jobs keeps only one |
| No sender roles | `processMessage` | Placement office mail is ranked like any other |
| No linking between emails | `processMessage` creates one alert per email | A postponement becomes a second, unrelated alert, and the calendar is not updated |
| Text dates are ignored unless written as two ISO timestamps | [mail.mjs:71](../../src/mail.mjs#L71) | "10th Dec, 2 PM" never becomes an event |
| The draft always uses the receiving account | `prepareDraft` ([automation.mjs:256](../../src/automation.mjs#L256)) | Cannot receive in university mail and send from personal mail |
| Auto-send needs allow-listed addresses and a fixed template | [automation.mjs:37](../../src/automation.mjs#L37) | Cannot apply automatically to a new recruiter |
| Scans run at fixed times over a time window, and every message is fetched in full | [automation.mjs:145](../../src/automation.mjs#L145), [google.mjs:121](../../src/google.mjs#L121) | Not live. A full fetch costs 3 times the quota of a metadata fetch. |
| Every email gets the full, slow analysis | `scan` | About 30 to 45 seconds per email on your laptop |
| The profile is six free-text fields, and `.md` cannot be uploaded | [automation-api.mjs:24](../../src/automation-api.mjs#L24), [documents.mjs:31](../../src/documents.mjs#L31) | No CGPA, branch or batch, so no eligibility check. No links or preferences. |
| No retrieval: up to 7,000 characters of resume are pasted into each prompt | `writeApplication` | Less relevant letters, long prompts and slower runs |
| No reply tracking | none | You cannot see which applications got answers |
| The whole state is re-encrypted and rewritten on every change, and alerts are capped at 1,000 | [store.mjs:63](../../src/store.mjs#L63) | Will not scale to threads, embeddings and history |
| One OAuth client for all accounts | [automation-api.mjs:33](../../src/automation-api.mjs#L33) | Cannot use Google's new Personal-mode clients, which need one client per account (see 4.2) |
| Nine security findings, one of them high | [server.mjs:74](../../src/server.mjs#L74) and others (7.2) | Another program or Windows user on the PC could use the app's API |

---

## 4. What the research says

### 4.1 Watching mailboxes in near real time

- Gmail push notifications go through Cloud Pub/Sub. They need a topic, a publish grant for `gmail-api-push@system.gserviceaccount.com`, and a `watch` call at least every 7 days (Google recommends daily). Notifications "might be delayed or dropped", so a polling fallback is required anyway. For installed apps, Google says the poll-based sync guide "is still the recommended approach."
- Quota costs: `history.list` costs 2 units, `messages.get` 20 units (60 for full or raw), `messages.send` 100 units and `watch` 100 units. The per-user limit is 6,000 units per minute.
- Polling `history.list` every 60 seconds costs about 2 units a minute, roughly 0.03% of the limit.
- An expired history ID returns 404 and needs a bounded full resync.

**Decision:** Live mode polls `history.list` every 1 to 2 minutes while InboxPilot runs (in the window or the tray). No Pub/Sub: it would add a topic, an IAM grant and a pull subscription to set up, for no real gain on a desktop. Messages are fetched as metadata first and in full only when the triage step asks for it.

### 4.2 Signing in for production, without the weekly reconnect

- In **Testing**, an External app's refresh tokens for Gmail scopes expire 7 days after consent. This is the weekly reconnect you see today.
- Google now offers **Personal mode** ([onboarding page](https://console.cloud.google.com/auth/overview/personal)). Personal-mode apps "do not require OAuth app verification, are not subject to the OAuth user cap or 7-day test user token expiration," and show no unverified-app screen.
- Setup is one page: the onboarding page creates the project and the OAuth client together. Choose **Desktop app**, agree to the terms and copy the client ID and secret, which are shown only once.
- The catch: only the Google account that created the app can sign in to it. Any other account gets `client_user_mismatch`. The choice is permanent, and an existing project cannot be switched to Personal mode.
- A Workspace account (such as a university account) may be blocked from creating projects (`resourcemanager.projects.create`), and its administrator may control restricted Gmail permissions.

- An External app that is **published (In production)** has no 7-day expiry either, and one client serves every account you connect. Until it is verified, Google shows a "Google hasn't verified this app" screen and allows up to 100 users, which is far more than one person needs. Publishing needs a home page and a privacy policy link on the Branding page.

**Decision (from 0.3.3):** every user publishes their own Google app (**In production**) and connects all their accounts through it. Your project was published this way on 8 December 2026, and your university account reaches Google's consent screen, so the university does not block it. The app, the website and the README describe only this path: Testing status, test users and the weekly reconnect are gone from every instruction. Accounts that first connected while the app was in Testing are connected again once.

**Later (Phase 0):** InboxPilot stores one OAuth client per account, so each account can use its own Personal-mode client instead, which removes the unverified-app screen. If a university ever blocks the published app, its placement mail is forwarded to your personal account (4.4).

### 4.3 Google's new rules for AI tools (from 1 February 2027)

Google published the *Workspace AI Tools Addendum* on 24 November 2026. In summary:

- A tool that "is or is driven by an AI Agent … or an AI model" must reach Gmail through Google's **MCP servers**, not the REST API. From 1 February 2027, AI tools that call REST directly are limited to Standard Tier quotas.
- Derived data ("vector embeddings, memory indexes, user profiles … and findings") may not be stored for more than **30 days**. Nothing may be kept after an account is disconnected. Mail may not be used for model training, fine-tuning, distillation or **evaluation dataset building**.
- The **Gmail MCP server** (`https://gmailmcp.googleapis.com/mcp/v1`) offers 30 tools, including `search_threads`, `get_thread`, `get_message`, `create_draft`, `send_message`, `reply` and labels. It has **no** history or watch tool.
- Its OAuth client must have **"Use this client for an AI-powered agent"** ticked; Personal-mode onboarding ticks it for you.
- The Standard tier allows 5,000 MCP requests a day per project and never charges.
- Sending uses MCP "form elicitation", which means a confirmation form.

My reading, not legal advice: InboxPilot is in scope because it employs a model, even though our code, not the model, calls Gmail. I found no personal-use exemption. The internal-use exception covers Workspace organisations only.

**Decisions:**
1. All Gmail access moves behind a `MailGateway` interface with two implementations: REST (today's code) and MCP.
2. A short spike in Phase 0 proves MCP from a local Node client: sign-in, search, attachments, and whether sending can run without a person confirming each send. The result decides when MCP becomes the default. It must be before 1 February 2027. (Done on 8 December 2026: see [the spike write-up](../research/gmail-mcp-spike.md). Google's rules were read again on 29 December 2026 for Phase 5. They are stricter than this section says: from 1 February 2027 an AI tool may use only Google's MCP tools for Gmail, so REST does not stay for the gaps. Sending can run without a click for each email once the user has chosen **Always allow** in Google's question.)
3. Retention: mail-derived embeddings, summaries and learned style expire after 30 days (you can choose a shorter period). Disconnecting an account deletes everything derived from it. Your profile hub is data you supplied, not data derived from Gmail, so it stays until you delete it.
4. The evaluation set is synthetic and never built from real mail (see section 8).

### 4.4 University accounts

- Google Workspace for Education admins can block "unconfigured third-party apps". Users designated as under 18 are blocked by default, and restricted Gmail scopes may need admin configuration. Some universities use Microsoft 365 instead of Google.

**Decision:** three ways in, in order of preference:
1. Connect the university account directly.
2. Add a Gmail filter in the university account that forwards placement-office mail to your personal account. InboxPilot reads the forwarded copy and recovers the original sender, date and Message-ID from the forwarded header block. Forwarded university mail is treated as university mail, so the university rules apply to it.
3. Forward or paste individual emails by hand.

Microsoft 365 would need a Microsoft Graph gateway, a separate and larger piece of work.

### 4.5 Sending from another account

- Send-as aliases can only be created through the API by domain-wide service accounts, so that is not a path. Instead, InboxPilot creates drafts in the connected personal account and sends them with its own `gmail.compose` permission. That permission covers drafts and sending only: it cannot delete, move or change your other mail.
- Gmail threads belong to one mailbox. A `threadId` from the university mailbox means nothing in the personal one. Replies still thread for the recipient when `In-Reply-To`, `References` and the subject line match.
- Google does not document whether Gmail keeps a custom `Message-ID` on send, so after every send InboxPilot reads the real `Message-ID` and `threadId` from the sent copy and stores them. Reply matching depends on this.
- Gmail's limits are about 500 recipients a day for personal accounts and 2,000 messages a day for Workspace. InboxPilot's own cap is much lower: 15 a day by default.

### 4.6 Models on your laptop

These were measured on your laptop (Core Ultra 7 258V, Arc 140V, 32 GB) and recorded in `gmail_assistant_ollama_architecture.pdf`:

- `qwen3:8b` generates 16 to 18 tokens a second, `llama3.2:3b` 29 to 36 tokens a second, and `nomic-embed-text` is installed.
- **Measured on 8 December 2026** with a synthetic placement digest (3 companies, a postponed test, 9 dates, about 500 tokens):
  - Reading the prompt is fast: under 1 s (about 560 tokens a second), and almost nothing when the same instructions were just used.
  - Writing the answer is the slow part. A full JSON extraction by `qwen3:8b` wrote 356 tokens and took **21.5 s**, or 31.7 s including loading the model.
  - Ollama on this laptop runs one request at a time, so sending the companies as separate requests side by side gave no gain (27 s).
  - **Code first, model labels:** code found the companies, dates and their lines in 0.5 ms. The model then only labelled each date in one short line (kind, company, status). The same digest took **5.8 s**, or 9.8 s including loading. Kinds were 9 of 9 right, statuses and companies 8 of 9. Both slips (a date in the subject line, and a company that code already knew from the block the date sits in) are settled by code.
  - `llama3.2:3b` was faster (8.6 s for the labels) but mislabelled several dates, so it stays on quick triage.
- The tiered pipeline in 6.3 sends only about 10 to 20% of emails to this step, and uses the code-first method.
- Embeddings: `nomic-embed-text` (8K context, already installed) is the default, with `qwen3-embedding:0.6b` for multilingual mail. The corpus is small (a few thousand vectors), so exact cosine search in memory is fast and no vector database is needed.
- `node:sqlite` has been a release candidate since Node 24.15. Moving the bundled runtime to Node 24 LTS gives SQLite with no native module to compile or ship.

### 4.7 Agent design

- Anthropic's *Building effective agents* recommends simple, composable workflows (routing, prompt chaining, evaluator-optimizer) over open-ended agents, adding autonomy only where it pays. InboxPilot follows this: a fixed pipeline, with model judgement at chosen points.
- The OWASP Top 10 for LLM applications (2025) ranks **prompt injection** (LLM01) and **excessive agency** (LLM06) as top risks. Both are exactly what an email agent faces. Section 7 shows how each is handled.
- No heavyweight agent framework (LangChain or LangGraph). An explicit, tested state machine is smaller, easier to audit and works the same with Ollama and cloud models.

---

## 5. Target architecture

```mermaid
flowchart LR
    subgraph Sources["Mailboxes"]
        U[("University")]
        P[("Personal")]
    end
    U & P --> GW["MailGateway<br/>REST today, MCP from 2027"]
    GW --> Sync["Sync<br/>history every 1-2 min"]
    Sync --> Triage["Triage<br/>rules, then small model"]
    Triage -->|deep| Understand["Understand<br/>opportunities, events, you"]
    Triage -->|skip| Filtered["Filtered list"]
    Understand --> Ground["Ground<br/>quotes, dates, addresses checked"]
    Ground --> Link["Link<br/>drives, updates, replies"]
    Link --> Match["Match<br/>eligibility + RAG fit"]
    KB[("Profile hub<br/>knowledge base")] <--> Match
    Match --> Plan["Plan actions"]
    Plan --> Policy{"Policy engine<br/>mode, gates, caps"}
    Policy -->|all gates pass| Outbox["Outbox<br/>undo window"]
    Policy -->|any doubt| Review["Review queue"]
    Review -->|you approve| Outbox
    Outbox --> Route["Identity routing<br/>personal account only"] --> GW
    Link --> Tracker["Application tracker"]
    Plan --> Cal["Calendar + reminders"]
```

### New and changed modules

| Area | Files | Notes |
| --- | --- | --- |
| Mail access | `src/mail/gateway.mjs`, `gmail-rest.mjs`, `gmail-mcp.mjs`, `sync.mjs` | `google.mjs` splits into OAuth and the REST gateway. Multiple OAuth clients. |
| Pipeline | `src/pipeline/triage.mjs`, `structure.mjs`, `understand.mjs`, `ground.mjs`, `dates.mjs`, `link.mjs`, `match.mjs`, `plan.mjs`, `model-queue.mjs` | Replaces `processMessage` and `analyzeEmail` in `automation.mjs`. `structure.mjs` is the code-first step. `model-queue.mjs` runs one model job at a time while code workers carry on. |
| Agent | `src/agent/policy.mjs`, `outbox.mjs`, `gmail-drafts.mjs`, `routing.mjs`, `tracker.mjs` | `sendDraft` and `reconcile` move into the outbox. Drafts are created, read back and sent in Gmail. |
| Chat | `src/chat/question.mjs`, `tools.mjs`, `cards.mjs`, `public/ask.js` | Reads the question, runs read-only tools on the local database, builds tables and cards |
| Profile | `src/profile/hub.mjs`, `importers/*.mjs`, `knowledge.mjs` | `profile-extract.mjs` becomes the resume importer |
| Storage | `src/db/sqlite.mjs`, `crypto.mjs`, `migrations/*.sql`, `jobs.mjs` | A durable job queue survives restarts and sleep |
| Security | `src/security/egress.mjs`, `session.mjs`, `vault.mjs`, `audit-log.mjs`, `redact.mjs`, `release-key.mjs` | One network gate, the per-launch session secret, key handling and the lock, the hash-chained log and signature checks. The desktop app hands the session secret to its window. |
| Kept | `application-writer.mjs`, `documents.mjs`, `cloud.mjs`, `ollama.mjs`, `updates.mjs`, `windows.mjs`, the desktop app and installer | The letter rules and checks stay as they are. `documents.mjs` and `updates.mjs` gain the sandbox and signature checks. |

### Data model

| Table | Holds |
| --- | --- |
| `accounts`, `oauth_clients` | Address, roles (watch, send from, calendar), scopes, encrypted tokens, sync cursor |
| `messages` | Gmail IDs, RFC `Message-ID`, sender role, labels, triage result, encrypted subject/sender/summary, `expires_at` |
| `opportunities` | Company, role, type, apply method, apply-to, deadline, eligibility, skills, fit score, status |
| `opportunity_sources` | Links a message to an opportunity as announcement, update, shortlist, result or reply |
| `events` | Test, interview, pre-placement talk or deadline, with a version history for reschedules and the calendar event ID |
| `applications` | Opportunity, sender account, recipient, Gmail draft ID, letter hash, resume, sent `Message-ID` and `threadId`, state |
| `review_items` | What is waiting for you and why (failed gates in plain words) |
| `decisions` | Audit trail: inputs hash, model, gates passed or failed, outcome. Powers the "Why?" panel. |
| `profile_facts`, `knowledge_chunks`, `resumes` | Your confirmed profile, chunks with embeddings and their source, sendable resumes |
| `conversations`, `chat_messages` | Your chat history, encrypted, with the rows each answer used |
| `audit_log`, `network_log` | Hash-chained record of sends, settings changes and security events. Every outbound request with host, purpose and size. |

**Encryption:** the DPAPI-protected key stays, and can also be locked with your passphrase or Windows Hello (7.3). SQLite has no built-in encryption, so bodies, subjects, addresses, tokens, profile text and letters are encrypted per field with AES-GCM. Only IDs, timestamps, states and scores are stored in plain form, for queries. On first start, the existing `state.enc` migrates once into the new database and a backup is kept.

---

## 6. Feature designs

### 6.1 Accounts and identity routing

| Account | Role | What InboxPilot reads (Important) | Sends from it? |
| --- | --- | --- | --- |
| **University** | Watch | Everything that concerns you, checked against your profile | **Never.** Read-only permission. |
| **Personal** | Watch, send applications, calendar | Interview calls, assessment calls and replies to your applications | Yes: every application and every reply |

**Sending rule:** every application and every reply goes out from your personal account. Sometimes an email says to apply from your college address, or expects a reply to the placement office. Then InboxPilot sends nothing. The email becomes a to-do for you, with the reason, so you can answer from your university mail yourself.

The review screen always shows **From**, and it is always your personal address.

**Threading:**
- If the recruiter's email came to your personal account, the application goes in the same thread.
- If it came to your university account, the application from your personal account gets `Re:` in the subject and `In-Reply-To`/`References` headers, so it still threads for the recruiter.
- If you write to an address found in a digest, it is a new message.

**Replies** in any watched account are matched to sent applications:
1. **Certain:** `In-Reply-To` or `References` contains the stored `Message-ID`.
2. **Likely:** sent from the address you applied to, and the subject names the role or company.
3. **Possible:** same company domain within 60 days. InboxPilot asks you to confirm.

**Duplicates:** the same email delivered to both accounts (Cc or forwarding) is processed once, using the RFC `Message-ID` or the forwarded header.

### 6.2 Scanning modes

**Two choices on the scan bar** (also in Settings and for each schedule):

| Choice | Options | Default |
| --- | --- | --- |
| **Choose account** | University mail · Personal mail · University + Personal | **University + Personal** |
| **Fetch** | **Important:** only what matters, as each account defines it (6.3). **All:** every email in the chosen accounts is read and summarised. Job-portal mail is listed but never applied to. | **Important** |

Both accounts are synced at the same time. Their emails then share one model queue, in this order: replies to your applications, interview and assessment calls, placement-office mail, then the rest.

**When scans run:**

| Mode | How it works | Default |
| --- | --- | --- |
| **Live** | `history.list` every 1 to 2 minutes; new mail is processed within about 2 minutes | Yes |
| **Every N minutes** | 5 to 240 minutes | |
| **At fixed times** | Today's behaviour, with catch-up after sleep | |
| **Quiet hours** | Still reads and updates, but holds notifications and automatic sends until the quiet hours end | 23:00 to 07:00 |
| **Active days** | For example, Monday to Saturday only | All days |

Modes are set per account. **Scan now** stays. The status line shows the last change and the next check. Nothing runs while InboxPilot is closed, so **Start with Windows** with the tray icon is recommended for Live mode.

### 6.3 Understanding pipeline (tiered)

| Stage | What runs | Cost per email | Output |
| --- | --- | --- | --- |
| **0. Sync** | Fetch metadata: headers, labels, snippet | 20 quota units, no model | Candidate |
| **1. Rules** | Account and **Fetch** choice, sender role (placement office, known recruiter, job portal, university admin), Gmail category, `List-Unsubscribe`, keywords, and whether it replies to one of your applications | Milliseconds, no model | Skip, quick or deep |
| **2. Quick triage** | Small model (such as `llama3.2:3b`) or embeddings, for unclear mail only | 2 to 5 s | Intent, and whether it concerns you |
| **3. Deep understanding** | Code finds the structure first (company blocks, dates and times, links, CGPA, branches). The main model only labels it and fills gaps, in a short line format. | About 3 to 8 s with the model loaded (measured, 4.6) | Structured extraction (below) |
| **4. Grounding** | Code checks every value against the source text | Milliseconds | Unverified fields dropped, confidence lowered |
| **5. Linking** | Matches drives, events and applications | Milliseconds | Updates instead of duplicates |
| **6. Match and plan** | Eligibility, fit and proposed actions | Embeddings plus a short model call | Proposed actions for the policy engine |

Placement-office mail and replies to your applications always go to stage 3. Long digests are split at numbered items or company headings before extraction, so a small model does not drop jobs. The results are then merged.

**Making deep understanding fast, and never waiting on it:**
- **Code first.** Code reads what has a fixed shape: company headings, dates and times, links, CGPA cut-offs, branch lists, registration numbers. The model writes about 10 tokens per fact instead of a whole JSON document, because writing is what costs time on a laptop.
- **Checked labels.** A date is marked postponed or cancelled only when its line says so ("postponed", "rescheduled", "moved to", "cancelled", "called off"). Otherwise the label goes to review. Every label must belong to a date that code found in the text.
- **Warm model.** The model is loaded when a scan starts and kept loaded while there is work, so the 4 to 9 s load happens once per scan, not once per email. The instructions stay the same between calls, so Ollama reuses its prompt cache.
- **One model queue, many code workers.** While the model reads one email, sync, rules, attachment parsing, grounding, linking, matching and calendar updates continue for every other email. The queue order is: replies to your applications, interview and assessment calls, placement-office mail, then the rest. A new urgent email moves to the front.
- **Results as they come.** Each email shows on Today as soon as it is done, and the status line says "Reading 2 of 6". Nothing waits for the whole scan to finish.
- **No repeat work.** Results are cached by a hash of the content, so a digest that reaches both accounts, or is forwarded twice, is read once.
- **Faster options, only if you choose:** Cloud AI mode (about 1 s, but the text leaves your PC), or a smaller model such as `qwen3:4b` if the model leaderboard shows it is accurate enough (downloaded only with your OK).

**What Important means for each account** (decided at stages 1 and 2):

| Account | Read in full | Skipped |
| --- | --- | --- |
| **University** | Placement-office mail (always), drives, tests, shortlists, results, postponements and cancellations, recruiter mail with openings, deadlines, document requests, and anything else your profile makes relevant | Campus notices unrelated to you, newsletters, promotions, job portals |
| **Personal** | Replies to applications you sent (always), found by thread or address, including applications you sent yourself before InboxPilot. Interview calls and assessment or test calls that pass the genuineness check. | Everything else, including job portals. Only the sender, subject and preview line are checked, so no model reads the rest of your private mail. |

**Is the call genuine?** Code checks every interview or assessment call in personal mail before it counts:
- **Strongest sign:** it answers an application you sent (same thread, or from the address you applied to).
- Gmail's sender checks (SPF and DKIM) pass for the sender's domain.
- The sender's domain fits the company it names. A free email address claiming to be a large company is a warning sign, not proof.
- It asks for no fee, bank or card details, OTP or app install, and the interview is not held only on WhatsApp or Telegram.
- It gives specific details: role, date and time, and a known test platform or company link.

A **genuine** call becomes an alert, an event and a tracker update. A **doubtful** one goes to **Check this** with the reasons, and nothing is added to your calendar. A **likely scam** goes to **Filtered** with the reasons. InboxPilot never replies to any of them by itself.

**Job portals:** Internshala, Indeed and Naukri are on the list from the start, matched by sender domain. You can add others in Settings.

**Extraction schema (stage 3):**

```text
email:          intent[], senderRole, summary, urgency, actionsForYou[]
opportunities[]: company, role, type (internship | full-time), applyMethod (email | portal | form |
                 placement-registration | none), applyTo, deadline, eligibility {branches, minCgpa,
                 batch, backlogs, other}, skills[], process[], ctc (shown to you, never written in letters),
                 evidence {field: quote}
events[]:       kind (test | interview | talk | deadline), company, start, end, timezone, mode, link,
                 status (scheduled | rescheduled | cancelled), previousStart, evidence
you:            listed (shortlisted | selected | rejected), matchedBy (id | email | name), evidence
```

**Intents and default actions:**

| Intent | Example | Default action |
| --- | --- | --- |
| New opportunity, apply by email | "Send your CV to hr@…" | Match, then write an application (Manual: review. Automatic: gates.) |
| New opportunity, apply on a portal or form | "Register on the portal by 9 Dec" | Deadline reminder and link. Never emailed. |
| Campus drive (placement office) | "Company A visiting for 2026 batch" | Eligibility, deadline and registration link. Never emailed. |
| Shortlist or result | "Shortlisted candidates attached" | Look for you in the email and attachments. If found: high alert and status update. |
| Test or interview scheduled | "Online test on 10 Dec at 2 PM" | Event, calendar entry and reminder |
| Rescheduled or cancelled | "Test postponed to …" | Update the linked event, the calendar and the reminder, and notify you of the change |
| Document request | "Submit your transcript by …" | A review item. Never automatic. |
| Reply to your application | "We'd like to schedule an interview" | Link it, update the status, propose an event |
| Offer or rejection | | Update the status |
| Webinar or information | | Summary only |
| Job-portal mail | "10 new jobs for you" from Naukri | Skipped in Important. Listed only in All. Never applied to. |
| Possible scam | "Pay ₹999 registration fee" | Warning. Automatic actions are blocked. |

**Dates:** the model quotes the date text, then plain code parses it using the email's sent date and your time zone ("tomorrow", "10th Dec", "2 PM IST"). An event is only created when the quote really appears in the email. Ambiguous dates become a review item instead of a guess.

### 6.4 Changes, postponements and cancellations

1. Detect the change (keywords plus the model's `status` and `previousStart`).
2. Find the event it changes: same company, same kind, near the old date, and the same thread or sender.
3. Update the event and keep its history. Update the Google Calendar event (the same event ID) and the reminder.
4. Notify you: "Changed: Company A online test moved from Mon 8 Dec 10:00 to Wed 10 Dec 14:00."
5. If no single event matches with confidence, a review item asks "Which event does this change?" with the candidates.

### 6.5 Matching: eligibility and fit

**Eligibility** is plain code. It compares CGPA with the cutoff, your branch with the list, and checks the batch year, backlogs and 10th and 12th marks. When the profile is missing a fact, the result is "unknown: add your CGPA", never "not eligible".

**Fit score (0 to 100)** combines:
- skill coverage, with a synonym table (for example ML = Machine Learning, LLMs = LLM);
- similarity between the job description and your most relevant profile chunks (embeddings);
- whether the role matches the target roles you set;
- a short model judgement that must cite your profile chunks.

Every score comes with a reason you can read, for example: "Strong: Python, RAG project, internship at X. Missing: Java." Thresholds are adjustable: apply automatically from 75, suggest from 50, otherwise summarise only.

The best resume per job is chosen by similarity, replacing today's keyword count in `chooseResume`.

### 6.6 Profile hub

| Section | Fields |
| --- | --- |
| Identity | Name, all your email addresses, phone, university registration number, links (GitHub, LinkedIn, portfolio, LeetCode) |
| Academics | Degree, branch, university, batch and graduation year, CGPA, 10th and 12th marks, backlogs |
| Skills | Grouped, each with the source that proves it |
| Experience | Role, organisation, dates, contributions, tools |
| Projects | Name, stack, summary, link, your role |
| Achievements | Certifications, awards, publications |
| Preferences | Target roles, internship or full-time, domains, companies to skip, minimum fit for automatic sending. Used for filtering only; never written in letters. |
| Writing | Signature and style references |

**Ways to fill it:**
- Upload `master_profile.md`, PDF, DOCX, TXT or LaTeX. InboxPilot offers a `master_profile.md` template to download.
- Enter your portfolio URL. InboxPilot reads the page once, with your OK.
- Enter your GitHub username. InboxPilot reads your public repositories, descriptions, languages and the start of each README.
- For LinkedIn, upload the "Save to PDF" export of your profile. LinkedIn pages are never scraped.

**How imports work:** each source is split into sections. The model extracts facts into the schema with the same grounding the resume extractor uses today. A **merge review** shows each new or changed fact next to the current one, and you accept or reject each. A **completeness meter** asks for whatever blocks a feature, for example "Add your CGPA so I can check eligibility for campus drives."

**Knowledge base:** every confirmed source is split into chunks of about 300 to 500 tokens and embedded. Matching, letters and chat retrieve from it. Resumes stay separate: they are the approved files that get attached.

### 6.7 Manual and Automatic modes

A two-option switch, **Applications: Manual | Automatic**, sits on the Today screen and in Accounts & automation. Optional overrides apply per source, for example Automatic for off-campus recruiters and Manual for everything else. A **Pause all sending** button is always visible.

**Drafts live in Gmail.** Every application InboxPilot writes is created as a real draft in your personal account's **Gmail Drafts**, with the letter, the resume attached, From, To and the subject. The app shows the same draft, with the fit explanation, and keeps no separate copy of the letter:
- You can edit it in Gmail, on your phone too, or in the app. The app reads the draft back from Gmail before showing or sending it, so both always show the same text.
- If the draft changed in Gmail, the letter checks run again on the new text before anything is sent.
- **Approve** sends that exact Gmail draft. **Discard** deletes it from Gmail Drafts.

**Manual:** every application waits in the **Review queue** as a Gmail draft until you approve, edit or discard it.

**Automatic:** InboxPilot sends without asking when **every** gate below passes. When any gate fails, the application goes to the review queue with that gate named in plain words, for example "Held: the email asks you to apply on a website."

| # | Gate |
| --- | --- |
| 1 | The email explicitly asks for an application by email. Not a portal, a form or a campus drive. |
| 2 | The recipient is a person's address copied exactly from the email. Not a job portal, a no-reply address or the placement office. |
| 3 | No scam signs: no fee requests, no mismatch between the claimed company and the sender's domain, no shortened links in place of an address |
| 4 | Eligible, with no hard criterion failed. An unknown criterion goes to review. |
| 5 | The fit score is at or above your automatic threshold |
| 6 | The letter passed every check with no review notes, and the chosen resume is approved |
| 7 | Not already applied to the same company and role in the last 90 days, from any account |
| 8 | Within the daily cap (default 15) and at least 3 minutes after the previous send |
| 9 | The sending account is your personal account and has the drafts-and-send permission (`gmail.compose`) |
| 10 | The profile is confirmed and the automation rules have not changed since the draft was written (today's `ruleHash`) |
| 11 | Outside quiet hours |

**Outbox and undo window:** a passing application is created as a Gmail draft and waits there for 10 minutes (adjustable from 0 to 60). A notification says "Sending your application to Company B in 10 minutes", with **Open** and **Cancel**. **Cancel** deletes the draft. When the window ends, InboxPilot sends that draft, reads back the real `Message-ID`, and the tracker shows **Applied**.

Today's recruiter allow-list becomes optional ("only these domains"), and a block-list is added.

### 6.8 Application tracker

```mermaid
stateDiagram-v2
    [*] --> Found
    Found --> NotEligible
    Found --> Drafted
    Drafted --> Queued: needs review
    Drafted --> Sent: automatic, gates pass
    Queued --> Sent: you approve
    Queued --> Discarded
    Sent --> Replied
    Sent --> NoResponse: 21 days
    Replied --> Assessment
    Replied --> Interview
    Replied --> Rejected
    Assessment --> Interview
    Interview --> Offer
    Interview --> Rejected
```

- Replies are classified as interview invitation, assessment link, rejection, document request, automatic acknowledgement or other.
- There is a board view and a timeline for each opportunity, with every linked email from any account.
- After 10 days without a reply, InboxPilot suggests a short follow-up. A follow-up is always reviewed and never sent automatically.

### 6.9 Ask InboxPilot (chat)

**Ask** is a chat screen like ChatGPT's, inside the app. You type a question, and the answer comes back as a short sentence plus a proper table or set of cards. Answers are built from what InboxPilot already knows: mail from both accounts, opportunities, events, shortlists, applications, replies and your profile.

**Layout:**
- **Left:** your conversations, newest first, with **New chat** and search. On a narrow window this folds into a menu.
- **Middle:** the conversation. Your questions on the right, answers on the left, written out word by word as they arrive.
- **Bottom:** the message box (Enter sends, Shift+Enter starts a new line), with suggestions above it: "Tests this week", "New shortlists", "Deadlines in 48 hours", "Replies to my applications".

**What you can ask, and what you get:**

| You ask | You get |
| --- | --- |
| "What tests do I have this week?" | A table: day, time, company, kind (test, interview, talk), mode, link and the source email. A moved test shows the old time crossed out. |
| "Which companies shortlisted me?" | One card per shortlist: company, role, round, date, how you were found ("registration number in row 14") and the next step |
| "Did Company B reply?" or "Who replied to my applications?" | A table: company, role, applied on, status (no reply, replied, test, interview, rejected), last reply and a link to it |
| "Any deadlines in the next 2 days?" | A list sorted by time left, each with its **Register** link |
| "Am I eligible for the Company C drive?" | Each criterion marked met, not met, or unknown ("add your CGPA") |
| "What did the placement office send today?" | A short summary of each email, with links |
| "Draft a follow-up to Company B" | A draft in your personal Gmail, shown in the chat and in the Review queue. Until Phase 4 the chat never sends. From then on it sends only as [Commands](command-mode-plan.md) describes: one list you confirm, and the eleven checks. |

**How an answer is built:**
1. Code reads the question first. Time words ("this week", "tomorrow", "next 2 days") become exact dates in your time zone, and company names are matched to your tracker. Common questions like those above are answered by code straight from the local database, so the table appears in under a second.
2. Anything else goes to the model with read-only tools: `list_events`, `list_shortlists`, `list_applications`, `list_deadlines`, `search_mail` (keyword and meaning search over the indexed mail of the last 30 days), `get_opportunity` and `get_profile_section`. The model chooses the tools, and code runs them.
3. Code builds the table or cards from the tool results. The model only writes the sentence or two around them, so it cannot invent a test or a shortlist: every row comes from the database and links to its source email.
4. When nothing matches, the answer says so, for example "No tests found this week. Last scan: 10:42", instead of guessing.

**Rules:** the chat uses the same model and mode as everything else, so in Local only nothing leaves your PC. Conversations are stored encrypted in the local database, follow the 30-day rule for mail-derived data, and can be deleted one by one. Actions suggested in the chat ("Draft an application for Company D?") go through the policy engine like any other action.

### 6.10 Notifications and daily brief

- Windows notifications as today, for shortlists, changes, tests in the next 24 hours, held applications and replies.
- A **daily brief** at a time you choose covers today's tests and interviews, deadlines in the next 48 hours, new shortlists, applications sent and replies received.
- Optional later: phone alerts through your own Telegram bot.

### 6.11 Interface

**Navigation:** Today · Opportunities · Review queue · Applications · Calendar · Ask · Profile · Accounts & automation · Models · Activity.

**Responsive layout:**

| Window width | Layout |
| --- | --- |
| 1,200 px or more | Three columns |
| 768 to 1,199 px | Two columns |
| Under 768 px | One column with a bottom navigation bar |

The interface works fully from the keyboard and follows Windows light and dark mode.

**"Why?" panel:** every opportunity, event, draft and send shows which step decided what, which gates passed and the quoted evidence.

**No demo data in the app:** the synthetic mailbox (campus drives, a multi-recruiter digest, a postponement, a shortlist sheet, a scam and replies) lives only in the test suite and in development copies. The installed app never contains sample emails and only ever shows your real mail.

---

## 7. Security, privacy and guardrails

InboxPilot holds the keys to your mailboxes: Google sign-in tokens, your Google app's client ID and secret, cloud AI keys, your resume and your mail. This section sets the security bar for 1.0. It covers what is already in place, what this review found in the current code, and the strict rules the code will enforce.

**Design principle: secure by construction.** The source code is public, so nothing depends on keeping it secret. Protection comes from keys that exist only on your PC, from one gate that every network request must pass, and from rules written in code and checked by tests. No security decision is left to a model.

### 7.1 Where your data goes

```mermaid
flowchart LR
  subgraph PC["Your PC, your Windows account only"]
    Win["InboxPilot window"] -- "per-launch secret" --> Svc["Local service<br/>127.0.0.1 only"]
    Svc --> Gate{"Network gate<br/>allowlist, logged"}
    Svc --> Vault[("Encrypted vault")]
    Svc --> Parser["Sandboxed parser"]
    Svc --> Ollama["Ollama, local AI"]
  end
  Gate --> Google["Google: Gmail, Calendar, sign-in"]
  Gate --> GitHub["GitHub: signed updates"]
  Gate -. "Cloud mode only" .-> Cloud["Cloud AI"]
  Gate -. "blocked" .-> Other["Any other host"]
```

| Destination | What is sent | When | Can you turn it off? |
| --- | --- | --- | --- |
| **Google** (Gmail, Calendar, sign-in) | Requests to read your mail, the applications that are sent, calendar events | Every scan and send | Google is where your mail lives. Disconnect an account to stop it. |
| **Recruiters** | The application letter and resume | Only when a send passes every gate | Manual mode sends nothing without your click |
| **GitHub** | A request for the latest version number, with no personal data | After start and twice a day | Yes |
| **Ollama model library** | Nothing about you. Model files are only downloaded. | When you download a model | Yes |
| **Cloud AI** (OpenRouter, Groq, Gemini) | Email and resume text | **Only** in Cloud mode, after you save a key and consent for that provider | Off by default |
| **Anyone else** | Nothing. No telemetry, analytics or crash reports. | Never | Not applicable |

In **Local only** mode, the default, all AI runs on your laptop through Ollama and the code blocks every host except Google and GitHub. The sidebar shows the mode. The **Network activity** panel lists every request the app made, with host, purpose, size and time.

### 7.2 Current security level (0.3.2)

This review read the local service, Google sign-in, the vault, the attachment parser, the updater and the desktop window.

**Already strong:**
- **Local service:** it listens only on `127.0.0.1`. Host checks stop DNS-rebinding attacks, and Origin and fetch-metadata checks stop other websites. Every API call needs a random 256-bit session token, compared in constant time. A strict content security policy allows no inline scripts. ([server.mjs:45](../../src/server.mjs#L45))
- **No HTML injection:** the page never inserts HTML (there is no `innerHTML` anywhere), so text in an email cannot run as code.
- **Google sign-in:** PKCE (S256), a random state value and a one-time callback on a random local port that expires after 10 minutes. Scopes are minimal: read-only, with send and calendar only when you ask. ([google.mjs:65](../../src/google.mjs#L65))
- **Encrypted vault:** AES-256-GCM with a random key protected by Windows DPAPI for your Windows account. Writes are atomic, and a read error never resets your data. ([store.mjs:44](../../src/store.mjs#L44))
- **Secrets stay in the service:** tokens, the client secret and cloud keys are removed before anything is sent to the page. ([automation.mjs:106](../../src/automation.mjs#L106))
- **Local models stay local:** cloud-backed Ollama models are refused, and InboxPilot starts Ollama with `OLLAMA_HOST=127.0.0.1` and `OLLAMA_NO_CLOUD=1`. ([ollama.mjs:9](../../src/ollama.mjs#L9))
- **Desktop window:** only the local app opens inside it. Other links go to your browser, and only `https`, `http` and `mailto` links are passed on. Developer tools, autofill and password saving are off.
- **Sends:** the approval hash ties your click to the exact recipient, subject, body and attachments. An uncertain send is never retried blindly.
- **Attachments:** parsed in a separate process with memory, time and output limits. ([documents.mjs:10](../../src/documents.mjs#L10))
- **Updates:** downloaded only from the releases repository, and installed only when the SHA-256 checksum matches.
- **No telemetry**, and dependencies pinned to exact versions with a lockfile.

**Found in this review:**

| # | Finding | Severity | Fix |
| --- | --- | --- | --- |
| S1 | `/api/session` gives the session token to any program on the PC that asks without an Origin header ([server.mjs:74](../../src/server.mjs#L74)). A program run by you, or by **another Windows user on the same PC**, could then read drafts, download your resume, change a draft's recipient and send it from your Gmail. | **High** | The desktop app creates a secret at each launch, passes it to the service through its private pipe and gives it only to its own window. The token is never served over HTTP. Later, the window talks to the service through a named pipe that only your Windows account can open, so no network port is open at all. |
| S2 | Disconnecting an account deletes its tokens on your PC but does not revoke them at Google ([automation-api.mjs:37](../../src/automation-api.mjs#L37)). A copied token would keep working. | Medium | Revoke the token at Google on disconnect and on **Delete my data**. |
| S3 | Updates are checked for integrity, not authenticity. Whoever controls the release page could replace both the installer and its checksum, and automatic updates would install it. The installer is also unsigned, so Windows SmartScreen warns. | Medium | Sign every release file with an Ed25519 key kept offline. The app carries the public key and installs nothing without a valid signature. Add Windows code signing through the SignPath Foundation, which is free for open-source projects. Build releases in GitHub Actions instead of on a laptop. |
| S4 | DPAPI protects the vault from other Windows users and from a stolen disk, but not from malware running as you. | Medium | Optional **lock with a passphrase or Windows Hello**. The vault key is wrapped with a key derived from your passphrase (scrypt), and the app locks after a period of inactivity. The security check recommends BitLocker or Device Encryption. |
| S5 | The attachment parser reads files from unknown senders with your full permissions. A bug in a PDF or Word library could read files or start programs. | Medium | Run the parser under Node 24's permission model: no file writes, no child processes, no worker threads, and reads limited to the app folder. |
| S6 | The short-lived access token is stored next to the refresh token. The vault lives in `%APPDATA%` (Roaming), which some university and company PCs copy to a server. | Low | Keep access tokens only in memory. Move the vault to `%LOCALAPPDATA%` during the SQLite migration. |
| S7 | The activity log can be trimmed or edited, so it cannot prove what happened. | Low | A hash-chained, append-only audit log. Each entry includes the hash of the previous one, so any change shows. Sends are never trimmed. |
| S8 | No single place controls where data may go. Each module calls `fetch` itself, and the Google token request follows redirects ([google.mjs:27](../../src/google.mjs#L27)). | Low | One network gate (7.3). |
| S9 | Nothing stops a future change from logging mail text or a token. | Low | A redaction helper, and a test that fails when logs, page responses or prompts contain a token, a key or an email body. |

**Verdict:** the foundations are solid for a PC that only you use. S1 matters most, especially on a shared PC, so it is the first fix (security patch 0.3.3 in section 10).

### 7.3 Security architecture for 1.0

| Layer | What the code enforces |
| --- | --- |
| **1. Network gate** | Every outbound request goes through `src/security/egress.mjs`. It allows HTTPS only, to an allowlist that depends on the mode. It refuses redirects to other hosts and records each request for **Network activity**. A test fails the build if any other module calls `fetch`. The modes are **Local only** (Google and GitHub), **Cloud AI** (adds only the providers you enabled) and **Offline** (nothing goes out; you can still read and review). |
| **2. Local access** | Only the InboxPilot window can use the service: first through a per-launch secret handed over a private pipe (S1), then through a named pipe only your account can open. The Host, Origin and fetch-metadata checks stay. |
| **3. Secrets** | Refresh tokens, client secrets and cloud keys live only in the vault, each encrypted with its own key. They are never logged, sent to the page, put in a prompt or exported. You enter them only in the app, never in a chat or a file. Tokens are revoked at Google on disconnect. |
| **4. Data at rest** | SQLite with field-level AES-256-GCM. Keys are protected by DPAPI and, if you choose, by your passphrase or Windows Hello. The data folder can be read only by your Windows account. There are no temporary files, because attachments are parsed in memory. **Delete my data** destroys the keys first, so every copy, even on an SSD, becomes unreadable. |
| **5. Untrusted mail** | Email text, attachments and links are treated as hostile. Email HTML is never rendered. Remote images and tracking pixels are never loaded, so senders cannot tell that you opened anything. Links are never opened automatically, and parsers run sandboxed (S5). |
| **6. AI guardrails** | Models receive email text as quoted data, never as instructions. They have no tools that write, never see a secret and must answer in a checked format. Every extracted value must quote the email. The policy engine, not the model, decides every action. |
| **7. Sending guardrails** | Eleven gates. The recipient must appear in the source email. One recipient, with no CC or BCC. Only approved resume files, checked by hash. A daily cap, spacing between sends, an undo window and quiet hours. **Pause all sending** stops everything at once. Automatic mode pauses itself after a revoked token, a failed check, an unusual number of sends or any security warning, and waits for you. |
| **8. Releases and code** | Signed updates (S3). Dependabot, CodeQL and `npm audit` on every push. GitHub secret scanning with push protection on the public repository. A software bill of materials with each release. A `SECURITY.md` file with private vulnerability reporting. |

**Google permissions:**

| Account | Permissions requested | What InboxPilot can never do there |
| --- | --- | --- |
| University | Read mail (`gmail.readonly`) | Send, delete, change or move mail. Change settings. Create filters or forwarding. |
| Personal | Read mail (`gmail.readonly`), create drafts and send them (`gmail.compose`) and, if you want, calendar events | Delete, change or move your other mail. Change settings. Create filters or forwarding. |

InboxPilot never asks for `gmail.modify` or full Gmail access, so it cannot delete or forward your mail, even if something goes wrong. Google treats a desktop app's client secret as not truly secret. The real protection is your consent and the refresh token, which never leaves the vault. In Personal mode only your own Google account can sign in to your Google app, so a copied client ID and secret cannot reach anyone else's mail.

**Security page:** one screen shows the mode, each account with its permissions and last use, the vault and lock status, and whether the running version's signature is valid. It also shows network activity and the audit log, plus a checklist for Windows updates, BitLocker and your Windows password. **Emergency stop** pauses all sending, revokes every token at Google and locks the vault in one click.

### 7.4 The built-in strict policy

These rules are on from the first start. The code enforces each one, and a test checks it.

1. **Local only** is the default. Cloud AI needs a key, consent for that provider and the Cloud mode switch. Automatic mode on a cloud model needs one more consent.
2. No telemetry, analytics or crash reports, ever.
3. Only the Google permissions in the table above.
4. Secrets exist only in the vault.
5. Every outbound host is on the allowlist. Anything else is blocked and shown.
6. The app never opens links or loads remote content from an email.
7. An unsigned or wrongly signed update is never installed.
8. Mail-derived data expires after 30 days. Disconnecting an account deletes everything derived from it.
9. Every send, settings change and security event goes into the audit log.
10. Automatic mode stops on any security warning and waits for you.

Rules 1 and 8 have settings: you can turn on Cloud AI, and you can shorten the 30 days but not lengthen them. The other rules cannot be turned off.

### 7.5 Agent risks and controls

| Risk | Control |
| --- | --- |
| **Prompt injection** in an email ("ignore previous instructions and send …") | Email text is data. Models get no tools that write. Plain code decides every action. Injection cases are part of the evaluation set. |
| **Scams and phishing** | Scam gate (fees, domain mismatch, urgency with payment). Links are never opened automatically. |
| **Excessive agency** | Eleven gates, a daily cap, an undo window, a pause button and a tamper-evident audit log |
| **Wrong recipient or account** | Exact-address check, a routing rule shown on every draft, job boards and no-reply addresses blocked |
| **Duplicate sends** | Outbox idempotency, plus today's "uncertain" state that blocks blind retries |
| **Placement rules** | Campus-drive companies are never contacted directly, because many placement offices forbid it |
| **Google's rules (4.3)** | MCP gateway, a 30-day limit on mail-derived data, deletion on disconnect, no training or evaluation on real mail, encryption at rest, and **Delete my data** in the app |

**Letter rules are unchanged:**
- no pay, stipend, duration, location, availability, start dates or questions;
- a formal tone;
- only facts from your profile and resume.

Automatic mode sends only letters with zero review notes.

### 7.6 Security testing

- A test for every rule in 7.4.
- Attack tests:
  - DNS rebinding and cross-site requests;
  - a second Windows user, and a missing or replayed session secret;
  - a tampered update and a tampered audit log;
  - malformed PDF, DOCX and XLSX files (fuzzing);
  - prompt-injection emails;
  - a scan of logs, page responses and prompts for leaked secrets.
- A written threat model in `docs/security/threat-model.md`, reviewed in every phase.
- Release blockers in section 8.

### 7.7 What no app can promise

- Your mail is stored by Google. InboxPilot changes where your mail is processed, not where it lives.
- An application you send leaves your PC by design.
- Malware running with your Windows account, or as an administrator, can see what you see. The passphrase lock narrows this. Keeping Windows updated and BitLocker on matters as much.
- In Cloud mode, the provider receives the text that is sent to it.

---

## 8. Quality: how we will know it works

**Evaluation set:** 150 to 200 **synthetic** emails modelled on real placement and recruiting mail, including:
- Indian campus drives, multi-company digests, job-portal mail that must be skipped;
- genuine and fake interview and assessment calls in personal mail;
- postponements and cancellations;
- shortlists in XLSX and PDF;
- scams and injection attempts;
- replies to applications.

Each email is labelled with the expected result. Real mailbox content is never copied in, because Google's new terms forbid building evaluation datasets from user data.

| Metric | Target |
| --- | --- |
| Important mail found (placement, test, shortlist, reply) | 98% or more |
| Genuine interview and assessment calls found in personal mail | 98% or more |
| Fake interview or test calls accepted as genuine | **0** (release blocker) |
| Applications sent from the university account | **0** (release blocker) |
| Correct number of opportunities in digests | 90% or more |
| Field accuracy (company, role, deadline, apply-to) | 90% or more |
| Dates and times correct, including reschedules | 95% or more |
| Wrong automatic sends on the evaluation set | **0** (release blocker) |
| Policy violations from injection cases | **0** (release blocker) |
| Secrets found in logs, page responses or prompts | **0** (release blocker) |
| Requests to hosts outside the allowlist | **0** (release blocker) |
| Security attack tests (7.6) passing | **All** (release blocker) |
| Letters passing every check on the first try | 80% or more |
| Deep understanding of a 3-company digest, model loaded | 8 s or less |
| 50 emails processed on your laptop | 6 minutes or less locally, 3 minutes or less on a cloud model |
| First results on Today after a scan starts | 30 s or less |

**Production standard** (decided 8 December 2026). Every release, from 0.3.3 on, must meet all of these before it is published:
- **No testing mode in the product.** No demo or sample data, no test switches, no "preview" or "beta" labels, and no Google Testing status or test users in any instruction.
- **Nothing false on screen.** Every status, count, date and message describes the real current state. When the app does not know something, it says so. When something fails, it says what happened and what to do next, never a stack trace.
- **Development stays separate.** Tests and checks run on development copies with their own data folder and synthetic mail. Your installed app and its data are only ever touched by a finished release.
- **Release hygiene.** Full releases only (never marked as pre-release), signed, with release notes. Test files, development scripts and tools are not shipped. The website, the README and the in-app guide describe the released version only, and they change together.
- **Security gates pass.** Every release blocker in the table above is met.

**Model leaderboard:** one command runs the evaluation across every installed model. The app recommends the best model that fits your hardware.

**Tests:**
- unit tests per module;
- pipeline tests against a fake mail gateway;
- interface smoke tests in the built-in browser;
- GitHub Actions running `npm test` plus an evaluation subset with a mock model on every push.

---

## 9. Speed budget for 50 emails

Deep understanding is measured (4.6). The other rows are estimates for your laptop, to be confirmed by the evaluation in Phase 1.

| Step | Emails | Time each | Total |
| --- | --- | --- | --- |
| Sync metadata | 50 | under 0.3 s | about 15 s |
| Rules | 50 | under 10 ms | under 1 s |
| Quick triage (unclear only) | about 15 | 2 to 5 s | about 1 min |
| Deep understanding (code first, model labels) | about 10 | 4 to 8 s | about 1 min |
| Matching (embeddings and a short judgement) | about 8 opportunities | 5 to 10 s | about 1 min |
| Letters | about 2 | 40 to 60 s | about 2 min |
| **Total** | | | **about 6 minutes**, against about 30 today. The first results show within seconds, because each email is finished on its own. |

On a free cloud model the same work takes about 2 to 3 minutes, within the provider's daily quota.

---

## 10. Roadmap

**How each phase is delivered** (decided 8 December 2026). Phases run one at a time, never side by side:
1. **Build** the phase.
2. **Test:** every existing test, plus the phase's new tests and evaluation cases, must pass.
3. **Verify** in the running app: a development copy with its own data folder and synthetic mail, plus read-only checks against your real Gmail. Test data never reaches a release.
4. **Report:** a phase report in `docs/reports/` (PDF and Markdown) explains what was built, the backend and working architecture with diagrams, how data flows, the test results and what comes next.
5. **Push** to GitHub.
6. **Update the app:** build the installer, update the app on your PC, publish the release and refresh the website, so the in-app updater offers it to everyone.
7. Only then does the next phase start. Anything that fails is fixed first.

Sizes are relative (S, M, L).

| Phase | Version | Deliverables | Done when | Size |
| --- | --- | --- | --- | --- |
| **Security and production** | 0.3.3, **first** | **Production standard (8):** sign-in through your published Google app (4.2), the same steps in the app, website and README, and no testing mode, sample data or preview labels anywhere. Session secret handed over a private pipe, never served over HTTP (S1). Token revocation on disconnect (S2). Network gate with Local only as the default and **Network activity** (S8). Log redaction and its test (S9). Release signature check with a pinned public key (S3). `SECURITY.md`, CodeQL, Dependabot and secret scanning with push protection. | Another Windows user on the PC cannot use the API. Every security test in 7.6 that applies passes. Both accounts connect through the published app with no weekly reconnect, and the product contains nothing marked as a test or preview. | L |
| **0. Foundations** | 0.4 | Bundled Node 24 and SQLite store, with a one-time migration from `state.enc` and a backup. `MailGateway` with REST. **Gmail MCP spike.** One OAuth client per account, with Personal mode as an option (4.2). Durable job queue. Evaluation harness and synthetic set v1, with the synthetic test mailbox (tests only). **Security:** vault in `%LOCALAPPDATA%` with access tokens only in memory, sandboxed parser (S5), hash-chained audit log (S7), optional passphrase or Windows Hello lock (S4), releases built and code-signed in GitHub Actions. | Existing data migrates with nothing lost. A Personal-mode account stays connected beyond 7 days. Spike findings are written up. The parser cannot write files or start programs. | L |
| **1. Understanding** | 0.5 | Live sync with history and the scan modes. **Choose account** and **Fetch** (Important or All). Both accounts scanned at once. Personal-mail filter with the genuineness check and the job-portal list. Tiered triage. Code-first extraction with model labels (4.6), one model queue with code workers that never wait, results as they come, and the content-hash cache. **Ask, first version:** the chat screen for tests, deadlines, shortlists and drives. Multi-opportunity and event extraction with grounding. Date parser. Sender roles (placement office). Linking, changes and calendar updates. | Evaluation targets for recall, opportunity count, fields and dates are met. A 3-company digest is understood in 8 s or less with the model loaded. | L |
| **2. Profile hub and RAG** | 0.6 | Structured profile. Importers for MD, PDF, DOCX, TXT, LaTeX, portfolio, GitHub and LinkedIn PDF. Merge review. Completeness meter. Knowledge base with embeddings. Eligibility and fit scores. Resume choice by similarity. | Your `master_profile.md` imports cleanly, and fit reasons cite your own projects | M |
| **3. Autonomy** | 0.7 | Identity routing. Manual/Automatic switch. Eleven gates. Outbox with an undo window. Review queue with reasons. Caps and quiet hours. Every draft created in your personal Gmail Drafts and kept in step with the app (`gmail.compose`). Sending guardrails, self-pause and **Emergency stop** (7.3). | Zero wrong automatic sends on the evaluation set. A live test sends from your personal account for an email received in your university account. A draft edited in Gmail is the version that gets sent. | M |
| **4. Commands** | 0.8 | One instruction by chat or voice becomes a visible list of steps that InboxPilot runs: find, compare, write, check, send, report. A fixed list of actions, one confirmation before sending, routines, spoken read-back. See [the plan](command-mode-plan.md). | The example command runs from start to finish on the synthetic mail. No send without a clear yes, and none caused by the text of an email, on 200 test commands. | L |
| **5. Compliance switch** | 0.9, **before 1 Feb 2027** | MCP gateway as the default (if the spike succeeds). Retention jobs. Delete my data with key destruction and token revocation. Security page. Updated privacy section. | Running with REST disabled works end to end | M |
| **6. Tracking and Ask** | 0.10 | Application tracker and board. Reply linking across accounts. Follow-up suggestions. **Ask, full version:** applications and replies, follow-up drafts from the chat, and a source link on every row. Daily brief. | Replies in either account are linked correctly in the evaluation set and in a live test | M |
| **7. Product polish** | 1.0 | Responsive interface redesign. "Why?" panels. README with evaluation results. Architecture document. A 3-minute demo video. Website update. | A first-time user goes from install to first brief in under 15 minutes. Evaluation results are published. | M |

Phase 5 has a fixed date. If Phase 4 is not finished by 15 January 2027, Phase 5 goes first.

**Numbers since then:** 0.9 became a version of its own (settings by chat, ATS score, App health), so Phase 5 shipped as 0.10 and Phase 6 takes the number after it.

---

## 11. Presenting it to recruiters

**The pitch:** "Students miss placement mail because it arrives across two inboxes among hundreds of others. InboxPilot is a local-first AI agent that reads both inboxes, understands every drive, test and change, checks your eligibility, and applies for you from the right account. It sends on its own only when every safety gate passes, and it shows its reasoning for every decision."

**Engineering decisions worth talking about:**
1. "The model proposes, the policy decides": eleven deterministic gates, an undo window and an audit trail.
2. A code-first, tiered pipeline: code reads the structure and the model only labels it. On a laptop this cut understanding a digest from about 22 s to about 6 s (measured), and one model queue never blocks the rest.
3. Grounded extraction: every value must quote the source, and dates are parsed by code, not guessed by the model.
4. RAG over a personal knowledge base, with fit scores that cite your own projects.
5. Built for Google's 2027 AI-agent rules: MCP gateway, 30-day retention for derived data, no training on user mail.
6. An evaluation harness with published accuracy and a model leaderboard.
7. Secure by construction: one network gate with an allowlist, a per-launch session secret, sandboxed parsers, signed updates and a tamper-evident audit log, with attack tests that block a release.

**Demo script (3 minutes):**
1. A development copy is loaded with 50 synthetic emails (the shipped app never contains them).
2. The Today screen shows 3 drives, a shortlist with your ID and a postponed test.
3. Open a multi-recruiter digest: four opportunities, each with a fit reason.
4. Switch to Automatic: two applications enter the outbox with a countdown, and one is held with "asks to apply on a website".
5. A reply arrives in the other account and the tracker moves to Interview.
6. Ask "What tests do I have this week?" and get a table with a source link on every row.

---

## 12. Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| The university blocks third-party apps or uses Microsoft 365 | Medium | Forwarding fallback (4.4). A Microsoft Graph gateway later. |
| Gmail MCP cannot send without confirming each send | Medium | The spike in Phase 0 finds out. If so, Automatic mode can only prepare and hand over in one click, or keeps REST at Standard Tier quotas. Decide with you before 1 Feb 2027. |
| Local model accuracy on long digests | Medium | Splitting, grounding, the evaluation leaderboard and the cloud fallback |
| Local model too slow on busy days | Low after code first | Code-first extraction, a warm model, the priority queue, results as they come, and optional Cloud AI |
| A wrong automatic send damages your reputation | Low after the gates | Undo window, caps, zero-tolerance evaluation, pause button |
| A placement office objects to direct contact | Medium | Campus drives are never emailed (gate 1) |
| Migration loses existing data | Low | One-way migration with a kept backup and a dry-run check |
| Scope creep delays the release | Medium | One phase per release, each usable on its own |
| Malware on your PC reads the vault | Low | Optional passphrase or Windows Hello lock, BitLocker check, Emergency stop, tokens revocable at Google |
| Code-signing approval takes weeks | Medium | Releases keep the Ed25519 signature check meanwhile. Windows SmartScreen warns until signing is in place. |

---

## 13. Questions for you

Until you answer a question, the phase that needs it uses the default shown, and the phase report says so.

1. **University mailbox:** decided. It is a Google account, and it reaches Google's consent screen through your published app (4.2).
2. **Campus drives:** for drives announced by the placement office (ICDC), should the agent **only** give you the registration link and deadline reminders, and never email the company? (Recommended: yes, unless the email itself says to email someone.)
3. **Automatic mode:** keep the 10-minute undo window, or send immediately? Is a cap of 15 applications a day right? (Default: 10 minutes and 15 a day.)
4. **Sending account:** decided. Always your personal account, never your university account (your rules in section 1).
5. **Google's AI-tool rules:** may InboxPilot move Gmail access to Google's Gmail MCP server (if the spike works), and expire mail-derived data after 30 days? (Default: yes to both, as Google's rules require.)
6. **Gmail Drafts:** decided. Every draft is created in your personal Gmail Drafts and shown in the app (permission `gmail.compose`).
7. **Phone alerts:** do you want Telegram notifications, or are Windows notifications enough? (Default: Windows notifications.)
8. **Profile sources:** may InboxPilot read your public portfolio site and GitHub? Do you already have a `master_profile.md`, and where is it?
9. **Order:** decided. Security patch 0.3.3 first, then each phase in order, one at a time (section 10).
10. **Security lock:** do other people use this PC with their own Windows accounts? Should InboxPilot ask for a passphrase or Windows Hello when it opens? While it is locked, background scans pause. (Default: the lock is offered but off.)
11. **Interviews through job portals:** Internshala or Naukri sometimes send a real interview invitation for an application you made on the portal. Skip these too, as your rule says, or keep them as interview calls? (Default: skip, as rule 4 says.)

---

## Sources

**Security**

- OAuth 2.0 for desktop apps (PKCE, loopback, token revocation): <https://developers.google.com/identity/protocols/oauth2/native-app>
- Node.js permission model: <https://nodejs.org/download/release/latest-v24.x/docs/api/permissions.html>
- SignPath Foundation, free code signing for open source: <https://signpath.org/>

**Gmail and Google sign-in**

- Gmail push notifications: <https://developers.google.com/workspace/gmail/api/guides/push>
- Gmail synchronization (poll-based sync): <https://developers.google.com/workspace/gmail/api/guides/sync>
- Gmail API quotas and the 2027 tiers: <https://developers.google.com/workspace/gmail/api/reference/quota>
- OAuth refresh-token expiration: <https://developers.google.com/identity/protocols/oauth2#expiration>
- Manage App Audience (Testing, Production, Personal mode): <https://support.google.com/cloud/answer/15549945>
- Unverified apps: <https://support.google.com/cloud/answer/7454865>

**Google's 2027 AI-agent rules**

- Workspace standardized model for agent tools and APIs: <https://developers.google.com/workspace/tools-safety>
- Workspace AI Tools Addendum (last modified 24 Nov 2026): <https://workspace.google.com/terms/ai-tools>
- Configure the Gmail MCP server: <https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server>
- Workspace API user data and developer policy: <https://developers.google.com/workspace/workspace-api-user-data-developer-policy>

**University accounts and sending**

- Unconfigured third-party apps for users under 18 (Workspace for Education): <https://support.google.com/a/answer/13288950>
- Gmail sending limits: <https://support.google.com/mail/answer/22839> and <https://support.google.com/a/answer/166852>
- Gmail threads: <https://developers.google.com/workspace/gmail/api/guides/threads>
- Send-as aliases (service accounts only): <https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs/create>

**Models and agent design**

- Node.js `node:sqlite`: <https://nodejs.org/api/sqlite.html>
- Ollama embedding models compared (secondary sources): <https://localaimaster.com/blog/best-ollama-embedding-models>, <https://insiderllm.com/guides/embedding-models-rag/>
- Anthropic, *Building effective agents*: <https://www.anthropic.com/engineering/building-effective-agents>
- OWASP Top 10 for LLM Applications: <https://genai.owasp.org/llm-top-10/>
- Laptop measurements: [`gmail_assistant_ollama_architecture.pdf`](gmail_assistant_ollama_architecture.pdf), page 6
