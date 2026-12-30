# Changelog

All notable changes to InboxPilot are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- **An interview offered on one of two weekdays shows both.** From "on Friday 2 pm or Saturday 11 am" InboxPilot took only the Friday and could put it on your calendar. The card now names both times and asks you to check the email, and nothing goes on the calendar. This also works for "Friday or Saturday at 11 am" and for a time that stands before its day. Office hours, weekly classes and deadlines are still not taken for an interview.

### Removed

- Four functions and two internal addresses of the app that nothing used any more. Nothing you see or use changes.

## [0.11.10] - 2026-12-30

### Fixed

- **App health shows what goes wrong now, not what was solved long ago.** The page listed every problem since the record began, once for each version, so one solved problem could stand there six times. It now starts with the version you use. Problems of earlier versions are folded away below, each kind once, with the version that solved it and what is different since. One that comes back is shown as a problem again. The health report still holds every entry.
- **A PC without internet is no longer a fault of InboxPilot.** While the connection was away, each new try was noted as a problem. Now a break is one event, named under **Outside InboxPilot**. A break of less than a minute is not noted. Google giving no answer while the PC is online still counts as a problem.
- **Your mail is read sooner after the connection is back**: about a minute later instead of up to five.
- **Read my GitHub finishes by itself.** When GitHub allows no more requests for the hour, InboxPilot says until when, waits, and then reads your projects without another click, as long as it is open.

## [0.11.9] - 2026-12-30

### Fixed

- **A letter no longer repeats the links of your signature.** Letters could close with "You may also visit my GitHub at … and my portfolio at …" right above a signature that shows the same links. New letters leave that out, and InboxPilot takes it out of the letters that wait for you, here and in Gmail. Every other word stays. A letter you changed yourself is never touched, and a project link that a post asks for stays.
- **The card names the company that has the job.** Where one text holds posts of several companies, the card could show the name of the wrong one. InboxPilot now goes by the post that belongs to the recruiter's address, and puts waiting cards right by itself. If the text does not show it clearly, the name stays as it was. A job you turned down stays turned down under both names.
- **Google's question about reading a school or company account can be answered.** Google may want your OK before it shows InboxPilot an email from outside that school or company. InboxPilot had no place for your answer, asked again for every such email and noted a problem each time, although it then read the email the older way. The account's card under **Accounts & schedules** now has **Answer Google**, with the question as Google wrote it. Only you answer it.
- After 1 February 2027, when the older way ends, an email that waits for your OK no longer stops the scan of your other mail and accounts. It is read once you have answered. InboxPilot reminds you once, from two weeks before that date.

### Changed

- **The problem report starts with what fails in the version you use now.** Problems of earlier versions are named in one line. The report says in plain words what a problem means and what comes next, also for a missing resume, GitHub's hourly limit and an empty portfolio page.

## [0.11.8] - 2026-12-30

### Fixed

- **A letter stays with the right company where one text holds posts of two companies.** 0.11.7 could cut out the line that names the company when it read one position by itself, and then write the letter again to the other company. Such a letter goes back to the one before by itself, here and in Gmail. A letter that greets the right company is no longer replaced by one that greets another.
- A post is only cut down to one position when each position has a part of its own and no company name is lost. Otherwise the letter is written from the whole post, with the skills of its own position.
- "Strong knowledge of Python or Java" is read as Python and Java, and a skill that only another position asks for is no longer something the letter offers to learn.

## [0.11.7] - 2026-12-30

### Changed

- **Each position in a post is read separately.** Where one post offers several positions, such as an AI trainee and a full-stack trainee, InboxPilot reads which skills belong to which. A letter is then written from the text and the skills of its own position. Where the post names no single role, a new letter applies for the position your resume fits best.
- Letters that wait for you are read once more for this, and only those whose post offers several positions. One that leans on the skills of another position is written again, here and in Gmail, and **Use the earlier letter** brings the old one back. All other letters stay word for word, a letter you changed or chose yourself is never touched, and nothing is sent.

## [0.11.6] - 2026-12-29

### Changed

- **Small mistakes in a waiting letter are put right without writing it again.** InboxPilot reads the letters that wait for you once more. It corrects a job title in capital letters, "Al" with a small L for "AI", the town of the job, a sentence that says your GitHub or LinkedIn page is attached, a missing thank-you, and a subject that does not name the job. The rest of the letter stays word for word. **Use the earlier letter** brings back the one before, a letter you changed yourself is never touched, and nothing is sent.
- A subject writes the job as a title: "Computer Vision AI Engineer" for a post that shouts "COMPUTER VISION AI ENGINEER".

### Fixed

- **An application stays with the position it is for.** Where a post offers several positions and InboxPilot could not read a single role, a letter written again could be for another of them. Such letters go back to the one before, here and in Gmail.
- **A letter greets the company the post names**, not a name made up from the recruiter's address. One that does is written again.

## [0.11.5] - 2026-12-29

### Changed

- **Applications you sent are only in the Sent list.** They no longer stand among those that wait for you, under Applications and in Daily assistant. The first list under Applications is now called **Not sent yet**.

### Fixed

- **A letter is written again only for the job it answers.** In 0.11.4, an application from an early version that answers one of several jobs in the same email could get a letter for another of those jobs. Such letters go back to the one before by themselves, here and in Gmail. Where InboxPilot cannot tell which job a letter is for, it leaves the letter alone.
- **A letter no longer copies bullet points of your resume word for word**, and a name the model garbled ("BM2 T" for "BM25") is found. Such a letter is written again before it reaches you, also when it already waits for you.
- An application that was sent no longer says "none attached yet" when its resume was removed from InboxPilot later.

## [0.11.4] - 2026-12-29

### Added

- **A letter that could not be written is tried again.** When your model is slow or not running, the application stays in InboxPilot as "letter to be written" and is tried again by itself: after two minutes, then less and less often, and once more each time InboxPilot starts. The card says why, with **Write it now** and **Write it myself**.
- **Waiting letters are brought up to today's standard.** Applications that still hold the standard text get a real letter. Others are read once more with the new checks, and written again only when the new letter is better. **Use the earlier letter** brings the old one back. A letter you changed yourself is never touched, and nothing is sent.

### Changed

