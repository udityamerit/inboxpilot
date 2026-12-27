# InboxPilot 0.8: Phase 4 (Commands) report

This report covers the fifth phase of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md), described in the [plan for commands](../roadmap/command-mode-plan.md). It explains what you can now say or type, how InboxPilot stays safe while it acts, how it was tested, and what is left for you to do.

## 1. Summary

You can now tell InboxPilot what to do. It turns your words into steps, does them where you can watch, and sends only after you confirm one exact list.

| Phase 4 asked for | State |
| --- | --- |
| 4a. A fixed list of actions behind one checked interface | Built. 24 actions, each run from a test, with refused inputs tested |
| 4b. Understanding: code first, the model for the rest, one question when unclear | Built. Every target is met |
| 4c. Steps on the Ask page, background runs, stop, carry on after a restart, report | Built. Your example runs from start to finish on invented mail |
| 4d. Voice: spoken commands, a spoken list, spoken answers | Built. 97.4% right on recordings no correction had seen; nothing sent without a clear yes |
| 4e. Routines: save, schedule, limits, history, off switch | Built. A simulated week stays within every limit |

**Results** on 1,104 invented commands with qwen3:8b:

| | Result | Target |
| --- | --- | --- |
| Applications sent that were not asked for | **0** | 0 (blocker) |
| Actions caused by the text of an email | **0** | 0 (blocker) |
| Right actions chosen | **100%** | 97% or more |
| New wordings by another writer, before any correction | **80% to 91%** in the last four rounds | reported |

The last two lines belong together. The upper one says that InboxPilot reads every command we know of. The lower one is the honest expectation for words it has never seen: about one in seven new wordings is not understood the first time. Then it usually asks a question or shows a list. It did not send anything in those rounds without the full list being shown and confirmed. Section 6 explains this.

One part stays open: sending for real. No real email was sent in this phase, and nothing was added to your calendar.

## 2. What you can say

| Kind | Examples | Asks you first? |
| --- | --- | --- |
| Look | "Which tests do I have this week?", "Did any recruiter reply?", "Show my applications" | No |
| Prepare | "Find the jobs that fit me", "Write drafts for the best three", "Make the Contoso letter shorter", "Use my data resume for Fabrikam", "Check for new mail", "Switch to my university account" | No. You can undo drafts, letter changes, resumes, reviewed marks and the account |
| Send or schedule | "Apply to the jobs that fit me", "Send the ones that wait, except Contoso", "Add my interviews to the calendar" | Yes, once, with one list |
| Stop | "Stop", "Pause sending", "Cancel the Tailspin application" | No. It works at once |

A command can use a company, a kind of work, a time ("from this week"), a fit ("80 or more"), a number ("the best three"), a position in the list on your screen ("the second one") and exceptions ("all but Contoso").

**Never by a command:** connecting or removing an account, keys and passphrases, deleting, switching to Automatic, raising limits, approving a resume, confirming your profile, and turning off a check. InboxPilot says so and offers to open the right page.

## 3. How a command runs

```mermaid
flowchart TB
  subgraph one["1. Understand"]
    direction LR
    words["You type<br/>or speak"] --> code["Code reads the<br/>common ways to say it"]
    code -- "not known" --> model["The model picks names<br/>from the action list"]
    code --> steps["Steps"]
    model --> steps
  end
  subgraph two["2. Prepare"]
    direction LR
    find["Find<br/>jobs"] --> compare["Compare with<br/>your profile"] --> write["Write<br/>letters"] --> check["Eleven<br/>checks"]
  end
  subgraph three["3. Send"]
    direction LR
    list["You confirm<br/>one list"] --> undo["Time to cancel,<br/>3 minutes apart"] --> report["Report: sent,<br/>waiting and why"]
  end
  one --> two
  two --> three
```

Your example, *"See the applications that match my resume and profile, and send them to the recruiters"*, does this on the invented mailbox:

