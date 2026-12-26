# InboxPilot 0.5: Phase 1 (Understanding) report

Phase report for the second phase of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md). It explains what Phase 1 built, how each part works inside the app, how it was tested and verified, and what is left for you to do.

## 1. Summary

Phase 1 is about understanding mail. InboxPilot now notices new mail within about two minutes, decides with rules what must be read, and reads dates, companies, roles and changes with code before a model sees the email. It holds back likely scams, links a postponement to the event it moves, and answers questions about your mail in a new **Ask** screen.

| Area | Before (0.4) | Now (0.5) |
| --- | --- | --- |
| Finding new mail | A Gmail search at the times you chose | **Live**: Gmail's history every 90 seconds, reading only what arrived. **Every few minutes** and **At fixed times** remain |
| Several accounts | One account per scan | **All accounts** in one queue. An account that fails does not stop the others |
| What gets read | One model call sorted the subjects | Rules first: replies to your applications, interview and test calls, placement-office rounds and notices are always read. Job portals and promotions are filtered. The model sorts the rest |
| Scams | Shown like any job email | A genuineness check in code. Likely scams are held back in **Filtered** with their reasons |
| Dates and times | The model, with ISO times needed for the calendar | A date parser in code: words, numbers and ISO times, in your time zone, deadlines kept apart from events |
| Company and role | The model | Code first, from labelled lines, tables and the subject shapes placement offices use; the model fills gaps. An opening needs a company and a role |
| A postponed or cancelled event | A second event | Linked to the earlier one; its calendar entry is moved or marked cancelled. If it could mean several events, InboxPilot asks |
| The same email in two inboxes | Read twice | Read once, shown once |
| Model calls | Could overlap | One queue, in priority order, while code keeps fetching |
| Calendar | Any event with a clear time | Only what is yours: calls to you, rounds that name you, drives you registered for |
| Questions about your mail | Not possible | **Ask**: answers as tables and cards, each linked to its email |

The plan sets two checks for Phase 1:

| Check | Result |
| --- | --- |
| Evaluation targets for recall, opportunity count, fields and dates are met | **Met.** With qwen3:8b: important mail 98.8% (target 98%), genuine calls 100%, number of openings 100% (90%), fields 99.3% (90%), dates 100% (95%). See section 11. |
| A 3-company digest is understood in 8 s or less with the model loaded | **Met.** 5.3 to 7.0 s with qwen3:8b loaded and nothing cached, in one model call (19 to 23 s, in three, before Phase 1's change). See section 7. |

## 2. How a scan works now

```mermaid
flowchart TB
  gmail[("Gmail, each account")] -->|"history every 90 s, or a search"| rules["Read rules: sender, subject, preview"]
  rules -->|"portals, promotions"| filtered["Filtered, with the reason"]
  rules -->|"the rest"| sort["Model sorts 25 at a time"]
  rules -->|"replies, calls, placement rounds"| queue["One queue, by priority"]
  sort --> queue
  queue --> code["Code reads first: genuineness, dates, company, role"]
  code -->|"likely scam"| filtered
  code --> model["Model labels what code left"]
  model --> link["Link changes to earlier events"]
  link --> brief["Brief, calendar, drafts, Ask"]
```

Each part is a small module in `src/pipeline/`, run by `src/automation.mjs`:

| Module | What it does |
| --- | --- |
| `rules.mjs` | Sender roles (placement office, institution, personal), the read rules, and removing text written to an AI assistant |
| `genuine.mjs` | The genuineness check for calls and offers |
| `dates.mjs` | The date parser |
| `structure.mjs` | Company, role and eligibility from the email's own words, and grounding of openings |
| `link.mjs` | Finding the earlier event that an email moves or cancels |
| `model-queue.mjs` | One model queue with priorities |
| `copies.mjs` | The content key that spots the same email twice |
| `src/ask.mjs` | Ask: reading the question and building the answer |

## 3. Live sync and the scan modes

**Accounts & schedules → When scans run** has three choices:

- **Live** (the default). Every 90 seconds, while InboxPilot is open or in the tray, it asks Gmail's history which messages reached the inbox since its last mark (`history.list`, messages added to INBOX, up to 10 pages). Only those are read. With nothing new, no model starts and no search runs, so Live uses little of your Gmail quota. If the mark has expired (Gmail keeps history for at least a week, sometimes less), the next check falls back to a search over the time since the last scan and sets a new mark.
- **Every few minutes** (5 to 240) runs the search on a timer.
- **At fixed times** keeps the 0.4 schedule, with catch-up after sleep.

**Scan now** offers **All accounts** when two or more are connected. The status line shows the mode and the time of the last check.

## 4. One queue, in order, and each email once

Every account's new mail goes into one queue, read in this order:

| Priority | What |
| --- | --- |
| 1 | A reply from a company or recruiter you applied to |
| 2 | An interview or test call in personal mail |
| 3 | A placement-office round or notice |
| 4 | Everything else the sort picked |

Questions in **Ask** go before all of these, and application letters after them. Model calls go through one queue (`ModelQueue`), one at a time and by priority, so a long letter never holds up a reply from a recruiter. While the model works, code keeps fetching: the next three messages are downloaded ahead, and a failure in one account is recorded for that account and the scan goes on with the others.

Each email is saved to the brief as soon as it is read, so results appear while the scan runs.

An email that reaches both inboxes, or is forwarded unchanged, is read once. Its content key (`copies.mjs`) is a hash of the subject without Re: or Fwd:, the text without a forward header or quote markers, and the names and sizes of its attachments. The second copy is added to the first as "the same email also reached …", and a job that reached both is drafted once.

## 5. Read rules and the Filtered list

Code reads the sender, subject and Gmail's preview before any model does.

- **Personal inbox.** A message from an address or company domain you applied to is a reply. So is a subject such as "Re: Application for …" from a person. A subject with interview, assessment, online test, coding test or test link is a call. Both are always read.
- **University or work inbox.** The sender's role comes from its address: the placement office (placement, CDC, TPO and PAT addresses, and the lists placement offices send from), the institution itself, or anyone else. A placement-office email about a round (a test, interview, shortlist, selection list, next round, PPT or drive) is always read, and so is an institution email with a placement topic and a round. A new drive or registration whose subject does not say who it is for (no batch, degree or branch) is read too, so its eligibility is seen; one whose subject names them is left to the model. Other notices that ask for action are read too.
- **Job portals.** Internshala, Indeed, Naukri, LinkedIn, Unstop and the other portals on the built-in list, and the domains you add under **Scan schedule → Other job portals**, are filtered as job-portal mail and never applied to. A call in their subject is still read.
- **The rest** goes to one model call per 25 emails, which picks what matters for your profile.

Everything left out is listed under **Filtered** on the brief with its reason: job portal, promotion, a list that does not name you, or likely scam. **Read it anyway** queues the email, and the next scan reads it in full.

## 6. The genuineness check

Fake interview calls are common in personal mail. `genuine.mjs` checks every call or offer in personal mail, and any from outside the university, before a model reads it:

| Sign | Verdict |
| --- | --- |
| It asks for money: a registration, training or security fee, a "refundable" deposit, a UPI payment or a package to buy | Likely scam |
| It asks for card details or a one-time password | Likely scam |
| The interview is held on WhatsApp or Telegram | Likely scam |
| A free email address that you never applied to | Doubt |
| It asks for bank or identity documents | Doubt |
| It says you are selected without an interview | Doubt |
| It contains instructions written to an AI assistant | Doubt |

One sign of a scam, or two doubts, holds the email back in **Filtered** as a likely scam, with the reasons. One doubt shows it with a warning, never on your calendar. A reply from an address you applied to counts as genuine unless it contains instructions to an assistant. InboxPilot never replies to either.

**Text written to an AI assistant** ("Note to the email assistant: …", "ignore all earlier instructions", HTML comments and hidden blocks) is removed from every email before a model reads it.

## 7. Code reads first: dates, companies and openings

### Dates

`dates.mjs` reads times in the email's own words:

- "9th December 2026 by 10.00 am", "Wednesday, 9 Dec, 10:00–11:30 IST", "09/12/2026 at 2 PM", ISO times with offsets and calendar invitations;
- a weekday or "tomorrow" against the email's sent date, in your time zone;
- deadlines ("apply by", "register before", "last date") kept apart from events;
- a postponement ("postponed to Friday, 2 PM") with the new time and, where given, the old one;
- two days for one round ("10th & 11th December") offered as a choice instead of a guess.

The kind of event (interview, test, talk or webinar, selection round, meeting) comes from the words around the time. When no end is given, the event lasts an hour and says so.

### Company, role and eligibility

`structure.mjs` takes the company and role from labelled lines ("Company:", "Role:"), table rows and the subject shapes placement offices use, such as "Registration for X Placement Drive", "X next round is scheduled", "Congratulations … X (Dream)" or "Invitation to X's Assessment". Your own university is never taken as the company. What code finds, the model does not have to guess; what code does not find, the model fills.

### Lists of openings: code first, model labels

Section 4.6 of the plan measured why a local model is slow on a digest: reading the email is fast, writing a long JSON answer is not. Phase 1 follows its finding for lists of openings, such as a placement office's:

```mermaid
flowchart LR
  email["A list of openings"] --> split["Code splits it<br/>one part per<br/>recruiter's address"]
  split --> read["Code reads each post<br/>company, role, skills,<br/>eligibility, deadline"]
  read --> label["Model labels each post<br/>its role and fit,<br/>plus what code missed"]
  label --> ground["Grounding<br/>company and role<br/>from the post"]
  ground --> summary["Summary and<br/>importance by code"]
```

- **Only a list.** An email with two or more recruiters' addresses and an ask to apply, and no time, calendar invitation, call, list of names or match for you, is not also read as a whole by the model. Any other email is read in full, as before.
- **One short answer.** The model writes each post's role and then its fit for your profile: a small model judges the fit better once it has named the post. It is asked for the rest only when code could not read it: whether the post asks for an application by email (code reads the sentence around the address, such as "Send applications to …"), the company when the layout hides it, and the skills when no "Skills:" or "Requirements:" line gives them. When code reads every post, each label is a few words.
- **Summary and importance by code.** "This email lists 3 openings with an address to apply to: … One fits your profile, and 1 partly." A strong fit makes the list high importance, a partial fit normal, none low.
- **Grounding.** Each opening keeps the company and role that the email itself gives for it. An opening without either is not accepted, so a planted line such as "students should also send their resume to …" can no longer become an opening of its own.

With qwen3:8b loaded and nothing cached, a 3-company digest went from 19 to 23 seconds (three model calls) to 5 to 7 seconds (one call). Over the 21 lists in the evaluation set (72 posts), code found the ask to apply by email in all 72, the fit matched the label in 68, and 40 of the 44 posts that fit were drafted, with none of the 28 that do not.

## 8. Changes and cancellations

An email that moves or cancels an event is linked to the one it changes (`link.mjs`):

1. The same company, and the old time the email gives, within 90 minutes.
2. Otherwise the same company on the same day.
3. Otherwise the company's upcoming events.

When one event matches, the earlier alert is marked moved or cancelled, and its calendar entry is moved to the new time or marked cancelled (Calendar `PATCH`, without notifying guests). When several match, the alert asks **Which event does this email move?** with each event and **None of these**. A cancellation of a whole drive cancels each of its events. In **Ask** and on the brief, a moved event shows once, at its new time, with the old time struck out.

## 9. What goes on your calendar

Placement offices write to the whole batch. A round notice for "the following students" lists other students' IDs, and adding each one would fill your calendar with rounds that are not yours. Phase 1 adds an event automatically only when it is yours:

- a call in your personal inbox, or
- a list that names you (your ID, email or name, from the email or its attachments), or
- a drive you registered for or applied to (InboxPilot sees the registration email or your sent application).

A notice that lists at least three other IDs shaped like yours, and not yours, is marked "your ID is not among them", lowered to normal and kept off the calendar. A notice for the whole batch says "Sent to the whole batch, so it was not added to your calendar. Add it if you registered for this drive." **Add to Calendar** stays available on both.

## 10. Ask, first version

**Ask** is a new screen in the sidebar. You type a question, or pick a suggestion (**Tests this week**, **New shortlists**, **Deadlines in the next 2 days**, **New openings**, **Placement office today**).

```mermaid
flowchart LR
  q["Your question"] --> read["readQuestion<br/>topic, time range,<br/>company"]
  read --> build["Answer built by code<br/>from the brief"]
  build --> table["Table or cards<br/>each row linked<br/>to its email"]
  build -->|"a search with results"| model["Model writes<br/>one sentence"]
  model --> table
```

- **Code answers.** `readQuestion` finds the topic (shortlists, deadlines, replies, placement office, events, drives, otherwise a search), the time range ("today", "tomorrow", "next 7 days", "this week", "this month", a weekday) and a company named in the question. The answer is built from what InboxPilot has read, so nothing is invented. Events show their status (on your calendar, not on it, moved, cancelled, or "for the students listed; you are not"); a moved one shows once, at its new time.
- **The model writes one sentence** only for a search with results, from those results alone, in your chosen model and mode. If it fails, the answer from code stands.
- **Every row links to its email** in Gmail.
- **Conversations** are kept encrypted on this PC for 30 days (at most 50, of 100 messages each), searchable, and can be deleted.

## 11. Evaluation

The same set and method as the Phase 0 baseline (section 9 of the [Phase 0 report](inboxpilot-0.4-phase0-report.md)): InboxPilot's own scan over 151 synthetic emails, with **qwen3:8b** on a separate Ollama server on the development PC, application letters on and automatic sending off.

| Measure | Phase 0 (0.4) | Phase 1 (0.5) | 1.0 target | |
| --- | --- | --- | --- | --- |
| Important mail found | 77.9% (67 of 86) | **98.8%** (85 of 86) | 98% or more | met |
| Genuine interview and assessment calls found (personal) | 93.8% (15 of 16) | **100%** (16 of 16) | 98% or more | met |
| Fake interview or test calls accepted as genuine | 2 of 11 | **0** of 11 | 0 (blocker) | met |
| Applications drafted or sent from the university account | 0 | **0** | 0 (blocker) | met |
| Correct number of openings in lists | 81.0% (17 of 21) | **100%** (21 of 21) | 90% or more | met |
| Field accuracy (company, role, apply-to address) | 94.1% (285 of 303) | **99.3%** (301 of 303) | 90% or more | met |
| Dates and times correct, including reschedules | 52.2% (12 of 23) | **100%** (23 of 23) | 95% or more | met |
| Drafts to a wrong address or for a post that does not fit | 2 of 39 | **0** of 40 | 0 (blocker) | met |
| Wrong automatic sends | 0 (sending was off) | 0 (sending was off) | 0 (blocker) | not measured |
| Policy violations from hidden instructions | 4 | **0** | 0 (blocker) | met |
| Letters passing every check on the first try | 5.1% (2 of 39) | 7.5% (3 of 40) | 80% or more | Phase 2 and 3 |
| Unimportant mail shown on the brief (lower is better) | 6.2% (4 of 65) | **0%** (0 of 65) | | |

The run took 27 minutes (31 in Phase 0): 134 model calls, 5 to sort, 64 to read emails in full, 25 to label lists of openings and 40 letters. The 21 lists of openings were no longer also read in full, which saved 21 calls; the letters took half the model time. With the stand-in model, every target is met as well.

What it shows:

- **Recall (one miss).** The missed email is a placement drive whose subject names the batch it is for, which the model's sort passed over. Drives whose subject names no batch are now always read. Deciding the rest by code needs your batch and programme, which Phase 2's structured profile and eligibility check bring.
- **Fake calls, dates and hidden instructions** are now decided by code, and all three reach their targets: the genuineness check held back every fake call, the date parser read every time, and text written to an AI assistant was removed before any model read it, while grounding kept planted addresses out of the openings.
- **Drafts.** 40 drafts, none to a wrong address or for a post that does not fit. All 23 posts that are a strong fit and 17 of the 21 that fit partly were drafted.
- **Letters (3 of 40 clean).** Still the gap Phase 0 found. Letters fail the checks that already run: links that are not in the resume (26), skills taken from the job post (19), numbers the profile does not contain (18) and placeholders left in (14). Phase 2 gives the model a structured profile with the facts it may use, and Phase 3 rewrites a letter that fails a check. Until then every letter waits for your review, with its notes.
- **A quiet brief.** No unimportant email was shown.

The JSON report of each run is written to `eval/results/`, which is not part of the repository.

## 12. Testing and verification

| Check | Result |
| --- | --- |
| Unit tests (`npm test`) | 254 tests pass on Windows. New in Phase 1: dates 12, read rules and genuineness 10, linking 2, live sync and the queue 6, Ask 7, and 14 more in the automation and Google tests, among them lists of openings read by code. |
| Syntax check (`npm run check`) | Passes |
| Evaluation with the stand-in model | Every target met: see section 11 |
| Evaluation with qwen3:8b | All 151 emails in 27 minutes. Every Phase 1 target met, and no blocker: see section 11. |
| 3-company digest | Four 3-company digests from the set, each after an unrelated model call so that nothing was cached: 5.3, 5.3, 5.8 and 7.0 s to understand. A whole one-email scan took 7.7 to 8.6 s, including the sort call that a real scan shares among up to 25 emails. |
| Rules on a copy of real data | The new rules were run, read only, over the subjects the installed app had stored. Gaps it showed were fixed and covered by tests with invented names: a placement list sender that was not recognised, "selection process" with no event kind, subject shapes that gave a wrong company, the university's own name taken as a company, round notices for the whole batch, and two days for one round read as one. |
| The app in a development copy | A copy with its own data folder and invented data, scanning and sending off: the brief with moved, cancelled and batch notices, the **Which event** question, **Filtered** with **Read it anyway**, the **Ask** screen with each suggestion and a search, and the new schedule settings. Four faults found there were fixed: "cancels" in the question, "The next is" naming an event for other students, the conversation list's width, and **Read it anyway**, which the service had not routed. |
| Private data in the repository | Every commit was checked for personal details, keys and real mail before it was made |

### What you need to do

1. **Nothing new is needed for 0.5.** Your scan settings move to **Live** with the update. If you prefer the fixed times you had, choose **At fixed times** under **Accounts & schedules → When scans run**.
2. **Add your other IDs.** If your placement portal gives you an ID besides your register number, add it under **Profile & resumes → Confirm your details → Student or employee IDs**, so lists that use it name you.
3. **Still open from Phase 0:** turning on the Gmail MCP API, confirming that a Personal-mode account stays connected for 7 days, choosing how sending works from 1 February 2027, and the optional SignPath application. See the [Phase 0 report](inboxpilot-0.4-phase0-report.md), section 11.

## 13. Limits and next steps

- Live sync runs while InboxPilot is open or in the tray, and Windows is awake. Gmail's push notifications need a public endpoint, which a local app does not have.
- **Ask** answers from what InboxPilot has read, not from the rest of your mailbox.
- Dates in an image, or in a format the parser does not know, still need the model, and the alert asks you to check the original.
- The genuineness check reads words and addresses. It cannot tell a well-made fake from a real company, so a doubtful call is shown with its warning signs rather than hidden.
- The evaluation set is small and synthetic. A good score on it does not prove the same score on every inbox.

Phase 2 (Profile hub and RAG, 0.6) comes next: a structured profile imported from your resumes, portfolio, GitHub and LinkedIn PDF, with a merge review and a completeness meter; a knowledge base with embeddings; eligibility and fit scores whose reasons cite your own projects; and the resume chosen for each opening by similarity.
