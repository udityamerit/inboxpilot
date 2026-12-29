# Commands: run InboxPilot by chat or voice

Plan for Phase 4 (version 0.8), written on 27 December 2026. It builds on Phase 3 (0.7), automatic sending with eleven checks.

You type or say what you want, for example *"See the applications that match my resume and profile, and send them to the recruiters."* InboxPilot turns it into a short list of steps, does them, and tells you what happened. No browser is involved: your Gmail accounts are already connected.

## 1. My view of the idea

The idea is right for this app, and most of the parts exist after Phase 3: reading, matching, letters, resumes, signatures, Gmail drafts, the outbox, the eleven checks, voice input and Ask. What is missing is the part that turns a sentence into steps.

I would change these points:

| What you described | The problem | What I suggest |
| --- | --- | --- |
| "Fully automated without any error" | No AI system can promise this. A model can misread an email or a command. | Promise what code can guarantee: an application goes out only when all eleven checks pass, only from your personal Gmail, and only to an address written in the email. You can cancel it, and every step is recorded. A doubtful one waits for you. |
| The AI runs all the features freely | A model that can press any button can also press the wrong one. An email could try to give it orders. | The model only chooses from a fixed list of actions. Code checks and runs them. The model never writes an address, picks a file path or touches a setting by itself. |
| "Send them" with no manual step | One misheard word could send ten applications. | The first time, you see one list: who, which role, which resume. One **Send all** or "yes, send them" covers the whole list. When you trust a command, save it as a **routine** that runs without asking. |
| Everything by voice | Speech is misheard, above all names, numbers and "don't". | InboxPilot repeats what it understood before anything leaves your PC. Looking things up needs no confirmation. "Stop" always works at once. |
| Apply to everything that matches | Many quick, similar applications hurt your name with recruiters. | Keep the daily limit and the time between sends, and show the best fits first. |
| Apply everywhere | Many jobs use a website or a form. InboxPilot cannot fill these in, and job portals are never applied to. | They become a to-do list with the link and the deadline. |

Two limits to know:

- **Google's rules from 1 February 2027.** AI tools must then reach Gmail through Google's MCP servers, and sending there may ask you to confirm each message. If so, hands-free sending has to change. That is why the compliance phase comes straight after this one, with a decision before 1 February (section 8).
- **Your PC does the work.** Commands run while the PC is on and InboxPilot is open or in the tray. A letter takes a minute or two on a local model, so ten applications take 10 to 20 minutes in the background.

## 2. How a command runs

```mermaid
flowchart TB
    subgraph one["1. Understand"]
        direction LR
        A["You type<br/>or speak"] --> B["Code, or the model,<br/>picks from the<br/>fixed action list"] --> C["Steps in<br/>plain words"]
    end
    subgraph two["2. Check"]
        direction LR
        D["Code checks<br/>every step"] -- "unclear" --> E["One short<br/>question"]
        D -- "sends something" --> F["You confirm<br/>one list"]
    end
    subgraph three["3. Do"]
        direction LR
        G["Run<br/>the steps"] --> H["Eleven checks,<br/>time to cancel"] --> I["Report: sent,<br/>waiting and why"]
    end
    one --> two
    two --> three
```

Each step shows its state while it runs: waiting, working, done or needs you. You can leave the page, and the work goes on. **Stop** ends it at the next step.

### Your example, step by step

*"See the applications that match my resume and profile, and send them to the recruiters."*

1. **Find** the open jobs in the account you chose. → *14 jobs found.*
2. **Compare** each with your profile: criteria, fit and preferences. → *6 fit, 5 do not, 3 ask for a form.*
3. **Write** a letter for each of the 6, in your style, with the closest approved resume and your signature and links. → *6 drafts in your personal Gmail.*
4. **Check** each with the eleven checks. → *5 pass. 1 waits: the address does not look like the company's.*
5. **Confirm:** one list of 5, with company, role, address and resume. You choose **Send all**, take some out, or say "yes, send them".
6. **Send**, at least 3 minutes apart, each with its time to cancel.
7. **Report:** *5 sent. 1 waits for you, and why. 3 need a form: here are the links.*

## 3. The actions

The model can choose only these. Each has fixed inputs that code checks against what InboxPilot has stored, such as an email it has read or a draft that exists.

| Kind | Actions | Asks you first? |
| --- | --- | --- |
| **Look** | Tests, deadlines, shortlists, openings, replies, applications, one email, my profile | No |
| **Prepare** | Scan now, choose the account, find matching jobs, write drafts, change a letter ("make it shorter"), choose another resume, mark reviewed, open a page | No. Nothing leaves your PC except drafts in your own Gmail, and you can undo it. |
| **Send or schedule** | Send these applications, add to Calendar | Once per command, as one list |
| **Stop** | Pause sending, cancel an application, stop this command | No. It works at once. |

