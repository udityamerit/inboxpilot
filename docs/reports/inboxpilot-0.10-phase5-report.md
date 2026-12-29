# InboxPilot 0.10: Phase 5 report

This report covers Google's rules, the fifth phase of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md). From 1 February 2027 Google sets rules for AI tools that read or send mail. The report explains what changes, how it works, how it was tested, and what you need to do before that day.

The plan called this phase 0.9. That number went to the version with settings by chat, so this phase is 0.10.

## 1. Summary

| Planned | State |
| --- | --- |
| Gmail through Google's own service for AI tools | Built. Tested against an imitation of Google's service, not yet with real mail: your Google app needs two settings first (section 8) |
| Sending without a click for each email | Possible under Google's rules. You choose **Always allow** once in Google's question, and Google remembers it for 90 days |
| What is made from your mail is kept for 30 days at most | Built. It begins on 1 February 2027. You can choose fewer days earlier |
| Removal when an account is disconnected | Built, also in the copies made before an update |
| **Delete my data** | Built, under **Model & setup → Data protection** |
| New privacy texts | In the app, the README, the security page and the website |

**Results:**

| | Result |
| --- | --- |
| Unit tests | **471 of 471** pass (0.10.2) |
| Commands read right | **1,334 of 1,334** |
| Applications sent that were not asked for | **0** |
| Requests to the old Gmail service in after-February mode | **0** |

**The main thing to know:** nothing changes for you today. Until 1 February 2027 InboxPilot works as before. From that day it cannot read or send mail until your Google app has the two settings.

## 2. What Google asks for

Google's pages were read again on 29 December 2026, because the plan dates from the start of December.

| Rule | What InboxPilot does |
| --- | --- |
| An AI tool reaches Gmail only through a Google service made for AI tools | Uses Google's Gmail MCP server, and nothing else for Gmail from 1 February 2027 |
| Data made from mail is kept for 30 days at most | From 1 February 2027, looks once an hour and removes what is due |
| Nothing is kept after an account is disconnected | Removes everything made from that account's mail at once |
| Real mail is not used to train or test models | Tests use invented mail only |
| The user hears what happens with their mail before they connect | A window says so before Google's sign-in opens |
| A public statement about limited use | On the website and in the README |

The rules are stricter than the plan expected. It assumed that the old service could stay for what the new one cannot do. It cannot.

## 3. How mail travels now

```mermaid
flowchart LR
  app["InboxPilot reads,<br/>drafts or sends"] --> q{"1 February 2027<br/>or later?"}
  q -- "yes" --> mcp["Google's service<br/>for AI tools (MCP)"]
  q -- "no" --> ready{"Google app<br/>set up?"}
  ready -- "yes" --> mcp
  ready -- "not yet" --> rest["Today's Gmail service<br/>(REST)"]
  mcp -- "a read fails<br/>before the date" --> rest
```

Until 1 February, REST still opens attached files and follows Gmail's history, because the new service has no tool for either. It also takes over when a read through the new service fails. A send is never repeated the other way.

| Module | What it does |
| --- | --- |
| `src/mail/gmail-mcp.mjs` | Speaks to Google's Gmail MCP server |
| `src/mail/switch.mjs` | Chooses the way for each account, and knows the date |
| `src/mail/meter.mjs` | Counts requests the way Google counts them |
| `src/retention.mjs` | The 30-day limit and what goes with an account |
| `src/security/erase.mjs` | Delete my data |
| `public/google-ui.js` | Google's question, the two steps and the notices |

**The daily allowance.** Google gives each Google app 5,000 requests a day at no cost, and a search counts as ten. InboxPilot spreads its checks over the day, so Live looks every few minutes instead of every 90 seconds. It keeps a part of the allowance back for what you do yourself.

## 4. Google's question before a send

```mermaid
flowchart LR
  ok["You approve, or<br/>Automatic decides"] --> ask{"Does Google<br/>ask?"}
  ask -- "no" --> sent["Sent"]
  ask -- "yes" --> wait["The application<br/>waits for you"]
  wait -- "you allow" --> same{"Still the<br/>same email?"}
  same -- "yes" --> sent
  same -- "no" --> read["You read the<br/>new version first"]
  wait -- "you refuse" --> stay["Not sent"]
```