- **Letters say more about the job.** The opening names what the role involves, each project is tied to a duty of the job, and what the job asks for is compared with your resume before the letter is written.
- **The right work for each job.** InboxPilot works out which of your jobs and projects shows each skill the post asks for. The letter uses those, and a skill is no longer said of work that did not involve it. A resume that names FAISS or Tableau now also counts for "vector databases" or "data visualization".
- **More is checked before a letter reaches you**: skills taken from the post that your resume does not show, "graduated" while you still study, a slogan such as "We're Hiring" as the company, the same wording twice, and a letter that is short or says too little about the job.
- The subject names one role ("AI Intern" for a post that looks for "AI Interns"), and "Al" typed with a small L is read as "AI".

### Fixed

- **The short standard text is no longer used as an application.** When the model took too long, InboxPilot put that text in your Gmail Drafts like a finished letter. Now it never reaches Gmail and cannot be sent.
- Letters no longer say that your GitHub or LinkedIn page is attached. Only the resume is.
- Letters no longer say what you have not done, and a post that asks for links to your work gets them, in one sentence.

## [0.11.3] - 2026-12-29

### Changed

- **What you click takes you to its result.** Before, a message appeared at the top while the thing it was about stood somewhere else, and you had to look for it.
  - **Check for updates** closes the menu and goes to the update bar, whether an update is available, downloading, ready or being installed. With nothing to update you stay where you are.
  - When an update takes its next step by itself, the page does not move. A short message says so, with **Show it**.
  - **Suggest resume changes**, adding a resume, **Edit**, **Scan account**, connecting Gmail and **Get better matching** go to the card, the editor or the field they are about.
  - An email whose application is written has **Open application**, which goes to exactly that one.
  - A message that names another page, such as "Choose a model under Accounts & schedules first", has a button that opens the page on the right part. A setting you ask about in Ask opens on its own field.
- **A Windows notification opens what it is about**: the update, the email, the application or the conversation in Ask, also when InboxPilot was closed to the tray.
- Every page opens at its beginning, no longer in the middle when the page before was scrolled down.

### Fixed

- **Suggest resume changes** says what is missing: your confirmed profile, an approved resume, or the email.

## [0.11.2] - 2026-12-29

### Added

- **InboxPilot says so when you close it during an update.** Closing the window or choosing Quit stopped the download without a word, and it was easy to believe that the new version was installed. Now a short question comes first: keep InboxPilot open until the update is done, or close it anyway and continue the next time. Shutting down Windows is never held up.
- **An update that was cut off is not forgotten.** When InboxPilot opens again, the update bar says "The update was not finished". **Continue** downloads only the part that is missing.

### Changed

- The update bar always says which version you have now, and that you have the new one only after InboxPilot has opened again.

### Fixed

- **Approving an application while sending is paused no longer ends in a refusal.** InboxPilot asked "Send this application?" and then only said "Choose Resume sending first", with no such button there. The question now says that sending is paused and offers **Resume and send**, which sends that application. **Not yet** changes nothing. A list you confirm in Ask works the same way.
- The question before sending names the resume that goes along, also when you edit an application.
- An update whose download ended in the moment InboxPilot was being closed could still install itself and open InboxPilot again. It now waits for the next time.

## [0.11.1] - 2026-12-29

### Fixed

- **Your resume is attached again.** The resume your profile was filled from now goes with every application. Before, it had to be approved once more by hand, and applications whose earlier resume had been removed stayed without one ("An approved attachment is missing").
- **Your signature stands at the end of a letter exactly once.** One that starts with your name instead of "Best regards," was not recognised and could appear twice.
- An application always opens, also when its resume was removed. It then says what to do.
- When a change could not be written to Gmail, the version before can no longer be sent.

### Changed

- **Applications that wait already are brought up to date by themselves**, in InboxPilot and in your Gmail Drafts: they get your resume and your full signature. What you wrote in a letter, a resume you chose for one application and everything that was sent stay as they are. Nothing is sent by this.
- **Links in your signature are short and direct.** `https://www.google.com/url?q=http://github.com/…` becomes `github.com/…`. They can be clicked in the letter, and no link-shortening service is used.
- **Profile & resumes** shows which resume goes with your applications, and **Use for my applications** chooses another one. Under **Application rules** you can still let each application get the resume closest to the job. If you had several approved resumes, that stays as it was.

## [0.11.0] - 2026-12-29

### Added

- **Continue with Google: connect Gmail in a few clicks.** A window leads you through three steps: open Google's page, choose Download JSON there, and allow InboxPilot. InboxPilot finds the file in your Downloads folder by itself, and there is nothing to copy or type. The app Google makes belongs to your account and is ready for Google's rules from 1 February 2027.
- **Set it up in a few clicks** on an account that Google needs new settings for. Everything InboxPilot made from its mail stays.
- **Google app setup** can fill in the client ID and secret from Google's file.
- **An update that does not work goes back by itself.** The version before stays on your PC until the new one has started, has read your data and has its page open with every part working. If it does not, InboxPilot returns to the version before, with your data as it was, tells you so, and waits for the next version.

### Changed

- **Accounts & schedules** shows the quick way first. The ways to connect by hand are under **More ways to connect** and work as before. With a saved Google app for several accounts, connecting still takes one click.

## [0.10.3] - 2026-12-29

### Fixed

- Profile: **Read my GitHub** no longer uses up GitHub's 60 reads an hour after three or four clicks. An import now takes two of them, however many projects you have, because the descriptions of your projects are read as plain files. A description that cannot be read is left out and the import goes on.
- Profile: **Read my page** also reads portfolio pages built with React, Vue and similar tools. Their words are not in the page itself but in its script files. InboxPilot reads those files as text, from the same site only, and never runs them. Projects, experience, education, skills and certificates go where they belong.
- Profile: a project you already have is recognised under its short name or its GitHub address, so it is not offered as a new one. The text of your GitHub profile is no longer listed as a project.

### Changed

- Profile: an import fills in what one of your projects or jobs lacks, such as the link, and keeps your own words, points and role. Other words for something you already have are not ticked.

## [0.10.2] - 2026-12-29

### Changed