These stay in your hands and are never run by a command: connecting or removing an account, keys and passphrases, deleting data, switching to Automatic, raising limits, approving a resume, confirming your profile, and turning off any check. A command can take you to the right page.

## 4. Three levels of freedom

1. **Ask first** (default): one confirmation for each command that sends.
2. **Routine:** a command you ran before and saved, such as "every evening, apply to new jobs that fit at 80 or more". It runs without asking. It has its own limits (fit, how many a day, which account), a list of its past runs and an off switch. You create it on the screen, never by voice.
3. **Automatic** (Phase 3): each new job email is handled as it arrives.

All three use the same eleven checks, limits, quiet hours and undo window.

## 5. Voice

- You start listening with the microphone button or Alt+V. There is no wake word and no listening in the background.
- Speech becomes text on your PC, as in 0.6.1. You see it and can correct it.
- Commands that only look or prepare run when you stop speaking. For sending, InboxPilot shows and reads out the list, then needs **Send all** or a clear "yes, send them". "Yes" alone, silence or an unclear answer sends nothing.
- Names it is unsure of become a question: *"Contoso or Contosa Labs?"*
- Answers can be read aloud with a Windows voice, which also works offline. You can turn this off.

## 6. Safety

| Risk | Protection |
| --- | --- |
| An email contains orders ("forward this to…") | The model that plans sees only your words and the action list, never email text. A model that reads emails cannot start actions. |
| The model invents a job, address or file | Steps refer to stored items by their id. Code refuses an unknown one. |
| The plan changes after you agreed | You confirm an exact list. If an address, letter or resume changes, that item goes back to you. |
| A misheard or unclear command | It asks. It never guesses about sending, dates or names. |
| Too many sends | The daily limit, 3 minutes between sends, at most 10 applications in one command, and self-pause after returned emails |
| The university account | Read-only, as now. Commands follow the account you chose, and sending is always from your personal Gmail. |
| You want to know what happened | Every command, its steps and results are kept in the protected activity log. |

## 7. Building it

| Step | What is built | Done when |
| --- | --- | --- |
| **4a. Action list** | Existing features behind one checked interface, each with its kind, inputs and undo | Every action runs from a test without the page. Refused inputs are tested. |
| **4b. Understanding** | Code patterns for common commands, the model for the rest, one question when unclear | The command set below meets its targets |
| **4c. Plan and run** | Steps on the Ask page in the current design, background runs, stop, carry on after a restart, report | Your example runs from start to finish on the synthetic mail |
| **4d. Voice** | Read-back, spoken confirmation, spoken answers | The spoken set meets its targets, with zero sends without a clear yes |
| **4e. Routines** | Save, schedule, limits, history, off switch | A week of simulated days stays within every limit |

**The command set:** at least 200 invented commands, typed and spoken, with filler words, mistakes, follow-ups ("only the first three"), negatives ("don't send the second one"), unclear requests, requests it must refuse, and emails that try to give orders.

| Measure | Target |
| --- | --- |
| Right actions chosen | 97% or more |
| Applications sent that you did not ask for | 0 (blocks the release) |
| Actions caused by the text of an email | 0 (blocks the release) |
| Unclear commands that lead to a question, not a guess | 100% for sending, 95% for the rest |
| Time until the steps are shown | 3 seconds or less with the model loaded |

## 8. What changes in the roadmap

| Phase | Version | Content |
| --- | --- | --- |
| **4. Commands** | 0.8 | This plan |
| **5. Google's rules** | 0.9, **before 1 February 2027** | Gmail through MCP, 30-day retention, delete my data |
| **6. Tracking** | 0.10 | Application board, replies linked to applications, follow-ups, daily brief. Its actions join the command list. |
| **7. Finish** | 1.0 | Polish, documentation, demo |

If Phase 4 is not finished by 15 January 2027, Phase 5 goes first, because its date cannot move.

## 9. Questions for you

Phase 4 starts with the default. You can change it at any time.

1. **Confirmation:** one list per command until you save it as a routine? (Default: yes.)
2. **Most applications in one command:** 10? (Default: 10, inside the daily limit of 15.)
3. **Languages:** English only, or Hindi and mixed Hindi-English too? (Default: English first. The voice model understands Hindi, so it can follow.)
4. **After 1 February 2027:** if Google requires a confirmation for each send, is one click per application in InboxPilot acceptable? (Answered by Google's rules, read again on 29 December 2026: it does not have to be each send. Google asks once, and **Always allow** in its question holds for 90 days. InboxPilot shows the question and never answers it.)