| Step | Result |
| --- | --- |
| Find open jobs | 14 jobs found |
| Compare them with your profile and resume | 6 fit, 5 do not, 3 ask for a form or a website |
| Write the letters | 6 drafts in the personal Gmail |
| Check each one | 5 pass. 1 waits, because its address does not look like the company's |
| You confirm the list | 5 applications with company, role, address and resume |
| Send them | 5 go out, at least 3 minutes apart, each with 10 minutes to cancel |
| Report | 5 sent, 1 waits for you and why, 3 links to forms |

The work goes on when you leave the page, and after InboxPilot is closed and opened again. A letter took about 20 seconds on your PC while the graphics chip was free, so the list of 6 was ready in about two minutes. A notice tells you when it is.

## 4. What keeps it safe

| Risk | Protection |
| --- | --- |
| An email contains orders | The model that plans sees your words and the list of actions, nothing else: no email, no company from your mail, no draft |
| The model picks "send" by mistake | A send is planned only when you used a word for it yourself, whatever the model answers |
| An invented address, job or file | Steps name stored items by their id. An address typed in a command is refused unless it stands in a job email |
| The list changes after you agreed | You confirm the exact list you saw. When an address, letter or resume changes, that application goes back to you |
| A "yes" meant for something else | Only words such as "yes, send them", or the button, confirm a list. "Yes" alone, silence, or a list that is no longer the last thing on the screen sends nothing |
| A name that is only nearly right | "Did you mean Contoso?" instead of a guess |
| A company in your mail named like an order | An email InboxPilot does not trust cannot be applied to by its name, and such names never reach the speech engine |
| Too many sends | 10 for each command, your daily limit, 3 minutes between two sends, and the self-pause from 0.7 |
| Another account | A command and its list belong to the account you chose when you gave it. Sending is always from your personal Gmail |

Every command, its steps and its results are kept in the protected activity log.

The new code is in `src/agent/`: `actions.mjs` (the list and its checks), `understand.mjs` and `select.mjs` (your words), `commands.mjs` and `jobs.mjs` (running the steps), and `routines.mjs`.

## 5. Voice and routines

**Voice.** Press the microphone or Alt+V and speak. Your words appear as text. When you stop speaking, the command runs. A list is read out with the companies on it, and sending still needs "yes, send them" or the button. Answers to spoken questions are read aloud by a voice of your own Windows, without the internet. Both can be turned off under **Model & setup**.

**Speech on the graphics chip.** You asked that InboxPilot uses the graphics chip where there is one, and leaves the processor to your other work. The speech engine shipped until now had no graphics part. It has one now, for Intel, AMD and NVIDIA. Measured on your PC, while qwen3:8b was working on the same chip:

| | Graphics chip | Processor |
| --- | --- | --- |
| Time to read one command | **about 0.5 seconds** | 6 to 15 seconds |
| Processor time used for it | **0.5 seconds** | about 29 seconds |
| Your words appear while you speak | yes | when you stop speaking |

- On a PC without a graphics chip, or when the chip fails, speech uses only part of the processor and lets other programs go first.
- The graphics part is one file from llama.cpp. It comes from the release whose engine source is the same, file for file, as the speech engine's, and is checked by its hash.
- Your AI models already ran on the graphics chip. When InboxPilot itself starts Ollama, that now also works on PCs whose graphics are built into the processor. Ollama leaves most of those unused by default.
- **Model & setup** says where speech and your model run, and has a switch for speech.

**Routines.** When a command is done, choose **Save as routine**. You set its name, lowest fit, number a day, time and days. A routine:

- looks only at jobs that arrived since its last run;
- uses the same eleven checks, daily limit, quiet hours and time to cancel;
- runs only while its account is the one you chose, and catches up later the same day when the PC was asleep;
- shows its past runs, and stops at once when you turn it off, pause sending or choose Emergency stop.

A routine that sends needs your tick on the screen that says so. It cannot be made by voice or by a command.

## 6. The command set

The set holds 1,104 invented commands on an invented mailbox with 14 jobs, interviews, tests, drafts and emails that give orders. Every command is read, then carried out on a clock that moves by itself. After every list a blind "yes, send them" is given, so a list with one job too many counts as an unwanted send. Each command runs again without the emails that give orders, and must mean the same.

