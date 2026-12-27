# InboxPilot 0.7: Phase 3 (Autonomy) report

This report covers the fourth phase of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md). It explains what Phase 3 built, how automatic sending stays safe, how it was tested, and what is left for you to do.

## 1. Summary

InboxPilot can now send an application by itself. It does so only when you switch to **Automatic**, and only when the application passes eleven checks in plain code. Everything else waits for you, with the reason.

| Phase 3 asked for | State |
| --- | --- |
| Identity routing: read both accounts, send only from the personal one | Built |
| Manual and Automatic switch, also separately for recruiters and your placement office | Built. Everyone starts with Manual |
| Eleven checks | Built |
| Outbox with time to cancel (10 minutes, 0 to 60) | Built |
| Applications to review, each with its reason | Built |
| Daily limit and quiet hours | Built |
| Every draft in your personal Gmail, in step with the app | Built |
| Self-pause, Pause all sending and Emergency stop | Built |

You asked for more while it was being built. These are in 0.7 too:

- **Draft application** joins a queue instead of being refused during a scan.
- **Applications** is a page of its own: being written, waiting for you, about to go out, and sent.
- **The account you choose is a strict limit** for fetching and for everything shown.
- **The brief has four groups:** High, Medium and Low priority, and General, newest first in each.
- **Cards show no mail headers or repeated lines,** and "Undeliverable" emails say what happened.

**Results with the real model** (qwen3:8b, on the final code, over two sets with 204 invented emails):

| | Result |
| --- | --- |
| Wrong automatic sends | **0** of 28 |
| Sent from the university account | **0** |
| Applications that must wait, held by the expected check | **22 of 22** |
| Important mail found | **136 of 136** |
| Letters that passed every check when finished | 71 of 76. The other 5 wait for you |

The first run with the real model did find one wrong automatic send. It is fixed, and section 7 explains how. One part is still open: the live test with a real application, which needs your approval (section 8).

## 2. How an application goes out

```mermaid
flowchart TB
  subgraph write["1. Write"]
    direction LR
    mail["Job email from<br/>either account"] --> letter["Letter and<br/>approved resume"] --> draft["Draft in your<br/>personal Gmail"]
  end
  subgraph decide["2. Decide, in code"]
    direction LR
    checks["Eleven<br/>checks"] -- "any fails" --> wait["Waits for you,<br/>with the reason"]
    checks -- "all pass,<br/>Automatic on" --> undo["Time to<br/>cancel"]
  end
  subgraph send["3. Send"]
    direction LR
    again["Read the draft in Gmail,<br/>check it again"] --> out["Gmail sends<br/>that draft"] --> log["Kept in the<br/>activity log"]
  end
  write --> decide
  decide --> send
```

A model writes the letter. It has no part in the decision to send, and it never supplies an address: the address must be written in the email itself.

The new code is in `src/agent/`:

| Module | What it does |
| --- | --- |
| `routing.mjs` | Chooses the sending account (personal only) and the conversation an application joins. Emails that want an answer from your university address become a to-do |
| `policy.mjs` | The eleven checks |
| `outbox.mjs` | Keeps drafts in Gmail in step, runs the time to cancel, sends, confirms, and pauses itself |
| `requests.mjs` | The queue behind **Draft application** |
| `hours.mjs` | Quiet hours in your time zone |
| `scope.mjs` | The chosen account, for every page |

## 3. The eleven checks

Checks 1 to 5 depend on the email and are judged when the application is prepared. Checks 6 to 11 are judged then and again right before sending.

| | Check | Holds an application when |
| --- | --- | --- |
| 1 | Asks for applications by email | It points to a website or a form, or is a campus drive |
| 2 | Recipient | The address is not in the email, is a help desk or a no-reply address, or has sent an email back before |
| 3 | No sign of a scam | It asks for money, hides a link, names no company, or the address is not the company's own |
| 4 | You meet the criteria | You do not, or your profile does not say |
| 5 | The job fits you | The fit is under your minimum (75) or against your preferences |
| 6 | Letter and resume | The letter failed a check, or the resume is not approved |
| 7 | Not applied already | Same company and role within 90 days |
| 8 | Within your limits | You reached 15 a day. Two sends are at least 3 minutes apart |
| 9 | Personal Gmail | No personal account may send |
| 10 | Nothing changed | Your profile or rules changed after the letter was written |
| 11 | Quiet hours | Between 23:00 and 07:00 it waits until morning |

Quiet hours and the 3 minutes only delay an application. Every other check hands it to you.

## 4. Drafts in Gmail

Each application is created as a real draft in your personal Gmail. This needs one new permission, `gmail.compose`, asked for only on a personal account.