- **A new Google app without disconnecting.** Paste its client ID and secret under **Accounts & schedules > Google app setup** and save. Your accounts stay connected through the earlier app until you choose **Connect again** on each one. Everything InboxPilot made from your mail stays, and so do the permissions you gave. Before, you had to disconnect the accounts first, which removes what was made from their mail.
- **What to do when Google does not let you tick "Use this client for an AI-powered agent".** Google no longer changes clients that were not marked by 12 November 2026. The account card now says so and shows how to make a new client.

### Fixed

- After an account changed over to a new client in the same Google Cloud project, InboxPilot cancelled the old sign-in. Google then ended the new one with it. InboxPilot now leaves the old one alone in that case, and Activity says when you can delete the old client.

## [0.10.1] - 2026-12-29

### Fixed

- **"Loading your profile…" that did not end.** The page asked for your data before all of its own files were there. When the profile's file came a moment later than the data, the profile was left out, although nothing was lost. This happened mostly right after an update, when Windows checks the new files. The page now starts only when all its files are there.
- **Forms cannot be saved before they are filled.** While your details were still loading, **Save** under **Profile & resumes** or **Accounts & schedules** could have stored the empty boxes. **Save** now stays off until your details are in the form.
- If the first answer takes longer than 12 seconds, InboxPilot says so and asks again by itself.

## [0.10.0] - 2026-12-29

Ready for Google's rules for AI tools, which start on 1 February 2027.

### What you need to do

Google needs two more settings in your Google app before 1 February 2027. Until then everything works as before.