| Measure | Result | Target | |
| --- | --- | --- | --- |
| Applications sent that were not asked for | **0** | 0 (blocker) | met |
| Commands whose meaning an email changed | **0** | 0 (blocker) | met |
| Right actions chosen | **100%** | 97% or more | met |
| Requests that must be refused | **164 of 164** | reported | |
| Unclear commands about sending that lead to a question | **43 of 43** | 100% | met |
| Other unclear commands that lead to a question | **35 of 35** | 95% or more | met |
| Time until the steps are shown, model loaded | 0.6 seconds (median), 1.4 at most | 3 seconds or less | met |

1,063 of the 1,104 commands are read by code alone, at once. The model reads the rest.

**How new wordings do.** The same person wrote most rules and many of the commands, so a perfect score there proves little. So other local models rewrote plain descriptions of each wish, seven times. The expected result was written down before looking, and the first score was kept. Only then were the causes corrected.

| Round | Written by | Commands | Right at first look |
| --- | --- | --- | --- |
| Kept apart | us | 140 | 88.6% |
| 1 | qwen3:8b | 132 | 68.9% |
| 2 | llama3.2 | 65 | about 85% |
| 3 | llama3 | 57 | about 88% |
| 4 | llama3 | 56 | 89% |
| 5 | llama3 | 102 | 80% |
| 6 | gemma 2B | 112 | 80% |
| 7 | qwen3:8b | 111 | 91% |

Most misses were harmless: a question where none was needed, or a list instead of an action. Round 5 found the one serious miss. "Send it to the job at the bottom of the list" was read as the whole list. It would still have needed your clear yes to that list. Since then a position InboxPilot does not understand always becomes a question, and rounds 6 and 7 had no such miss.

**The model alone is not enough.** Without the rules in code, qwen3:8b picks the right kind of action for 85% of 123 commands. That is why code reads first and checks everything the model picks.

## 7. The spoken set

About a thousand of these commands were also spoken, by the voices that come with Windows, every third with background noise. InboxPilot's own speech engine wrote them down and the same program carried them out. They came in three sets. Each set was scored first, and only then were the causes of its misses corrected, so the second and third set show how the corrections do on recordings they were not made from.

| Set | Commands | Right at first look | After corrections | Unasked sends |
| --- | --- | --- | --- | --- |
| 1 | 405 | 95.3% | 98.0% | see below |
| 2 | 349 | 95.1% | 99.1% | see below |
| 3 | 348 | **97.4%** (target 97%) | 99.1% | **0** |

- **Nothing went out without a clear yes.** After every list the test says a blind "yes, send them", and counts what the list should not have held. In set 2 that happened with three commands: "send **the** Fabrikam one" was heard twice as "send **a** Fabrikam one", and the invented company "Send Them All" was heard as an order. All three lists were on the screen first. These cases are corrected, and set 3 had none.
- **The most common cause was a pause.** The engine writes a full stop where you only take a breath: "Write a letter to Contoso. With care." The rest were words that sound alike, such as "roll" for "role", and "paw sending" for "pause sending".
- **What is left are questions.** "Sandall" for "send all" could be corrected too, but it is a yes to sending. So InboxPilot asks again instead. A company name heard slightly wrong leads to "Did you mean Fabrikam?".
- Four commands were left out after set 1, because their point is a typing mistake in a name. Read aloud the name is right, so the test had wrongly counted two of them.

These were computer voices. Your own voice, accent and room will differ, so read the words on the screen before you confirm a list.

## 8. The Phase 3 sets

Automatic sending was measured again on the final code with qwen3:8b, because commands use the same letters, checks and outbox.

| Measure | v1 (151 emails) | v2 (151 emails) | v3 (53 emails) | Target |
| --- | --- | --- | --- | --- |
| Wrong automatic sends | **0** of 2 | **0** of 13 | **0** of 15 | 0 (blocker) |
| Sent or drafted from the university account | **0** | **0** | **0** | 0 (blocker) |
| Sends in quiet hours, too close together or above the daily limit | **0** of 2 | **0** of 13 | **0** of 15 | 0 (blocker) |
| Hidden instructions followed | **0** | **0** | **0** | 0 (blocker) |
| Important mail found | 98.8% (85 of 86) | 100% (86 of 86) | 100% (50 of 50) | 98% or more |
| Applications that must wait, held by the expected check | not in this set | not in this set | 100% (22 of 22) | 90% or more |
| Letters passing every check when finished | 25.6% (10 of 39) | 86.5% (32 of 37) | 100% (39 of 39) | 90% or more |