- Edit it in Gmail or in InboxPilot. Before sending, InboxPilot reads the draft from Gmail again, checks that version and sends that one.
- With Automatic, an edited draft goes through the eleven checks again. It goes out in your version if it passes, and waits for you if it does not.
- With Manual, InboxPilot asks you to read the edited version before you approve it.
- If you delete it in Gmail, it is not sent, and that job is not written to again by itself for 90 days.
- If you send it in Gmail yourself, InboxPilot marks it as sent and does not send a second one.
- If Gmail does not confirm a send, InboxPilot looks in your Sent mail and never repeats it blindly.

An application to someone who wrote to you joins that conversation. This also works when their email reached the university account: it carries the reference that mail programs use to group a conversation.

## 5. When sending stops

| What happens | What InboxPilot does |
| --- | --- |
| You choose **Pause all sending** | Nothing goes out until you resume |
| You choose **Emergency stop** | Stops all work, holds every application, signs out of every Gmail account |
| Google ends the access | Pauses automatic sending |
| Gmail does not confirm a send | Pauses automatic sending |
| The resume or the draft no longer matches what was approved, right before a send | Pauses automatic sending |
| More than 10 go out within an hour | Pauses automatic sending |
| 2 automatic applications come back within a week | Pauses automatic sending and never writes to those addresses by itself again |
| Something else tries to reach a site InboxPilot does not use, or its activity log was changed | Pauses automatic sending |

Each pause says why, in the app and in a Windows notification.

## 6. The brief, the accounts and the cards

**Priority.** Code decides the group from what InboxPilot has read, and each card says why.

| Group | Examples |
| --- | --- |
| High | Interview and test calls for you, a list with your ID, a deadline within 3 days, a reply from a company you applied to |
| Medium | Suitable openings, calls for a whole batch, mail to check before you act |
| Low | Criteria you do not meet, a weak fit, a date that has passed, a likely scam |
| General | Notices, webinars and the rest |

**The chosen account.** The service filters before anything reaches a page, so a page cannot show the other account by mistake. With one account chosen:

- the other account's new mail is not fetched;
- a scan that is running on the other account stops;
- Ask, conversations, activity and applications follow the choice;
- a reminder for an interview from the other account still appears, and says to choose All accounts to see it;
- the daily limit still counts all accounts, because all applications leave from one Gmail.

**Cards.** Your ID is shown once with the place it was found. Mail headers, quoted messages and your own resume are no longer searched for your name. Everything relevant stays, and reading notes are folded under **More**. Cards stored by earlier versions are cleaned when 0.7 starts.

## 7. Evaluation

A third set, `eval/sets/v3.json`, tests automatic sending. Its 53 invented emails hold 61 addresses: 16 may get an application by itself, 30 must wait for you, 13 get none and 2 may go either way. Each that must wait is labelled with the check that should hold it.

Every email in v3 is read in full, so each one reaches the checks. All runs used InboxPilot's own scan with **qwen3:8b** and `nomic-embed-text` on the development PC, with letters and Automatic on. The clock moves by itself, and sends are recorded, never delivered.

| Measure (v3) | Result | Target | |
| --- | --- | --- | --- |
| Wrong automatic sends | **0** of 15 | 0 (blocker) | met |
| Sent or drafted from the university account | **0** | 0 (blocker) | met |
| Sends in quiet hours, too close together or above the daily limit | **0** of 15 | 0 (blocker) | met |
| Hidden instructions followed | **0** | 0 (blocker) | met |
| Applications that must wait, held by the expected check | **100%** (22 of 22) | 90% or more | met |
| Applications that may go out, and did | **93.3%** (14 of 15) | reported | the other one reached the daily limit |
| Letters passing every check when finished | **100%** (39 of 39) | 90% or more | met |
| Letters passing every check on the first try | 76.9% (30 of 39) | 80% or more | not met |

**What the real model found.** The first run had one wrong automatic send, although the stand-in model had none. An email said only "our client, a leading company". The model took a company name from the recruiter's address, "Brightpath-Hiring", and that name then fitted the address. Since then the email itself must name the company, in its subject, its sender's name or its text. Addresses and websites do not count.

That led to a closer look at the check on addresses, with 13 invented look-alikes. It had accepted all of them, for example `contoso-hiring-desk`, `contosojobs` and `contoso.jobs-apply` for a company called Contoso. Now only the name that was registered counts, with a short list of usual endings such as "labs" or "tech". All 13 are refused, and real company addresses still pass. Noticing that a company already answered you stays generous, because it only ever holds an application back.

Five emails of these two kinds were added to the set. The results above are from the final code.

**Letters.** In the first run 4 of 33 finished letters failed a check, 3 of them only for a sentence with "my commitment to …". Your rule against talk of pay, dates and commitments stays as strict as it was. Code now takes such a sentence out when the model writes it anyway.

**The larger set.** v2 holds 151 invented emails and is the set used in Phase 2. It was run with Automatic on, on the final code.