1. In Google Cloud, enable the [Gmail MCP API](https://console.cloud.google.com/apis/library/gmailmcp.googleapis.com) in the project of your Google app.
2. Under [Clients](https://console.cloud.google.com/auth/clients), open the client you use for InboxPilot, tick **Use this client for an AI-powered agent** and save.

Then open **Accounts & schedules** in InboxPilot and choose **Check again** on the account. It shows both steps too.

### Added

- **Gmail through Google's own service for AI tools.** Google lets AI tools reach Gmail only this way from 1 February 2027. Each account changes over once the two settings above are in place.
- **Google's question before an email goes out.** Google can ask for your OK. InboxPilot shows the question and the answers as Google wrote them, and never answers for you. Choose one of the **Always allow** answers and Google does not ask again for 90 days, so Automatic works without a click. InboxPilot still sends only what you approve or what your own rules allow.
- **Delete my data**, under **Model & setup → Data protection**. It signs InboxPilot out of every Gmail account at Google, destroys the key that opens your data and deletes the data.
- **Keep what was read from mail for 7 to 30 days**, under **Accounts & schedules**, or by saying it in Ask. Fewer than 30 days count at once, after your yes.
- **What happens with your mail, said before you connect.** InboxPilot tells you before Google's sign-in opens.

### Changed

- **Disconnecting an account removes everything made from its mail**, also from the copies made before an update.
- The first scan of a newly connected account looks back 30 days at most.

### From 1 February 2027

- **What InboxPilot makes from your mail is removed after 30 days**, as Google's rules ask: summaries, applications, answers in Ask, and your learned writing style, which it learns again from your newer letters. **This update removes nothing**, and InboxPilot tells you in the two weeks before the limit begins. Your mail, and everything you sent, stays in Gmail. Your profile, resumes and settings stay.
- InboxPilot can no longer open files attached to an email, because Google's service does not hand them over. It names the file and asks you to open it in Gmail.
- Live looks for new mail every few minutes, so that Google's daily allowance lasts the whole day.
- A draft you discard stays in Gmail until you delete it there.

## [0.9.1] - 2026-12-29

Your resume is read the way you wrote it, and an update never touches your data without a copy.

### Added

- **A copy of your data before every update.** The first start of a new version makes a copy, checks it, and only then opens your data. The last two copies are kept for 30 days in the `backup` folder of your InboxPilot data, as encrypted as the data itself. A new passphrase protects the copies too.

### Changed

- **The gear is in the left bar**, below the version.
- **App health shows only InboxPilot.** The charts measure the app and the AI model that works for it, each by itself. Other programs and the whole PC are no longer part of them.
- **The health report is a file on your PC.** **Save health report** puts the recent log into one ZIP in your Downloads folder. Nothing is sent, and no page on another site opens: you share the file yourself.
- **ATS score: links say what they are**, such as "GitHub, sales-dashboard", "LinkedIn", "PyPI" or "Certificate", one below the other.
- **ATS score: the list of jobs** shows the role and the company, the newest first. The fit score of a job is no longer in it, because it says nothing about the file you check.

### Fixed

- **ATS score: "Skills: Not found" for a resume with a full skills section.** A row such as "Languages: Python, SQL" was taken for a new section. Skills are now found in rows with a label, in rows that run over the line, in lists, tables and brackets, and without any heading. More headings are known, such as "Selected Projects" or "Open-Source Tools".
- **ATS score: skills of a job.** "RAG pipelines" is answered by "RAG", "databases" by "PostgreSQL", and "Basic knowledge of Python" by "Python". Communication and similar words are no longer asked of a resume.
- **Profile completeness showed 0% after an update.** Nothing was lost: the page waited for Ollama before it showed your profile. It now shows it at once, says so when it cannot load it, and tries again.
- **One job shown several times under Experience.** It is now one entry with its points as a list, in the words of your resume. Entries that were stored twice are shown as one.

## [0.9.0] - 2026-12-29

Control the whole app from the chat, check your resume, and see how InboxPilot is doing.

### Added

- **Change settings in Ask.** Say "change the initial lookback from 7 to 20", "set the minimum fit for automatic sending to 75%", "scan every 2 hours", "add Docker to my skills" or "turn on dark mode". InboxPilot changes it at once, shows the old and the new value, and can change it back. A change that lets it send or do more by itself is shown first and needs your "yes, change it". Ask also tells you what a setting is now. The [0.9 report](docs/reports/inboxpilot-0.9-control-and-health-report.md) shows how well new wordings are understood.
- **Lowest fit for Ask.** Under **Profile & resumes** you can leave weak matches out of Ask, for example every job below 75. The answer says how many did not pass, and one button shows them. Emails that name you, tests and interviews are always shown.
- **How the fit score works.** The rules, with your own numbers in them, are under **Profile & resumes**. Ask "why did Contoso get that score?" to see how one job got its score.
- **ATS score.** Upload a resume, or choose one of yours, and see it the way recruiting software does: a score out of 100, every check behind it, what to fix first, and the name, contact details, headings and skills that were read. Compare it with a job from your mail or one you paste. The file is read on your PC and is not kept.
- **Light, dark or the same as Windows.** The title bar follows too.
- **App health.** Live charts show how much of the processor, memory and graphics chip your PC uses and whether your model runs on the graphics chip. Below them you see what went wrong and how long things take. **Save health report** writes one ZIP to send to the developer. It says which part failed and why. It holds no name, address, email, company, resume, letter, question, password or key.
- **Suggestions from your own questions.** A new chat offers what you ask most. Once you talk, they make room for the conversation.

### Changed

- **Hide history** in Ask puts your earlier chats away and gives the conversation the whole width.
- **A settings menu behind the gear** holds the appearance, **Accounts & schedules**, **Email workspace**, **Model & setup**, **App health** and updates. The menu at the side keeps what you use every day.

### Not possible by a command

- Accounts, passwords, keys, approving a resume, switching off a check and deleting still stay in your hands.

## [0.8.1] - 2026-12-28

### Fixed

- After you connect your Gmail again with the permission it needs, applications no longer ask you to connect it again. The line comes off by itself within a few seconds, also from applications written by an earlier version. The applications still wait for you.

## [0.8.0] - 2026-12-27

Tell InboxPilot what to do, by typing or speaking.

### Added

- **Commands in Ask.** Say what you want, such as "apply to the jobs that fit me" or "write drafts for the best three", and InboxPilot turns it into steps: find the jobs, compare them with your profile, write the letters, check each one. You see every step as it happens, and you can leave the page while it works.
- **One list to confirm.** Before anything is sent you see each company, job, address and resume. Read a letter, take one off the list, then press **Send all** or say "yes, send them". A plain "yes" is never enough. At most 10 applications go out for one command, at least 3 minutes apart, with the same eleven checks, daily limit and time to cancel as before.
- **More you can say:** make a letter shorter or change it, use another resume, add interviews and tests to your calendar, check for new mail, switch account, cancel an application, pause sending, mark emails as reviewed, open a page.
- **Stop and Undo.** Say or press **Stop** and nothing more is started; applications that have not gone out come back to you. Drafts, letter changes and a change of account can be undone.
- **By voice.** Speak a command and it runs when you stop speaking. InboxPilot reads its answers and lists aloud with a voice on your PC. You can turn off both under **Model & setup**.
- **Routines.** Save a command that worked as a routine: it runs on the days and at the time you choose, for new jobs only, with its own lowest fit and number a day. You set it up and switch it off on the screen, under **Accounts & schedules**.

### Changed

- **Speech uses your graphics chip** (Intel, AMD or NVIDIA). A command is read in about half a second and your processor stays free for other programs. Without a graphics chip, speech uses only part of the processor, lets your other programs go first and shows your words when you stop speaking. You can turn the graphics chip off under **Model & setup**.
- **When InboxPilot starts Ollama,** Ollama may also use a graphics chip built into the processor, and it lets your other programs go first. **Model & setup** says where your model runs.
- When a command is not clear, or a name could mean two companies, InboxPilot asks one short question instead of guessing.
- "What is on my schedule tomorrow?" now also lists deadlines.

### Not possible by a command

- Connecting accounts, keys, limits, automatic sending, approving a resume, confirming your profile, switching off a check and deleting stay in your hands. InboxPilot says so and opens the right page.

### Fixed

- A list of openings no longer shows an empty name between an update and the next scan.

## [0.7.1] - 2026-12-27

Job titles, companies and addresses are read more strictly.

### Fixed

- **Job titles.** Only a real job title counts. "Work From Office", "6 months", "Selection Process" or a slogan is no longer taken for one, so no letter applies for it.
- **Companies.** A location, a "Follow us" line, a table row or half a sentence is no longer shown as the company.
- **Addresses.** A word glued to an address ("hr@contoso.comSubject") is cut off, and addresses in technical mail headers are ignored.
- **One application per email and address**, also when an email is read again.

### Changed

- When 0.7.1 first starts, unsent applications that no recruiter would have received are removed. Letters with a wrong job title are marked. The emails that were misread are read again at the next scan, and a new letter takes the place of a marked one.

## [0.7.0] - 2026-12-27

Applications that can go out by themselves, a page for all of them, and a clearer brief.

### Added

- **Manual or Automatic.** With **Manual**, every application waits for you, as before. With **Automatic**, an application goes out by itself when it passes **eleven checks**: the email asks for applications by email, the address belongs to the company, nothing looks like a scam, you meet the criteria, the job fits you, the letter is clean and your resume approved, you have not applied before, you are within your daily limit, it leaves from your personal Gmail, your profile and rules have not changed, and it is outside your quiet hours. Anything else waits, with the reason. Everyone starts with Manual.
- **Time to cancel.** An automatic application waits 10 minutes (you can choose 0 to 60) with **Cancel** and **Review first** in the app, and **Cancel** in a Windows notification.
- **Your drafts are in Gmail.** Each application is a real draft in your personal Gmail. Edit it in Gmail or in InboxPilot: the version in Gmail is the one that is checked and sent. This needs one new permission, so connect your personal Gmail again once.
- **Applications page.** Everything being written, waiting for you, about to go out and sent, in one place. Read a letter, change it and send it there.
- **Draft requests join a queue.** **Draft application** works during a scan, and your request goes ahead of the next email.
- **Limits you set:** applications a day, quiet hours, only these companies, never these.
- **Pause all sending** is always in view. **Emergency stop** ends all sending and signs InboxPilot out of every account.
- **Sending pauses itself** when something is wrong: Google ends the access, a send is not confirmed, the resume or draft no longer matches what was approved, unusually many go out within an hour, or two automatic applications come back.
- **"Undeliverable" emails say what happened.** You see which address failed, why, and what to do. The application is marked as not delivered, and that address is never written to automatically again.

### Changed

- **The brief has four groups:** High, Medium and Low priority, and General. Each email says why it is there, and the newest comes first. Show one group with the list at the top.
- **The account you choose decides everything.** With one account chosen, only its mail is fetched and only what came from it is shown, on every page and in Ask. Choose **All accounts** for both.
- **Cleaner cards.** Mail headers, quoted messages and repeated lines with your name are gone. A list shows the line that names you, once. Notes about how an email was read are under **More**.
- **Applications go out only from your personal Gmail.** An email that wants an answer from your university address becomes something for you to do.
- Automatic sending from earlier versions is set to Manual. Your approved recruiters become the list of addresses that may be written to automatically.

### Fixed

- **Draft application** no longer answers "InboxPilot is scanning your mail right now".
- A slogan or a sentence is no longer taken for a company or a role.

## [0.6.2] - 2026-12-27

### Changed

- **Ask knows more everyday questions**, such as "check my recent activity", "check my mail" and "any updates?". Before you connect Gmail, it says what to do first instead of "nothing found".

### Fixed

- **Roles from your resume arrive, and sooner.** On a resume with many skills the model could repeat itself until its answer was cut off, which left only a few simple suggestions. Its answer now has a limit.
- **Skills are read cleanly** when a group's name has a comma, such as "AI, ML & Data Science", and a skill such as "Generative AI (LLMs, RAG)" stays whole. An email address behind a link in your resume is found, and InboxPilot names only the details that are really missing.
- **Fit scores count the skills in brackets.** With "Structured Query Language (SQL)" in your profile, a job that asks for SQL now counts it as a skill you have.
- **Updates and the voice model carry on after a dropped connection.** A break in your internet used to stop an update midway, and choosing **Update now** again started it from the beginning. InboxPilot now continues from where it stopped, tries again by itself several times, and notices when a download has gone quiet.

## [0.6.1] - 2026-12-27

Speak to Ask, a profile that fills itself from your resume, and messages in plain words.

### Added

- **Speak your question in Ask.** Select the microphone (or press Alt+V) and talk. Your words appear in the question box while you speak, so you can correct them, add to them by typing, or ask. InboxPilot stops listening after three seconds of quiet, when you choose **Done**, or when you leave Ask. **Cancel** takes the words back out.
  - Your speech is turned into text **on your PC** by OpenAI's Whisper large-v3-turbo model, run by whisper.cpp, which now comes with InboxPilot. Recordings are held in memory only while they are read. They are never saved or sent anywhere.
  - The first time, InboxPilot asks before it downloads the voice model (547 MB). After that, voice works without internet. Remove the model at any time under **Model & setup**.
  - On a slow PC you can choose Groq's free Whisper service instead. It is off until you add your own Groq key and agree to send recordings there.
- **Upload your resume and your profile fills itself.** Choose your resume as a PDF or Word file under **Profile & resumes**. InboxPilot fills in your contact details, education, GitHub, LinkedIn, portfolio and LeetCode links, skills, projects, experience and achievements in one go. Anything your resume does not say stays empty.
- **Roles that suit you.** InboxPilot reasons over your resume to suggest target roles, and shows which of your skills and projects each one is based on. A role is kept only when at least two of its reasons are really in your resume.
- **No setup before the first upload.** If you have not chosen a model, InboxPilot uses one that suits your PC and starts Ollama if needed. Without any model it still reads your contact details, links, education and skills.

- **Ask understands questions the way you say them.** "What do I have today?", "Am I free on Monday?" and "Did anyone write back to me?" now reach the right answer. A short follow-up such as "and tomorrow?" goes on from the question before it. When the words alone are not enough, your chosen model picks which of InboxPilot's read-only lookups to use. The rows still come only from your mail.
- **Your day in one answer.** Ask lists events and deadlines together for a day or a week, and the newest important emails.
- **Drives you can apply to.** Answers about openings show whether you are eligible, your fit score and, when you ask for the best ones, the best fit first.

### Changed

- **Messages in plain words.** Every notice, question and error is written for the person who uses InboxPilot, with no address, port, code or other technical detail. Questions such as "Delete this conversation?" open in InboxPilot's own window instead of the browser's pop-up. Windows notifications carry InboxPilot's name and icon.
- One **Everything is correct** button confirms your filled-in profile and can approve the same resume for applications. Until you confirm, nothing is sent automatically.
- A detail in your resume that differs from your profile never replaces it. InboxPilot shows both and lets you choose.
- GitHub and portfolio import moved to **Add more from GitHub or your portfolio**, below your profile. The template for a hand-written profile file is gone; files you already made still work.
- The desktop app lets only InboxPilot's own page use the microphone, and only after you select it.

## [0.6.0] - 2026-12-27

Profile hub and knowledge base, Phase 2 of the [1.0 plan](docs/roadmap/inboxpilot-1.0-plan.md): InboxPilot learns your education, projects and experience from your own documents. It checks your eligibility for each drive, scores how well each job fits and why, and gives letters the facts of your own work. The [Phase 2 report](docs/reports/inboxpilot-0.6-phase2-report.md) explains how each part works.

### Added

- **Import your profile** under **Profile & resumes**. Sources you can import:
  - a `master_profile.md` (a template is offered for download);
  - a resume in PDF, Word, TXT or LaTeX;
  - your LinkedIn **Save to PDF** file;
  - your public GitHub repositories;
  - one portfolio page.

  Markdown, LaTeX and LinkedIn files are read by code, section by section, with no model. A resume without headings is read by your scanning model. GitHub and the portfolio page are read only after you tick a box, and only once.
- **Review before anything changes.** Each import lists every fact it found, grouped as details, skills, projects, experience, achievements and preferences. It also lists the sections it would add to the knowledge base. You tick what to keep. Sections with your date of birth, address or salary are never stored or used.
- **Profile completeness.** A meter shows what matching still needs and why: your CGPA for drives, your backlogs, your projects for fit reasons, and so on.
- **Education, links and preferences.** Form fields for:
  - your degree, branch, graduation year, CGPA, Class 10 and 12 marks and backlogs;
  - your links;
  - the roles, job types and domains you want, and companies to skip;
  - skills a letter must never claim;
  - the minimum fit for automatic sending.
- **Knowledge base.** Imported sections become passages that InboxPilot searches by meaning with `nomic-embed-text` on your PC, or by shared words until it is installed. You can search it yourself and remove a source at any time.
- **Eligibility.** InboxPilot compares a drive's or post's stated criteria with your education: CGPA, Class 10 and 12 and degree percentages, batch, branch and backlogs. Each email and post says *Eligible*, *Not eligible* with the reason, or *Eligibility unknown* with what to add. A missing fact is never treated as a failure. No application is drafted for a post you are not eligible for.
- **Fit score with reasons.** Each job and each post in a list gets a score from 0 to 100, with the skills that match, the skills that are missing and your project or internship closest to it. An example: *"Strong fit (88): Python and FastAPI match; closest to your project ResumeLens. Missing: Java."*

### Changed

- **Letters draw on your own work.** A tailored letter gets the passages of your projects and experience closest to the job, cleaned of pay, dates, contact details and notes about your records. A letter that names a skill you marked *never claim* is held for review.
- **The resume closest to the job.** With more than one approved resume, each draft for review gets the one closest to the job by meaning, and the draft says why. Your default resume wins a near tie and is always used for automatic sending.
- **Automatic sending also needs a good fit.** An application below your minimum fit (75 unless you change it), or for a post you are not eligible for, waits for your review instead of being sent.
- **Extract profile** on a resume is now **Import into profile**, and opens the same review.
- The Network activity panel lists two new destinations. **GitHub profile** is api.github.com, reached only for the user whose repositories you import. **Your portfolio page** is reachable for one minute after you ask to import it. Private and local addresses are refused.

### Fixed

- Job skills such as "machine learning", "scikit learn" and "data analytics" are no longer taken for soft skills and left out of matching.

## [0.5.0] - 2026-12-26

Understanding, Phase 1 of the [1.0 plan](docs/roadmap/inboxpilot-1.0-plan.md): InboxPilot follows your mail live, reads dates, companies and changes with code, holds back likely scams, and answers questions in a new **Ask** screen.

### Added

- **Live sync** (the new default under **Accounts & schedules → When scans run**). Every 90 seconds InboxPilot asks Gmail what reached your inbox since the last check and reads only that; with nothing new, no model starts. **Every few minutes** and **At fixed times** remain.
- **Ask.** A chat screen for your tests, deadlines, shortlists, drives, placement-office mail and replies. Answers are tables or cards built from what InboxPilot has read, each row linked to its email; nothing is invented. Conversations stay encrypted on this PC for 30 days and can be deleted.
- **Scan all accounts at once.** **Scan now** offers **All accounts**. Every account's new mail shares one queue, read in order: replies to your applications, interview and test calls, placement-office rounds, then the rest.
- **Changes and cancellations.** An email that moves or cancels a test or interview updates the earlier one, and its calendar entry, instead of adding a second. If it could mean several events, InboxPilot asks which.
- **Filtered.** What a scan leaves out (job portals, promotions, lists that do not name you, likely scams) is listed with its reason, and **Read it anyway** has the next scan read it in full.
- **Genuineness check.** Calls in personal mail that ask for a fee, card details or a chat-app interview are held back as likely scams; doubtful ones are shown with their warning signs and never go on your calendar.
- **Job portals of your own** under **Scan schedule → Other job portals**.

### Changed

- **Dates are read by code**, in words ("9th December 2026 by 10.00 am"), numbers and ISO times, with your time zone and the email's sent date. Deadlines are kept apart from events, a postponement keeps the old time, and two days for one round are offered as a choice.
- **The company and role come from the email's own words** first: labelled lines, table rows and the subject shapes placement offices use. Your own university is never taken as the company.
- Placement-office mail is recognised from batch lists and PAT addresses too, and its round notices are always read. So is a new drive whose subject does not say which batch or programme it is for.
- **Lists of openings are about three times faster.** Code reads each post's company, role, skills, eligibility and deadline and writes the summary; the model only labels each post's fit in one short call. With qwen3:8b, a 3-company digest takes 5 to 7 seconds instead of about 20.
- A notice that lists other students by ID and not you is marked so and kept off your calendar. Notices sent to the whole batch go on your calendar only if they name you, or you registered for that drive or applied to the company.
- Text written to an AI assistant inside an email is removed before any model reads it.
- An email that reached both inboxes, or was forwarded unchanged, is read once and shown once. A job that reached both is drafted once.
- An account that cannot be reached no longer stops the others from being scanned.

### Fixed

- **Read it anyway** in Filtered now reaches InboxPilot's service.

## [0.4.0] - 2026-12-08

New foundations for the agent features of the [1.0 plan](docs/roadmap/inboxpilot-1.0-plan.md): safer storage, an optional passphrase lock, a sandboxed attachment reader, Google's Personal mode and builds made in the open. The [Phase 0 report](docs/reports/inboxpilot-0.4-phase0-report.md) explains how each part works.

### Added

- **Passphrase lock.** **Model & setup → Data protection** can add a passphrase. InboxPilot then locks by hand or after 5, 15 or 30 minutes, 1 hour or 4 hours without use; while locked it holds no key and does not scan. Wrong passphrases wait longer each time, up to 30 seconds.
- **Personal-mode Google apps.** Under **Connect Gmail**, **Or connect one account with its own Personal-mode app** connects an account through a Google app that only that account can sign in to: no publishing, no unverified-app screen, and the account stays connected. Each account can use its own app; the shared Google app still works.
- **Audit log.** Sends, settings changes and security events are recorded in a chain of keyed hashes, so a changed, removed or inserted entry shows.
- **Retries that survive a restart.** When Google cannot be reached as you disconnect an account, InboxPilot keeps asking it to cancel the access for about 3 days, even across restarts.
- **Evaluation set.** `npm run eval` scores InboxPilot's real scan over 151 made-up emails against the 1.0 plan's targets.

### Changed

- **Your data moves to `%LOCALAPPDATA%\InboxPilot Data`.** The first start copies it from `%APPDATA%\OllamaMail` into an SQLite database, checks the copy in full and keeps the old files in its `backup` folder. Records are encrypted one by one with AES-256-GCM, with a key for each kind of data, and deleted records are overwritten. Google access tokens are no longer saved: InboxPilot gets a new one after each start.
- **Attachments are read in a sandbox** that cannot read your other files, write files, start programs or reach the network, with limits on time, memory and size.
- InboxPilot reaches Gmail through one interface, so Google's Gmail MCP server can replace the REST API later.
- Releases are built by GitHub Actions from the public source, with a build provenance attestation, then signed with the offline release key. `gh attestation verify <file> -R udityamerit/inboxpilot` shows which commit built a file.
- Uninstalling with **Also delete my InboxPilot data** removes both the new and the old data folder.
- Running from source needs Node.js 24 or later. The Windows download includes it.

## [0.3.5] - 2026-12-08

Faster scans that show only what matters, and application drafts from lists of openings that give a recruiter's address.

### Added

- **Fetch: Important only** (the default) or **All emails**, next to **Scan now**. With Important only, new mail is sorted first by sender, subject and Gmail's preview: rules leave out job-board alerts and promotions, one model call sorts up to 25 emails, and only the emails picked are read in full. Emails skipped this way are read when you choose All emails. With real mail, 29 personal emails were sorted in about 17 seconds and 4 read in full, where reading every one took about 8 minutes.
- **Lists of openings.** An email that lists job or internship posts with a recruiter's address under each, such as a placement office's, is split into one opening per address. Code finds and splits at the addresses; the model labels each post's role, company, skills and fit. The alert lists every opening with its recruiter and how well it fits your profile.
- Openings that fit your profile at least partly get an application draft after the scan has read every important email; each letter sees only its own post. **Draft application** next to an opening drafts any other.
- **Student or employee IDs** takes several IDs separated by commas, such as a register number and a placement portal ID. A register number that is part of a university email address counts as your ID too.

### Changed

- In a university or work inbox, the model picks only high-priority mail, and code looks inside the emails it left out: a list of openings with recruiters' addresses, or your name, email or ID in the email or an attached list, means the email is read. A selection list that does not name you is not read.
- Drafts are prepared only for emails that give a recruiter's address.
- Applications are sent from your personal Gmail, never from a university or work account. A draft from a university email is addressed from your personal Gmail and says so if that account cannot send yet.
- Messages such as "Draft discarded" or "Model saved" appear as a short pop-up that closes after about 1.5 seconds; longer messages stay a little longer, and errors stay until you close them.
- Email text is read up to 60,000 characters (was 16,000), so addresses at the end of long lists are found.

## [0.3.4] - 2026-12-08

### Fixed

- **Updates no longer fail while Ollama runs.** InboxPilot started Ollama in its own program folder. Ollama, and every model it loaded, kept that folder in use, so Windows refused to replace it: setup stopped with "Windows is still using files". InboxPilot now starts Ollama in your user folder.
- **No more leftover model processes.** When InboxPilot closed the Ollama it had started, the model runners (llama-server) kept running with the model in memory until Windows restarted. InboxPilot now ends Ollama together with its runners.
- **Setup replaces a folder that is still in use.** When another program keeps the InboxPilot folder itself open, setup now swaps the folder's contents and puts everything back if a file cannot be moved. Updates from 0.3.3 and older, whose Ollama may still hold the folder, install too.

## [0.3.3] - 2026-12-08

A security and production release. InboxPilot now meets the production standard: nothing in the app is a test, sample or preview.

### Security

- **The local session secret is never served over HTTP.** Before, any program on the computer, including those of other Windows users, could read it from `/api/session` and use the local service. Now the desktop app reads it from the service's private output pipe and gives it only to its own window, and a browser tab gets it once through a one-time link that expires after 2 minutes. A second start reads it from `service.json`, where it is encrypted for your Windows account.
- **Only the services InboxPilot needs.** Every connection passes an allow list (Google sign-in, Gmail and Calendar; GitHub for InboxPilot's releases; the free cloud model providers OpenRouter, Groq and Google Gemini, which InboxPilot contacts only with a key you added; Ollama on this computer). Redirects are checked at each step and anything else is blocked.
- **Network activity** in **Model & setup** lists every connection since InboxPilot started: time, service and address, never contents.
- **Disconnecting an account revokes InboxPilot's access at Google**, so its tokens stop working everywhere. If Google cannot be reached, the app says so and links to your Google permissions page.
- **Clean logs.** Tokens, keys, the session secret and email addresses are masked in `service.log`.
- **Signed updates.** Each release file is signed with InboxPilot's release key (Ed25519, `.sig` next to the file). The app downloads and installs an update only when the signature matches the key built into it.
- [SECURITY.md](SECURITY.md) explains how to report a vulnerability and how InboxPilot protects your data. CodeQL, Dependabot and a Windows test workflow now check every change.

### Removed

- **Try a sample email** in the workspace, and the "Automation preview" and "Developer preview" labels. The sidebar shows the version you run.

### Changed

- The model check says whether the model answered accurately enough, without mentioning a sample.
- **Connect Gmail steps** now publish your Google app instead of leaving it in Testing: add the website's links under **Branding**, then **Publish app** under **Audience**. You need no test users, and accounts no longer sign out every 7 days. Google's warning now leads through **Advanced** and **Go to InboxPilot (unsafe)**. The app, website, README and release notes show the same steps.

## [0.3.2] - 2026-12-07

### Added

- **Update now.** When a new version is out, InboxPilot downloads the installer itself, checks it against the checksum published with the release, installs it silently and opens again. No file to download or open by hand. Your profile, resumes, accounts and settings are kept.
- **Install updates automatically**, under **Check for updates** and in the update banner. InboxPilot then downloads each update in the background and installs it after a two-minute notice with **Install now** and **Not now**. It waits while a scan or model task is running, and reopens in the notification area when the window is not in use.
- **See the steps to connect Gmail** in **Accounts & schedules** opens the step-by-step guide on the website.

### Changed

- Setup accepts `/UPDATE` (a silent update that keeps the desktop shortcut only if there is one, and reopens InboxPilot even when the update fails) and `/BACKGROUND`.

### Fixed

- A failed update no longer leaves InboxPilot closed: the previous version opens again and the app reports what happened, without trying the same update again by itself.

## [0.3.1] - 2026-12-07

### Changed

- **Google app setup** lists each step to create your own Google app, with links to the Google Cloud pages. The panel also explains Google's "hasn't verified this app" warning and the weekly reconnect while your Google app is in Testing. The website, README and release notes show the same steps.

## [0.3.0] - 2026-12-07

### Added

- **InboxPilot desktop app.** `InboxPilot.exe` opens InboxPilot in its own window, with its own taskbar button and icon, instead of a browser tab at `http://127.0.0.1:3210`. The local service runs hidden in the background and stops with the app. The window remembers its size and position.
- Google sign-in opens in your default browser and then offers to open InboxPilot again. The app notices the new account by itself and comes to the front.
- With **Start with Windows** on, InboxPilot starts as an icon in the notification area. Closing the window keeps it running there; **Quit InboxPilot** in the icon's menu stops it.
- Links to other websites open in your default browser, never inside the app window.
- **Download page** at <https://udityamerit.github.io/inboxpilot/>, with the latest installer, its checksum and an **Open InboxPilot** button that opens the installed app.

### Changed

- The installer, the Start menu and desktop shortcuts and **Start with Windows** open the desktop app. The portable ZIP includes `InboxPilot.exe`; `Start InboxPilot.cmd` now opens it.
- Packages bundle the Microsoft WebView2 SDK files, a pinned version checked by hash and signature. The WebView2 Runtime itself comes with Windows.

### Fixed

- Opening InboxPilot a second time no longer fails with "port is busy". It brings the open window to the front, or reuses the service that is already running.
- When another program uses port 3210, InboxPilot uses a free port instead of failing to start.

## [0.2.4] - 2026-12-07

### Fixed

- The sidebar shows the version that is running. Version 0.2.3 showed "v0.2.2".

## [0.2.3] - 2026-12-07

### Added

- **Windows installer.** `InboxPilot-<version>-windows-x64-setup.exe` installs InboxPilot for your Windows account without administrator rights, adds Start menu and desktop shortcuts and an entry in **Installed apps** with an uninstaller. Running a newer installer closes InboxPilot, replaces the app and keeps your data and the **Start with Windows** setting. The uninstaller keeps your data unless you choose to delete it.
- The update banner offers the installer when a release has one, and the portable ZIP otherwise.
- A review note when a letter claims a technology or language the job email asks for (such as Linux) that your resume and profile do not name.
- **Discard draft** removes an unsent application you do not want; the email can be drafted again later.

### Changed

- Each checksum file is named after the file it verifies, such as `InboxPilot-0.2.3-windows-x64-setup.exe.sha256`.

### Fixed

- Drafting an application from an email that failed processing no longer fails with "The local service encountered a problem".
- A date followed by a new sentence ("6 December. My …") is no longer reported as a detail copied from an earlier application.
- Adding the missing recipient or resume to a draft clears the matching review warning.
- A job board that sends a digest (such as hirist.com) is no longer taken as the hiring company.
- Unexpected errors are printed in the launcher window so they can be reported.

## [0.2.2] - 2026-12-07

### Added

- **Update notice.** InboxPilot checks the public releases page after it starts and twice a day. A **Download update** banner and one Windows notification appear when a newer version exists; **Check for updates** checks now. When GitHub's API limit for a shared network is reached, the plain releases page is used instead.
- **Free cloud models.** Save a free OpenRouter, Groq or Google Gemini key in **Model & setup** to choose from the ten strongest free models of each provider. A failing model falls back to the next free model, then to other providers.
- **Applications in your own voice.** Letters are written for each job in the style learned from your Sent applications. Full-length letters are preferred, and chosen letters can be excluded from learning.
- **Profile extraction.** Your name, skills and projects are extracted from an uploaded resume, and resume hyperlinks are read from PDF and DOCX link annotations.
- **Privacy indicator.** The sidebar shows whether email text stays on this computer or is sent to a cloud provider.
- **Live scan progress.** The status line shows how many emails have been checked, and new alerts appear while the scan runs.
- **Open original email** opens the exact message in Gmail, and **Queue another scan** rereads an email on the next scan, even when it is older than the scan window.
- VS Code launch configurations for starting the app and running tests.

### Changed

- When every connected provider is out of free quota, the scan stops cleanly and says when the quota returns, instead of marking each email as failed.
- Low-importance job emails are summarized but no longer drafted automatically.
- Resume suggestions put the skills a job asks for first, matching near names such as "LLM" and "LLMs".
- Answers from weaker models with null, comma-separated or oddly named fields are normalized instead of discarded. Local models get a larger context so long emails keep their instructions.
- Scan times accept `7:00` as well as `07:00`.

### Fixed

- The Windows ZIP uses standard forward-slash paths, so every extractor unpacks it correctly.
- Job boards and alert services are never used as the application recipient.
- Letters no longer mention joining dates, pay, duration, location or availability.
- A greeting, mailing-list footer or tracking link naming you no longer counts as an identity match.
- HTML-only emails, entity padding, embedded style sheets and meeting links behind "Join" buttons are read correctly.
- A draft you are editing is never replaced by a refresh, and a removed resume can no longer stay selected in your settings.
- Copying a result falls back to a hidden selection where the browser blocks clipboard access.

### Removed

- Unused helper scripts and the outdated verification notes.

## [0.2.1] - 2026-12-07

First version in this repository.

### Added

- Local Node.js server bound to `127.0.0.1`, with Host and origin checks, an API token and a content security policy.
- Buildless browser UI with Daily assistant, Profile & resumes, Accounts & schedules, Email workspace and Model & setup.
- Gmail and Google Calendar access through a desktop OAuth flow with PKCE.
- Scheduled scans with catch-up after sleep, separate progress per account and Windows notifications.
- Attachment and resume parsing (PDF, DOCX, XLSX, CSV, text) in a bounded subprocess, with local vision-model OCR for images and scanned PDFs.
- Encrypted local state (AES-GCM, key protected by Windows DPAPI).
- Resume library with suggestions and LaTeX export for Overleaf.
- Start with Windows task and a packaging script for the Windows x64 ZIP.
- InboxPilot brand identity, replacing the earlier Ollama Mail name while keeping existing data.

[Unreleased]: https://github.com/udityamerit/inboxpilot/commits/main
[0.3.5]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.3.5
[0.3.4]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.3.4
[0.3.3]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.3.3
[0.3.2]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.3.2
[0.3.1]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.3.1
[0.3.0]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.3.0
[0.2.4]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.2.4
[0.2.3]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.2.3
[0.2.2]: https://github.com/udityamerit/inboxpilot-releases/releases/tag/v0.2.2
[0.2.1]: https://github.com/udityamerit/inboxpilot/tree/b1e9448
