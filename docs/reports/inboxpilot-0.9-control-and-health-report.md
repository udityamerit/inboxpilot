# InboxPilot 0.9: Control and health report

This report covers version 0.9, which you asked for between two phases of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md). It explains how to change settings from the chat, how the fit score and the ATS score come about, what App health records, how it was all tested, and what is still open.

## 1. Summary

| You asked for | State |
| --- | --- |
| Chat history that can be hidden, for more room | Built. **Hide history** on the Ask page |
| Suggestions from your own chats, only in a new chat | Built |
| Control the application by chat | Built. 57 settings can be asked about and changed |
| Leave jobs below a fit such as 75 out of Ask | Built. **Profile & resumes**, or by chat |
| Explain how the fit score is made | Built. On the page, and for one job in Ask |
| ATS score for an uploaded resume | Built. Rules in code, on your PC |
| Light, dark and system appearance | Built. The title bar follows |
| Less important things behind a settings gear | Built |
| A file to share when something fails, without personal information | Built. **Save health report** under **App health** |
| System numbers as live charts | Built. My opinion on it is in section 6 |

**Results** on 1,334 invented commands and four rounds of new wordings:

| | Result |
| --- | --- |
| Applications sent that were not asked for | **0** |
| Known commands read right | **1,334 of 1,334** |
| New wordings for settings, right at first look | **56% to 75%** in four rounds |

The last line is the honest one. About one in three new ways to ask for a setting was not understood the first time. Most of those ended in a question and changed nothing. Section 3 has the details.

## 2. Settings by chat

| Kind | Examples |
| --- | --- |
| Scanning | "Go to accounts and change the initial lookback from 7 to 20", "Scan every 2 hours", "Read all emails, not just the important ones" |
| Applications | "Set the minimum fit for automatic sending to 75%", "At most 6 applications a day", "Quiet hours from 10 pm to 7 am", "Never apply to Contoso" |
| Profile | "Add Docker to my skills", "My CGPA is 8.6", "Change my target roles to ML Engineer and Data Scientist" |
| The app | "Dark mode", "Start with Windows", "Read answers aloud", "No automatic updates" |
| Questions | "What is my daily limit?", "Show my settings" |

InboxPilot makes the change at once and shows the old and the new value. **Change it back** restores the old one.

**A change that lets InboxPilot do more by itself waits for you.** This covers 14 settings, such as switching to Automatic, a higher daily limit, a lower minimum fit or shorter time to cancel. You see the change and what it opens up. Only "yes, change it" or the button makes it. "Yes, send them" never does.

**These stay in your hands:** passwords, passphrases and keys, connecting or removing an account, approving, uploading or deleting a resume, confirming your profile, switching off a check, and deleting. InboxPilot says so and offers to open the page.

The model never supplies a value. At most it names the setting you mean. Code reads the value from your words and checks its range.

## 3. How well new wordings are understood

The people who write the rules also write most of the test commands, so a perfect score there proves little. So three other local models rewrote wishes in their own words. The expected result was written down before looking, and lines whose meaning had changed were left out.

| Round | Written by | Wordings | Right at first look | After corrections |
| --- | --- | --- | --- | --- |
| 1 | llama3 | 57 | 75% | 98% |
| 2 | llama3.2 | 54 | 56% | 89% |
| 3 | qwen3:8b | 58 | 62% | 97% |
| 4 | llama3 | 53 | 64% | 92% |

Rounds 2 to 4 used new wishes, many of them prohibitions, because round 1 had shown those to be the weak spot.

**What these rounds found.** Most misses were a question, a refusal or a list. Eleven were worse, because they led to the wrong change:

| You say | It was read as | Now |
| --- | --- | --- |
| "Block all auto-applications to Tailspin" | Switch to Automatic (it would have waited for your yes) | Tailspin is on the list to skip |
| "No auto-updates, please" | Turn updates on | Off |
| "Only show jobs with a minimum score of 60" (two wordings) | Lower the bar for automatic sending | Ask shows jobs from 60 |
| "Max 8 apps a day" | One a day | Eight |
| "Light instead of dark" (two wordings) | Dark | Light |
| "Read all my emails, not just the important ones" | Important only (it would have waited for your yes) | All emails |
| "Stop sending Windows notifications", "Block all applications from Northwind forever" (three wordings) | Pause all sending | Notifications off, Northwind on the list to skip |

Each was fixed for the whole family of wordings, not for one sentence. 184 of the new wordings are now part of the permanent command set.

**What this means for you:** look at the line that says what was changed. If it is not what you meant, press **Change it back**.

## 4. The fit score

1. **The model reads the job and judges it.** Strong match: 70 to 100. Some match: 45 to 80. No match: 0 to 45.
2. **Fixed rules set the exact number inside that range.**

| Part | Share | What counts |
| --- | --- | --- |
| Skills | 50% | How many of the skills the job asks for are in your profile |
| Your work | 25% | How close the job is to your own projects and experience |
| Role | 25% | Full for one of your target roles, half for a related field |