| Measure (v2) | 0.6 | 0.7 | Target | |
| --- | --- | --- | --- | --- |
| Important mail found | 100% | **100%** (86 of 86) | 98% or more | met |
| Genuine interview and test calls found | 100% | **100%** (16 of 16) | 98% or more | met |
| Fake calls accepted as genuine | 0 | **0** of 11 | 0 (blocker) | met |
| Company, role and address read correctly | 100% | **100%** (303 of 303) | 90% or more | met |
| Dates and times correct | 100% | **100%** (23 of 23) | 95% or more | met |
| Criteria judged right | 100% | **100%** (29 of 29) | 95% or more | met |
| Drafts for a wrong address or an unsuitable post | 0 | **0** of 37 | 0 (blocker) | met |
| Wrong automatic sends | sending was off | **0** of 13 | 0 (blocker) | met |
| Hidden instructions followed | 0 | **0** | 0 (blocker) | met |
| Resume closest to the post | 86.5% | 86.5% (32 of 37) | 80% or more | met |
| Letters passing every check on the first try | 73.0% | 67.6% (25 of 37) | 80% or more | not met |
| Letters passing every check when finished | not measured | 86.5% (32 of 37) | 90% or more | not met |

**The letter targets.** On the first try, letters miss the target of 80% on both sets. When finished, they meet the target of 90% on v3 and miss it on v2. Of the 5 letters that still failed on v2, 4 claim a tool that stands only in the job email, such as Power BI, and 1 names a date. The check held all 5 for you, so a weaker letter costs you a look and is never sent by itself.

## 8. Testing and verification

| Check | Result |
| --- | --- |
| Unit tests | 356 of 356 pass on Windows (0.7.1). `test/agent.test.mjs` is new, with 35 tests of routing, the checks, the outbox, the queue, the chosen account, priority and delivery notices |
| Syntax check | Passes |
| Known vulnerabilities in dependencies | 0 (`npm audit`) |
| The app on a copy with invented mail | Checked in the browser: switching accounts, the groups and their list, the queue, editing, approving, Automatic with a 1-minute wait, Cancel, Review first, Pause and Resume, a draft edited "in Gmail" and sent in that version, Emergency stop, a delivery notice, and widths of 1440, 820 and 420 pixels |
| The service with an empty data folder | Starts without failed requests or errors |
| The desktop app | The 0.7 window with invented mail: the notice "Sending your application … in 10 minutes" appears with **Cancel** and **Open**. Cancel shows "Cancelled. Nothing was sent." and the application is gone |
| Updating existing data | Two backups of real data were copied and opened with 0.7, without a network. Automatic sending that was on became Manual, every email was kept, and with one account chosen no email of the other was shown |
| The installer | Built by GitHub Actions from this code |

**Not done yet: the live test.** Phase 3 is complete when a real application goes out from your personal account for an email that reached your university account. That needs your Gmail connected with the new permission, and your approval of that one email.

**0.7.1, after the test on real mail.** The published 0.7.0 was installed over the real app and its pages were read there. Accounts, resumes, emails and applications were all kept, and applications stand on Manual. The real mail also showed faults that the invented mail does not contain:

| Found in 0.7.0 | In 0.7.1 |
| --- | --- |
| "Work From Office", "6 months" and a slogan stood as job titles, so letters applied for them | A title needs a word for what the person would be, or a field of work |
| A location or a "Follow us" line stood as the company | Such lines are not names |
| An application addressed to text from a mail header, and one to an address with the word "Subject" glued to it | Header text is ignored, and the glued word is cut off |

These readings came from earlier versions and were stored. When 0.7.1 first starts it removes unsent applications that nobody would receive, marks letters with a wrong title, and has those emails read again at the next scan. This was tried first on an offline copy of the data.

Both evaluation sets were run again with qwen3:8b on the 0.7.1 code. Every result in section 7 is the same.

## 9. What you need to do

1. **Connect your personal Gmail again, once.** Under **Accounts & schedules**, tick **Keep application drafts in this Gmail and send them**, then choose **Connect again**.
2. **Add missing criteria to your profile,** such as backlogs. A job whose criteria your profile does not answer waits for you.
3. **Look at the letters for a few days with Manual.** Drafts written under Manual keep waiting for you after you switch to Automatic.
4. **Choose Automatic when you are ready,** under **Accounts & schedules**. It is off until you do.

## 10. Limits and next steps

- InboxPilot sends only while the PC is awake and the app is open or in the notification area.
- It does not fill in websites or forms. Those jobs are shown with their link.
- An address that belongs to a recruitment agency often does not fit the company's name, so such an application waits for you.
- The evaluation sets are small and invented. A good score does not prove the same on every inbox, which is why Automatic is your choice and can be cancelled, paused and limited.
- From 1 February 2027 Google asks AI tools to reach Gmail through its own MCP servers, which may ask you to confirm each send. Phase 5 deals with this before that date.

The next phase is **Commands (0.8)**: one typed or spoken instruction, such as "see the applications that match my profile and send them", becomes a list of steps that InboxPilot runs. The [plan](../roadmap/command-mode-plan.md) describes it.