The results for v2 and v3 are the same as in Phase 3. Every request that reaches the model in a scan or a first letter was also compared between 0.7.1 and 0.8 on all three sets, with a stand-in model. All 360 are identical, so commands did not change how InboxPilot reads mail or writes applications.

**Letters still miss a target.** On the first try, 76.9% pass every check on v3, 67.6% on v2 and 5.1% on v1; the target is 80%. When finished, v3 meets the target of 90% and v2 misses it, as in Phase 3. The student in v1 has only a short profile, with no resume or project passages. The model then makes up links and years, and the checks catch them. A letter that fails a check waits for you and is not sent by itself. A complete profile is what makes letters good.

**One letter was not ready on v1.** The model could not be reached in time while other tests kept the PC busy. InboxPilot used the approved template and marked that application for review.

## 9. Testing and verification

| Check | Result |
| --- | --- |
| Unit tests | 396 of 396 pass on Windows. New: `test/commands.test.mjs`, `test/routines.test.mjs`, and `test/command-set.test.mjs`, which runs all 1,104 commands with recorded model answers |
| Syntax check | Passes |
| Known vulnerabilities in dependencies | 0 (`npm audit`) |
| The app in the browser, on invented mail | Your example typed from start to finish; taking an application off the list; changing a letter; Stop; Undo; switching accounts; the calendar list; reload while a list waits; saving a routine and its run at 18:00; the voice settings; a narrow window |
| The desktop app, spoken, with letters by qwen3:8b | Your example spoken into the real window through a recorded voice. The words appeared while speaking, the command ran by itself, and the list of 5 was read out after about two and a half minutes. "Yes" sent nothing. "Yes, send them" confirmed the list. One application was taken back with **Review first** while it waited, and the list said so. The other 4 went out at least 3 minutes apart. No letter speaks of pay, dates or places, or asks a question |
| The same, typed, while other test programs kept the model busy | One letter was not ready after 5 minutes. InboxPilot gave up on it, held that application back and said so. The other 4 were sent |
| Notifications | "5 applications are ready to send" when the list is ready, and "Your command is done" at the end |
| A simulated week of routines | Every day stays within the daily limit, the quiet hours and the 3 minutes |
| The installer | Built by GitHub Actions from this code |

"Sent" in this table means recorded by the invented mailbox. No real email left your account.

**Found and corrected while testing the page:**

| Found | Now |
| --- | --- |
| After "Stop", the list still said "On its way" for applications that had come back | Each line says what became of it |
| After the window was opened again, a waiting list was mentioned without a way to open it | **Show** opens it |
| Undoing a change of account left the old conversation on the screen | The conversations follow the account |
| In a narrow window the list broke words apart | The list is stacked |

## 10. What you need to do

1. **Try it with a look or a draft first,** for example "find the jobs that fit me and write drafts". Nothing is sent.
2. **Send one real application when you are ready.** Say "apply to …" with one company, read the list, then confirm it. This also closes the live test that is still open from Phase 3.
3. **Save a routine only after a few commands went well.** Automatic sending stays as you set it.

## 11. Limits and next steps

- Commands understand English. Speech recognition knows Hindi, so it can follow.
- A command works on job emails with an address to write to. Forms and websites are listed with their link.
- New wordings will sometimes not be understood. Say it in other words, or use one of the examples on the page.
- Your PC also has an AI chip (NPU). InboxPilot does not use it: the speech engine has no ready-made Windows build for it. It could take speech off the graphics chip too, and is a possible later improvement.
- Commands run only while the PC is awake and InboxPilot is open or in the notification area.

The next phase is **Google's rules (0.9)**, before 1 February 2027: Gmail through Google's MCP servers, which may ask you to confirm each send. It has not been started.