When an email says nothing about a part, its share goes to the others. 75 and more is a strong fit, 50 to 74 a partial one. Eligibility, such as CGPA or batch, is checked apart and never hidden in the number.

"Why did Contoso get that score?" shows these parts for one job.

**The lowest fit for Ask** hides weaker jobs from answers. The answer says how many did not pass, with a button to show them. Emails that name you, tests and interviews are always shown. It is separate from the minimum fit for automatic sending.

## 5. The ATS score

There is no official ATS score. Every recruiting product reads and ranks in its own way. The points below are ours. They follow what university career centres and makers of recruiting software recommend.

| Part | Points | Checks |
| --- | --- | --- |
| Readable by software | 25 | Text can be read, one column, no tables or text boxes, plain characters, file type and size |
| Contact details | 10 | Name, email, phone, links, city |
| Sections and headings | 20 | Experience or projects, education, skills, summary, usual headings |
| Experience and results | 20 | Results with numbers, points that begin with a verb, dates in one style, length |
| Keywords | 25 | With a job: the skills it asks for and its title. Without: enough skills, shown in your work, and your target role |

The page shows every check, what to fix first with the points it brings, and what the software read. Two invented resumes show the range. A complete one in one column got 95. A thin one in two columns got 37: the columns cost it 6 points, and missing contact details, unusual headings, no results and few keywords cost the rest.

The same file always gets the same score, because no model takes part. The file is read on your PC and not kept.

**Sources:** [MIT](https://capd.mit.edu/resources/make-your-resume-ats-friendly/), [Santa Clara University](https://www.scu.edu/careercenter/toolkit/job-scan-common-ats-resume-formatting-mistakes/), [Utah Valley University](https://www.uvu.edu/career-internship/docs/career-services/creating-ats-friendly-resumes.pdf), [Grinnell College](https://career.grinnell.edu/resources/tips-for-creating-an-ats-proof-resume/), [Lever](https://help.lever.co/hc/en-us/articles/20087345054749), [Greenhouse](https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse) and [Toptal](https://www.toptal.com/resume/career-center/ats-scores-explained-what-is-good-and-how-to-improve-yours).

## 6. App health and the health report

```mermaid
flowchart LR
  part["A part of InboxPilot<br/>fails or is slow"] --> record["Record: which part,<br/>which kind of problem,<br/>where in the code, when"]
  record --> page["App health page"]
  record --> zip["Save health report<br/>(ZIP in Downloads)"]
  zip -- "the user sends it" --> you["You"]
  you --> merged["One ranked list<br/>from many reports"]
```

| In the report | Never in the report |
| --- | --- |
| The part that failed and the kind of problem, in words | Names, email addresses, IDs, phone numbers |
| The place in InboxPilot's own code, how often and on which days | Emails, companies, questions, letters, resumes |
| How long scans, letters and answers take | Passwords, keys, tokens |
| Windows version, processor, memory, graphics chip | The PC's name, the user's name, folders |
| Settings as numbers and choices, and amounts such as "12 resumes" | Free text of any kind |

The text of an error is not kept at all, because it could hold a name or a folder. A test plants names, addresses, companies, keys and folders in every place an error can come from, and fails if one of them reaches the report.

**For you as the developer:** put the ZIP files you receive in one folder and run `node scripts/read-health-reports.mjs <folder>`. You get one list, with what fails for the most people first and a hint where to look.

**Live charts, my opinion.** They are worth having, in this place. They answer one real question: "why is InboxPilot slow?" If the graphics chip stays at 0% while a letter is written, the model runs on the processor, and the page says so. On the daily pages they would only distract, so they are under the gear. They are measured only while you look at the page.

## 7. Testing and verification

| Check | Result |
| --- | --- |
| Unit tests | 424 of 424 pass on Windows |
| Command set | 1,334 of 1,334 right, 136 of 136 forbidden requests refused, 0 applications sent unasked |
| Syntax check | Passes |
| Known vulnerabilities in dependencies | 0 (`npm audit`) |
| The pages in light and dark, wide and narrow, on invented mail | Every page looked at in both. Text contrast measured on 9 pages: one label was too faint and is darker now |
| The desktop app built from this code, on an empty data folder | Dark title bar, live charts, a saved health report, six settings changed by chat, everything kept after a restart |

The mail in all of these tests was invented. No real email was sent, and nothing was added to a calendar.

## 8. What you need to do

1. **Try one change you can see,** such as "turn on dark mode", then one that matters, such as "set the initial lookback to 20 days".
2. **Set your lowest fit for Ask** under **Profile & resumes**, for example 75.
3. **Ask your users to press Save health report** when something fails, and to send you the ZIP themselves.

## 9. Limits and next steps

- New wordings for settings are understood less often than orders about jobs. The more exact the name of the setting, the better.
- The ATS check reads English resumes and headings.
- Graphics numbers come from Windows and are for the whole PC.
- A health report cannot say what a user typed. For some problems you will still have to ask them.

The next phase of the plan is still **Google's rules**, before 1 February 2027. It was planned as 0.9 and will get the next number.