- The question and its answers appear as Google wrote them. InboxPilot and its model never answer it.
- **Always allow this tool** makes Automatic work without a click. Google forgets it after 90 days and asks again.
- Google does not end that choice when you disconnect an account. You can remove it on [Google's page for these approvals](https://studio.workspace.google.com/settings).
- InboxPilot's own rules stay as they were. **Always allow** only answers Google. An application still goes out only after your approval, or after the eleven checks when you have chosen Automatic.

## 5. What is kept, and for how long

| Kept for 30 days at most from 1 February 2027 | Kept until you delete it |
| --- | --- |
| Summaries and matches of emails | Your profile and resumes |
| Applications and their letters, sent ones too | Settings, keys and permissions |
| Answers and conversations in Ask | Routines you saved |
| Your learned writing style | The record that something was removed, in numbers only |
| Activity about your mail | |

- **Your mail and everything you sent stay in Gmail.** Only InboxPilot's own notes about them go.
- **Your writing style** is learned again from your newer letters a few days before its limit.
- **The update to 0.10 removes nothing.** You asked for updates that never remove information, and Google's limit begins on 1 February 2027. InboxPilot tells you once in the two weeks before, if something will go.
- **Fewer days, if you want them.** Choose 7 to 29 days and that counts at once, after your yes.
- **A copy made before an update** follows the same limits.

**Delete my data** works in this order:

1. Everything in progress stops.
2. Google is asked to end InboxPilot's access to every account. If Google cannot be reached, InboxPilot names the account and where to end the access yourself.
3. The key that opens your data is destroyed, so nothing left on the disk can be read.
4. The files are deleted, with older copies. An interrupted deletion is finished at the next start.

## 6. What gets worse on 1 February 2027

| Change | Why | What you see |
| --- | --- | --- |
| Attached files are not opened | Google's service has no tool for them | The file is named, with a note to open it in Gmail. An email with an attached selection list is always shown to you |
| Invitations in a calendar file are not read | They are attached files | The date is read from the text of the email, where it is given |
| Older entries go | Google's 30-day limit | Emails and applications older than 30 days are no longer shown. They stay in Gmail |
| A discarded draft stays in Gmail | Deleting needs permission to delete your mail, which InboxPilot does not ask for | The app says so |
| New mail arrives a few minutes later | The daily allowance | Live looks every few minutes |

The first one matters most for placement mail, where lists often come as a file. Google also accepts its Workspace command line tool as a way in, and that may be able to open files. It was not part of this phase (section 9).

## 7. Testing and verification

| Check | Result |
| --- | --- |
| Unit tests | 471 of 471 in 0.10.2. New: 16 tests of the new way to Gmail, 16 of the limits, disconnecting and Delete my data, one of the setting by chat, and 5 of changing the Google app |
| Changing the Google app, in the app with two invented accounts | Both accounts changed over to a new client of the same project. Their emails, application and permissions stayed, and no sign-in ended |
| Command set | 1,334 of 1,334 read right, 0 sends that were not asked for |
| Scan evaluation with a stand-in model | Same results as 0.9.1. One measure, "Fit reasons that name your own work", is at 89.5% against a target of 90%, as it was in 0.9.1 |
| After-February mode in the app, with invented mail | A job was read, its letter became a draft, Google's question appeared, and the answer sent it. Discarding, the two steps on the account card and the notices were checked too |
| The real service on an empty folder | Passphrase, a wrong passphrase refused, Delete my data in under a second, and a new start |
| Updating a copy of existing data | A copy was made first. Nothing was removed |
| Google's server, live | It answers and lists its 30 tools. A search is refused for both accounts until your Google app has both settings. Both sign-ins still work |
| Published release | The setup file and the ZIP match their checksums, come from the public build and carry a valid signature |
| Published app on an empty folder | The new steps, the 30-day setting, the question before fewer days, and Delete my data all worked |
| Updating the installed app | Version 0.9.1 updated itself to 0.10.0 and made a copy first. The number of accounts, resumes, emails, applications and questions is the same as before. Automatic sending is off |

**Not tested yet:**

- Reading real mail through Google's new service.
- Google's real question before a send. The app was tested with an imitation built from Google's guide.
- An evaluation with a real model. The code that reads emails did not change in this phase, apart from attached files.

The first two can be tested as soon as you have done the two steps in section 8. A live send needs your approval of one real email.

## 8. What you need to do

Do this before 1 February 2027. It takes about five minutes. Do it once, with the Google account you made your Google app with: it counts for every account connected through it.

1. In Google Cloud, open the project of your Google app and enable the [Gmail MCP API](https://console.cloud.google.com/apis/library/gmailmcp.googleapis.com).
2. Under [Clients](https://console.cloud.google.com/auth/clients), open the client you use for InboxPilot. If you can tick **Use this client for an AI-powered agent**, tick it and save.
3. In InboxPilot, open **Accounts & schedules** and choose **Check again** on each account. Google can take a few minutes.

**If you cannot tick it.** Google no longer changes clients that were not marked by [12 November 2026](https://developers.google.com/workspace/release-notes). The first edition of this report missed that. Such a client needs a new one:

1. [Create a new client](https://console.cloud.google.com/auth/clients/create) in the same project. Choose **Desktop app** and tick the box there.
2. In InboxPilot 0.10.2 or newer, paste its ID and secret under **Google app setup** and save. Your accounts stay connected through the earlier client.
3. Choose **Connect again** on each account. Everything made from your mail stays.

Do not choose **Disconnect account** for this. It removes what was made from that account's mail. Before 0.10.2, InboxPilot asked for exactly that when you changed the client. Version 0.10.2 corrects it, and it no longer ends the old sign-in when both clients are in one project, because Google would end the new one with it.

## 9. Limits and next steps

- **Attached files after 1 February.** Google's Workspace command line tool may be able to open them. This needs its own small phase, because it is a separate program that InboxPilot would have to include and keep up to date.
- **Calendar.** Google's rules cover Calendar in the same way, and it has a service of its own. InboxPilot still adds events through the old one. This has to change before 1 February 2027 too.
- **Rules can change again.** Google's pages should be read once more shortly before the date.

The next phase of the plan is **Tracking**: an application board, replies linked to applications, follow-ups and a daily brief.
