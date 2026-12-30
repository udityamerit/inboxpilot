<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/logo-dark.svg">
  <img src="public/logo.svg" alt="InboxPilot" width="380">
</picture>

### Your inbox. A clear next step.

A local-first Gmail assistant for students, employees and job seekers.<br>
InboxPilot reads your mail on your own computer, brings the important messages forward<br>
and prepares the next step: a reminder, a calendar event or an application ready for your review.

<br>

[![Website](https://img.shields.io/badge/website-udityamerit.github.io%2Finboxpilot-173F50?style=flat-square)](https://udityamerit.github.io/inboxpilot/)
[![Version](https://img.shields.io/github/v/release/udityamerit/inboxpilot-releases?style=flat-square&label=version&color=2C8C83&labelColor=173F50&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0Ij48cmVjdCB3aWR0aD0iNjQiIGhlaWdodD0iNjQiIHJ4PSIxNiIgZmlsbD0iIzE3M0Y1MCIvPjxwYXRoIGQ9Ik0xNCAyOXYxN2E0IDQgMCAwIDAgNCA0aDI4YTQgNCAwIDAgMCA0LTR2LTlNMTQgMzZoMTFsNCA2aDhsNC02aDkiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZiIgc3Ryb2tlLXdpZHRoPSIzLjYiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxwYXRoIGQ9Im0yNiAyNCAyNC0xMS0xMCAyNC01LTEwWiIgZmlsbD0iI0I4RTREQyIvPjxwYXRoIGQ9Im0zNSAyNyAxNS0xNC0xMCAyNFoiIGZpbGw9IiMyQzhDODMiLz48L3N2Zz4%3D)](CHANGELOG.md)
[![Signed updates](https://img.shields.io/badge/updates-signed-2C8C83?style=flat-square)](SECURITY.md)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64-0078D4?style=flat-square&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTIgMmg5LjV2OS41SDJ6TTEyLjUgMkgyMnY5LjVoLTkuNXpNMiAxMi41aDkuNVYyMkgyek0xMi41IDEyLjVIMjJWMjJoLTkuNXoiLz48L3N2Zz4%3D)](#quick-start)
[![Node.js](https://img.shields.io/badge/node.js-%E2%89%A5%2024-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Privacy](https://img.shields.io/badge/privacy-local--first-2C8C83?style=flat-square)](#privacy-and-security)
[![License](https://img.shields.io/badge/license-Apache%202.0-D22128?style=flat-square&logo=apache&logoColor=white)](LICENSE)

[![Ollama](https://img.shields.io/badge/Ollama-local%20models-000000?style=flat-square&logo=ollama&logoColor=white)](https://ollama.com/)
[![Gmail API](https://img.shields.io/badge/Gmail-API-EA4335?style=flat-square&logo=gmail&logoColor=white)](https://developers.google.com/gmail/api)
[![Google Calendar](https://img.shields.io/badge/Google%20Calendar-API-4285F4?style=flat-square&logo=googlecalendar&logoColor=white)](https://developers.google.com/calendar)
[![Free cloud models](https://img.shields.io/badge/cloud%20%28optional%29-OpenRouter%20%C2%B7%20Groq%20%C2%B7%20Gemini-6E56CF?style=flat-square)](#choose-a-model)

**Visit the website: [udityamerit.github.io/inboxpilot](https://udityamerit.github.io/inboxpilot/)**<br>
Read what InboxPilot does and how it keeps your mail private, then download it for Windows.

[Website](https://udityamerit.github.io/inboxpilot/) · [Features](#features) · [How it works](#how-it-works) · [Quick start](#quick-start) · [Connect Gmail](#connect-gmail) · [Privacy](#privacy-and-security) · [Development](#development) · [Changelog](CHANGELOG.md) · [License](#license)

<br>

<a href="https://udityamerit.github.io/inboxpilot/"><img src="docs/inboxpilot-intro.gif" width="720" alt="Animated introduction in four parts: InboxPilot sorts new mail, brings the interview, shortlist and opening forward, answers a question about this week's tests, and prepares an application that waits for approval."></a>

<sub>InboxPilot in 26 seconds: sort, highlight, ask, apply. Illustration with made-up emails.</sub>

</div>

---

## Why InboxPilot

Important messages such as interview invitations, test links, shortlists and job openings get lost among newsletters and job-board alerts. InboxPilot follows your Gmail as mail arrives, matches every message against a profile you confirmed and surfaces only what needs you. Analysis runs on a local model through [Ollama](https://ollama.com/) by default, so your mail does not leave your computer unless you choose a cloud model.

You decide how much happens on its own: calendar events and emails need permissions you grant, and every application waits for your approval unless you switch to **Automatic** or save a routine that sends. Both send only what passes eleven checks.

## Features

| Feature | What it does |
| --- | --- |
| **Smart triage** | Rules read the sender first: replies to your applications, interview and test calls, and placement-office rounds are always read; job portals and promotions are filtered. The model sorts the rest against your confirmed profile. |
| **Live sync** | Follows new mail in every connected account within minutes, and reads each email once even when it reaches two inboxes. |
| **Ask** | A chat about your mail: tests this week, deadlines in the next two days, lists that name you, new openings. Type or speak: the microphone turns your words into text in the question box, on your own PC. Answers are tables built from what InboxPilot has read, each row linked to its email. |
| **Commands** | Say or type what you want done, such as "apply to the jobs that fit me". InboxPilot turns it into steps you can watch and stop: find the jobs, compare them with your profile, write the letters, check each one. Then you confirm one list, and only that list is sent. When something is not clear it asks. |
| **Settings by chat** | "Change the initial lookback from 7 to 20", "set the minimum fit to 75%", "scan every 2 hours", "turn on dark mode": Ask changes the setting, shows the old and the new value and can change it back. A change that lets InboxPilot do more by itself needs your yes first. |
| **Routines** | Save a command as a routine that runs at the days and time you choose, for new jobs only, with its own lowest fit and number a day. |
| **Dates and changes** | Code reads dates and times in the email's own words, keeps deadlines apart from events, and links a postponement or cancellation to the earlier event instead of adding another. |
| **Filtered, with reasons** | What a scan leaves out is listed with its reason. Likely scams (a fee, card details, a chat-app interview) are held back there until you choose **Read it anyway**. |
| **Attachment reading** | Reads text PDFs, DOCX, XLSX, CSV and plain text. Finds your exact student or employee ID and email address in shortlists and result sheets. Images and scanned PDFs are read with a local vision model. |
| **Reminders and Calendar** | Windows notifications for important mail and reminders before events. Once you grant permission, adds Google Calendar events for what is yours: calls to you, rounds that name you, and drives you registered for; moves or marks them cancelled when plans change. |
| **Profile hub** | Upload your resume as a PDF and InboxPilot fills in your details, education, links, skills, projects and experience, and suggests target roles with the reasons for each. You check it once before it is used in applications. You can add your LinkedIn PDF, public GitHub projects or a portfolio page. |
| **Eligibility and fit** | Checks each drive's criteria (CGPA, marks, batch, branch, backlogs) against your education. Scores each job from 0 to 100 with the skills that match, what is missing and the project of yours closest to it. Explains how each score came about, and can leave weak matches out of Ask. |
| **ATS score** | Reads a resume the way recruiting software does and scores it out of 100, with every check, what to fix first and the keywords of a job you compare it with. Runs in code on your PC, without a model. |
| **Applications in your own voice** | Learns your writing style from applications in your Sent mail and drafts tailored, professional letters for relevant openings, with your resume attached and your signature at the end, exactly once. |
| **Manual or Automatic** | Each application is a real draft in your personal Gmail. Approve it yourself, or let InboxPilot send the ones that pass eleven checks, with time to cancel, a daily limit, quiet hours, a pause button and an emergency stop. |
| **A clear brief** | Four groups (High, Medium, Low, General), newest first, each email with the reason it is there. Shows one account or all of them, as you choose. |
| **Resume library** | Attaches the resume your profile was filled from to every application. Keeps several PDF, DOCX, TXT or LaTeX resumes, so that you can choose another one or let each application get the one closest to the job. Imports your profile from them and suggests improvements without inventing credentials. Exports LaTeX for Overleaf. |
| **Any model you like** | Works with every installed Ollama text model (Qwen, Gemma, Llama, Mistral and others), or with free cloud models that fall back automatically when one fails. |
| **Live or scheduled scans** | Live by default; or every few minutes, or at the times you choose with catch-up after sleep. |
| **Email workspace** | Paste any email to summarize it, extract job details or draft a reply on demand. |
| **App health** | Live charts of the processor, memory and graphics chip that InboxPilot and its AI model use, how long things take and what goes wrong in the version you use. Solved problems of earlier versions, and what lay outside InboxPilot such as a lost internet connection, are folded away below. Saves the recent log as a ZIP on your PC, to share yourself. It holds nothing about you or your mail. |
| **Light and dark** | Light, dark or the same as Windows. |

## How it works

```mermaid
flowchart LR
    Gmail[("Gmail")] -- "read-only OAuth" --> Fetch["Fetch<br/>new and changed mail"]
    Fetch --> Sort["Sort<br/>important only"]
    Sort --> Analyze["Analyze<br/>against your profile"]
    Analyze --> Act["Act<br/>alerts, reminders, drafts"]
    Act --> Checks{"Your approval, or<br/>eleven checks"}
    Checks --> Out["Personal Gmail<br/>Calendar event"]
    Analyze <--> Local["Ollama<br/>on this computer"]
    Analyze <-. "optional" .-> Cloud["Free cloud models<br/>OpenRouter · Groq · Gemini"]
    Act --> Store[("Encrypted<br/>local state")]
```

1. **Fetch.** In Live mode InboxPilot asks Gmail every 90 seconds what reached the inbox since the last check; otherwise a search covers the time since the last scan, 50 messages a page. From 1 February 2027 all of this goes through Google's Gmail MCP server, whose daily allowance InboxPilot spreads over the day, so Live then looks every few minutes ([Google's rules](#googles-rules-for-ai-tools)). Every account's new mail shares one queue, read in order: replies to your applications, interview and test calls, placement-office rounds, then the rest. An email that reached two inboxes is read once.
2. **Sort.** With **Fetch: Important only** (the default), new mail is sorted first by sender, subject and Gmail's preview: rules leave out job-board alerts and promotions, and one model call sorts up to 25 emails. In a university or work inbox, code also looks inside the emails the model left out: a list of openings with recruiters' addresses, or your name, email or ID, means the email is read. A selection list that does not name you is not. Only the emails picked are read in full. **Fetch: All emails** reads every new email.
3. **Analyze.** Code reads what has a fixed shape first: dates and times, the company and role, eligibility, and whether the email moves or cancels an earlier event. Text addressed to an AI assistant is removed. The message, its attachments and your confirmed profile then go to the selected model with a strict JSON schema, and code fills what the model left blank from the email's own words. A list of openings is read by code, post by post, and the model only labels each post's fit in one short call. Invalid answers get one bounded repair attempt and are then rejected rather than shown.
4. **Act.** Application code, not the model, decides what happens next: notify, remind, add a calendar event, prepare a draft or, in Automatic, send one that passed every check. Models never receive shell, filesystem or sending tools.

## Quick start

**Requirements:** Windows 10 or 11 (x64) with the Microsoft Edge WebView2 Runtime (included in Windows 11 and in up-to-date Windows 10), [Ollama](https://ollama.com/download) with at least one text model, or a free cloud API key, and a Google account.

### Option A: Windows installer

1. Download the latest `InboxPilot-<version>-windows-x64-setup.exe` from the [download page](https://udityamerit.github.io/inboxpilot/) or the [releases page](https://github.com/udityamerit/inboxpilot-releases/releases/latest).
2. Open it and choose **Install**. It installs for your Windows account only (no administrator rights) into `%LOCALAPPDATA%\Programs\InboxPilot` and adds InboxPilot to the Start menu and, if you keep the box ticked, the desktop. Node.js and the document parsers are bundled, so no `npm install` is needed. The installer is not code-signed, so Windows SmartScreen may say it protected your PC: choose **More info**, then **Run anyway**, after comparing the file with the published `.sha256` checksum if you like.
3. InboxPilot opens in its own window, like any other desktop app. Opening it again from the Start menu or the desktop brings the open window to the front instead of starting a second copy.

Scans, live or scheduled, run while InboxPilot is open. With **Start with Windows** on, InboxPilot starts with Windows as an icon in the notification area: closing its window then keeps it running there, and **Quit InboxPilot** in that icon's menu stops it. Without it, closing the window quits InboxPilot.

Links to other websites open in your default browser. If the WebView2 Runtime is missing, InboxPilot offers to download it or to open in your browser instead.

To remove it, use **Settings > Apps > Installed apps > InboxPilot > Uninstall**. Your profile, resumes, drafts and settings are kept unless you tick **Also delete my InboxPilot data**.

The portable `InboxPilot-<version>-windows-x64.zip` is still published: extract the entire ZIP to a permanent folder and double-click **InboxPilot.exe**.

### Updates

InboxPilot checks the [releases page](https://github.com/udityamerit/inboxpilot-releases/releases) shortly after it starts and twice a day; **Check for updates** in the settings menu (the gear) checks now. The check asks GitHub for the latest version number only; no account or mail data is sent. When a newer version exists, a banner appears and Windows shows one notification.

Choose **Update now**: InboxPilot downloads the new installer, checks its checksum and InboxPilot's release signature, installs it and opens again. Your profile, resumes, accounts and **Start with Windows** setting are kept. Tick **Install updates automatically** (under **Check for updates**) to have InboxPilot do this by itself: it downloads each update in the background, shows a two-minute notice with **Install now** and **Not now**, and waits while a scan is running. If an update cannot be installed, InboxPilot keeps the previous version, opens again and says so.

You have the new version only after InboxPilot has opened again; until then the banner says which version you have. If you close InboxPilot while an update is downloading, it asks first. Close it anyway and the banner says **The update was not finished** the next time, and **Continue** downloads only the missing part.

An update that does not work goes back by itself: the version before stays on your PC until the new one has started, has read your data and has its page open with every part working. If that does not happen within a few minutes, the version before returns with your data as it was, says so, and waits for the next version.

Versions before 0.3.2 cannot update themselves: download the installer once and open it. Updating from a portable ZIP copy works the same way; afterwards, use the Start menu shortcut and delete the old ZIP folder. A copy run from source (`npm start`) shows a download link instead.

### Option B: from source

```powershell
git clone https://github.com/udityamerit/inboxpilot.git
cd inboxpilot
npm ci
npm start
```

From source, InboxPilot runs in your browser: open the address it prints, normally <http://127.0.0.1:3210>.

### First run

1. **Model & setup**: pick and test a model. InboxPilot detects Ollama and starts it if it is installed but stopped. Model downloads start only when you request them.
2. **Profile & resumes**: upload your resume. InboxPilot fills in your profile and suggests target roles. Check the details, correct what is wrong and choose **Everything is correct**; the same resume then goes with your applications, also those that wait already. For better matching, choose **Get better matching** under **What InboxPilot knows about your work** (about 270 MB).
3. **Accounts & schedules**: connect Gmail ([see below](#connect-gmail)), choose when scans run (Live by default), time zone, model, search scope and permissions, and save. Use **Scan now** for the first run.
4. Optional: choose **Start with Windows** to scan whenever you are signed in.

> [!TIP]
> Times use the 24-hour clock: `00:00` is midnight and `12:00` is noon. Leave the Gmail search scope empty to include mail outside the inbox (Spam and Trash stay excluded). The initial lookback can be set from 1 to 90 days.

## Connect Gmail

Open **Accounts & schedules** and choose **Continue with Google**. A window shows you three steps, with nothing to copy or type:

1. **Open Google's page** and sign in with the Gmail you want to connect. Everything is chosen there already: tick the box to agree, then choose **Continue**. The first time, Google also asks you to accept its terms.
2. Choose **Download JSON** at the end of Google's page. InboxPilot finds the file in your Downloads folder by itself, or you choose it. It looks there only while the window waits, and only for new files whose name begins with `client_secret`.
3. Google's sign-in opens. Choose the same account and allow what Google lists. Your account then appears in InboxPilot.

Tick **Allow creating Calendar events** or **Keep application drafts in this Gmail and send them** (personal Gmail only) first if you want them. Without them, InboxPilot only reads your mail.

Google makes a small app that belongs to your account, so your mail travels only between Google and your computer, with nobody in between. It is ready for Google's rules for AI tools from 1 February 2027, and accounts stay connected. Do this once for each account. You can delete the file from Downloads afterwards; keep it to yourself until then.

A school or work account can be blocked by its organization. If Google says your administrator blocked access, only that administrator can allow it. Outlook, Yahoo and other mail services cannot be connected yet.

### More ways to connect

**One Google app for several accounts**

You set it up once in Google Cloud, which takes about 10 minutes. After that, connecting an account takes one click. The same steps are in the app under **More ways to connect > Google app setup** and on the [website](https://udityamerit.github.io/inboxpilot/#connect).

1. [Create a Google Cloud project](https://console.cloud.google.com/projectcreate), for example "InboxPilot".
2. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and the [Gmail MCP API](https://console.cloud.google.com/apis/library/gmailmcp.googleapis.com). For calendar events, also enable the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com).
3. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and choose **Get started**. Enter an app name and your email, choose **External**, and finish.
4. Under [Branding](https://console.cloud.google.com/auth/branding), add the links Google needs before you can publish: **Application home page** `https://udityamerit.github.io/inboxpilot/`, **Application privacy policy link** `https://udityamerit.github.io/inboxpilot/#privacy`, and under **Authorized domains** `udityamerit.github.io`. Choose **Save**.
5. Under [Audience](https://console.cloud.google.com/auth/audience), choose **Publish app**, then **Confirm**. The status changes to **In production**: you need no test users, and accounts stay connected instead of signing out every 7 days.
6. Under [Clients](https://console.cloud.google.com/auth/clients), choose **Create client** with the application type **Desktop app**, and tick **Use this client for an AI-powered agent**. Copy the client ID and secret straight away: Google shows the secret only when you create the client.

Then, in InboxPilot:

1. Open **Accounts & schedules**, then **More ways to connect** and **Google app setup**. Paste the client ID and secret, or choose **Fill in from Google's file**, and choose **Save Google app settings**.
2. Tick **Allow creating Calendar events** or **Keep application drafts in this Gmail and send them** (personal Gmail only) if you want them. Without them, InboxPilot only reads your mail.
3. Choose **Continue with Google**. InboxPilot says what it does with your mail, and then Google's sign-in opens in your default browser.
4. Google says it **hasn't verified this app**. Choose **Advanced**, then **Go to InboxPilot (unsafe)** (Google shows the name you gave your app): it is your own Google app. Tick every permission Google lists and choose **Continue**.
5. Choose **Open InboxPilot** when the browser offers it. The new account appears in the app by itself.

Your Google app stays unverified, which is fine for your own use: Google shows its warning and allows up to 100 accounts in total. Keep the client ID and secret to yourself.

**Set up your Google app before version 0.10?** Google needs two more settings from 1 February 2027. Until then everything works as before. Do this once, with the Google account you made your Google app with: it counts for every account connected through it. (Or choose **Set it up in a few clicks** on each account, which makes a new app for that account as above.)

1. [Enable the Gmail MCP API](https://console.cloud.google.com/flows/enableapi?apiid=gmailmcp.googleapis.com) in the same project. It is only an addition: InboxPilot and your connected accounts keep working as before.
2. Under [Clients](https://console.cloud.google.com/auth/clients), open the client you use for InboxPilot. If you can tick **Use this client for an AI-powered agent**, tick it and save.
3. In InboxPilot, open **Accounts & schedules** and choose **Check again** on the account. Google can take a few minutes. You do not have to connect it again.

You cannot tick it? Google no longer changes clients that were not marked by [12 November 2026](https://developers.google.com/workspace/release-notes). [Create a new client](https://console.cloud.google.com/auth/clients/create) in the same project: choose **Desktop app** and tick **Use this client for an AI-powered agent**. In InboxPilot (0.10.2 or newer), paste its ID and secret under **Google app setup**, save, and choose **Connect again** on each account. Nothing InboxPilot made from your mail is removed. Do not choose **Disconnect account** for this.

Set up your Google app in **Testing** before? Do steps 4 and 5, then connect each account again once: Google can still end a sign-in made in Testing 7 days after it was made.

**One account with its own Personal-mode app, by hand**

**Continue with Google** does this for you. By hand:

1. Sign in to the Google Cloud console with the account you want to connect and open [Personal mode](https://console.cloud.google.com/auth/overview/personal).
2. Choose **Desktop app**, leave **Use this client for an AI-powered agent** ticked, tick the Terms of Service box and choose **Continue**. Copy the client ID and secret straight away: Google shows the secret only now.
3. With the project Google created selected (`personal-mode-app` unless you chose another), enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and the [Gmail MCP API](https://console.cloud.google.com/apis/library/gmailmcp.googleapis.com). For calendar events, also enable the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com).
4. In InboxPilot, open **Accounts & schedules** and, under **Connect Gmail**, open **More ways to connect** and **One account with its own Personal-mode app, by hand**. Paste both, choose **Connect with this app** and sign in with the same account. The **Allow creating Calendar events** and **Keep application drafts in this Gmail and send them** ticks apply.

The desktop flow uses a temporary loopback callback with state and PKCE ([Google's guide](https://developers.google.com/identity/protocols/oauth2/native-app)). Tokens are stored encrypted for your Windows account. A revoked or expired grant requires reconnecting.

> [!CAUTION]
> Never paste OAuth client secrets or API keys into a public issue or chat. Enter them only in the app.

## Choose a model

| | Local (Ollama) | Free cloud |
| --- | --- | --- |
| **Where your mail goes** | Stays on your computer | Sent to the provider you chose |
| **Models** | Any installed text model. Embedding-only models are excluded. | The ten strongest free models of each connected provider |
| **Limits** | Your hardware | Daily quotas set by the provider |
| **Fallback** | Choose another model | Next free model, then the next provider |

Free quotas are small. A free OpenRouter key allows about 50 requests a day, roughly 25 to 50 emails. When a quota runs out, the scan stops cleanly and resumes after the reset. For daily scanning, add a free Groq key as well (about 1,000 requests a day per model) or use a local model. Model quality varies, so run the readiness test in **Model & setup** before relying on a model.

## Application drafts and sending

- Drafts are prepared only when an email gives a recruiter's address to apply to, the job fits your profile and nothing shows you are not eligible. A list of openings, such as a placement office's, is split into one opening per recruiter address. Each opening shows its fit score and your eligibility. Openings that fit at least partly are drafted, and any other can be drafted with **Draft application**.
- Letters use the passages of your projects and experience closest to the job from your knowledge base, and never name a skill you marked **Never claim**.
- Every application is a draft in your personal Gmail, and only your personal Gmail sends. A university or work account is only read. An email that wants an answer from your university address becomes something for you to do.
- Edit a draft in Gmail or in InboxPilot. The version in Gmail is checked again and is the one that is sent.
- Job boards, alert services and no-reply addresses are never used as recipients.
- Letters exclude pay, duration, location and availability, and pass tone and link checks before sending.
- The **Applications** page lists what is being written, what waits for you, what is about to go out and what was sent.
- **Manual** (the default): nothing goes out until you approve it. InboxPilot shows the recipient, message and attachment first.
- **Automatic**: an application goes out by itself only when it passes all eleven checks. Otherwise it waits for you with the reason.
  1. The email asks for applications by email, not through a website, a form or a campus drive.
  2. The address is written in the email and belongs to a recruiter.
  3. Nothing looks like a scam, the email names the company, and the address is the company's own, not a copy of its name.
  4. You meet the stated criteria.
  5. The job's fit reaches your minimum (75 unless you change it).
  6. The letter passed every check, and the attached resume is approved.
  7. You have not applied to the same company and role in the last 90 days.
  8. You are within your daily limit (15 unless you change it), at least 3 minutes after the last one.
  9. It goes out from your personal Gmail.
  10. Your profile is confirmed, and your profile and rules have not changed since the letter was written.
  11. It is outside your quiet hours (23:00 to 07:00 unless you change them).
- An automatic application waits 10 minutes (0 to 60) before it goes out, with **Cancel** and **Review first** in the app, and **Cancel** in a Windows notification.
- **Google's own question.** Once your account uses Google's new way, Google can ask for your OK before an email goes out. InboxPilot shows Google's question and Google's answers as they are, and never answers for you. Until you answer, the application waits. If you choose one of the **Always allow** answers, Google does not ask again for 90 days, and Automatic then works without a click. InboxPilot still sends only what you approve or what your own rules allow.
- An uncertain Gmail send is held for Sent-mail reconciliation and never blindly retried.
- **Pause all sending** stops everything at once. If you approve an application while sending is paused, InboxPilot asks whether to resume sending and send that one. **Emergency stop**, under **Model & setup → Data protection**, also signs InboxPilot out of every Gmail account.
- Automatic sending pauses itself when Google ends the access, a send is not confirmed, the resume or draft no longer matches what was approved, more than 10 go out within an hour, or two automatic applications come back as undeliverable.

## Resumes and Overleaf

The library holds multiple PDF, DOCX, TXT or LaTeX files (8 MB per file, 100 MB in total). New files start unapproved. Suggestions highlight verified skills, put the skills a job asks for first and preserve your original content; they never invent credentials or promise a higher selection rate.

Approve a suggestion to export LaTeX, or choose **Keep existing resume**. Your approved resume stays in use until a new compiled PDF is uploaded, approved and selected. Direct Overleaf editing is not implemented: download the LaTeX, import it into [Overleaf](https://docs.overleaf.com/managing-projects-and-files/downloading-a-project), compile, review and upload the PDF. InboxPilot never reads your browser session or changes your Overleaf account.

## Privacy and security

- **Local by default.** The desktop window talks to a local service that binds only to `127.0.0.1`, with Host and origin checks, `no-store` responses and a content security policy. The window opens only InboxPilot's own pages; every other address goes to your default browser.
- **A private session.** The local service accepts requests only with a secret made fresh at each start. It is never served over the network: the desktop app receives it on a private pipe, and a browser tab gets it once through a one-time link. Other programs and other Windows users on the computer cannot use the service.
- **Encrypted at rest.** Settings, OAuth tokens, profiles, resumes, summaries, drafts and activity are kept in a database in `%LOCALAPPDATA%\InboxPilot Data`, each record encrypted with AES-256-GCM. Windows DPAPI protects the key, and **Model & setup → Data protection** can add a passphrase and lock InboxPilot after a set time. The folder is tied to your Windows account and is not a portable backup. Before a new version opens your data, it makes a checked copy in the `backup` folder; the last two are kept for 30 days.
- **Least privilege.** Gmail access is read-only (`gmail.readonly`). Keeping drafts in your personal Gmail and sending them (`gmail.compose`), and Calendar events (`calendar.events`), are requested only if you choose them. A university or work account is never asked for more than reading.
- **Visible data flow.** The sidebar always shows whether email text stays on this computer or goes to a cloud provider.
- **Only the services you use.** Every connection passes a built-in allow list. It holds Google (sign-in, Gmail, Calendar), GitHub for updates, OpenRouter, Groq and Google Gemini (contacted only with a key you added), Hugging Face for the voice model you choose to download, and Ollama and the voice engine on this computer. Recordings are never saved, and never leave your PC unless you choose Groq for voice. When you import them in Profile, it also allows GitHub for your public repositories and your portfolio page for one minute. Anything else is blocked. **Model & setup → Network activity** lists each connection, without its contents.
- **Kept for 30 days at most from 1 February 2027.** Google's rules then limit how long an AI tool keeps what it made from mail. InboxPilot removes its older summaries, applications, answers in Ask, your learned writing style and the activity about them, and tells you before the limit begins. Until that day nothing is removed because of its age, unless you choose fewer days yourself (7 to 30). Your mail stays in Gmail. Your profile, resumes, settings and keys stay until you delete them.
- **Disconnect means disconnect.** Removing an account asks Google to cancel InboxPilot's access, so its tokens stop working everywhere, and removes everything made from that account's mail from your PC.
- **Delete my data.** **Model & setup → Data protection → Delete my data** signs InboxPilot out of every Gmail account at Google, destroys the key that opens your data and deletes the data. Nobody can bring it back. Your mail, the app and your AI models stay.
- **Clean logs.** Tokens, keys and email addresses are masked in the service log (`%LOCALAPPDATA%\InboxPilot\logs`).
- **A health report without you in it.** **App health** keeps only codes, the parts of the app, places in its own source files, counts and times. An error's text is never kept, because it could name a person, a company or a folder. The report leaves your PC only when you send the file yourself.
- **Signed updates.** Each release file has a checksum and an Ed25519 signature. The app installs an update only when the signature matches the release key built into it. See [SECURITY.md](SECURITY.md) to report a vulnerability.
- **Untrusted input stays data.** Email content is never treated as instructions, and models never receive tools.
- **Bounded parsing.** Attachments run in a separate process with a timeout and a capped JavaScript heap: six files per message, 8 MB per file and 120,000 extracted characters.

These controls do not protect against malware running as your Windows user. Files you saved yourself, such as an exported resume or a health report, are not InboxPilot's to delete.

### Google's rules for AI tools

From 1 February 2027, Google lets AI tools reach Gmail only through its own service for them, the [Gmail MCP server](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server). InboxPilot changes each account over as soon as your Google app has the two settings above, and from that day it uses nothing else for Gmail.

What changes for you:

- **Attached files.** Google's new service does not hand over attached files. From 1 February 2027, InboxPilot names an attached file and asks you to open it in Gmail. It reads the text of the email as before.
- **Google may ask before an email goes out.** See [Application drafts and sending](#application-drafts-and-sending).
- **A daily allowance.** Google gives each Google app 5,000 requests a day at no cost. InboxPilot counts them, spreads its checks over the day and keeps some back for what you do yourself.
- **Drafts stay in Gmail.** InboxPilot cannot delete a draft you discard, because that would need permission to delete your mail. It says so, and you delete the draft in Gmail.

### How InboxPilot uses Google user data

InboxPilot reads your Gmail to sort and summarise it, to find dates and openings, and to prepare applications for you. It adds events to your calendar and sends email only as you allow it. The work happens on your PC. Email text leaves it only if you choose an online model, and then goes only to that provider. Nothing is sold, used for advertising, used to train or test a model, or shown to the developer.

The use of information received from Google Workspace scopes will adhere to the [Google User Data Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including the Limited Use requirements.

## Limits and known gaps

<details>
<summary><b>What InboxPilot does not do yet</b></summary>
<br>

- Scans run only while Windows is awake and the local service is running (the window or the tray). Missed same-day slots are combined into one catch-up scan on resume.
- **Ask** answers from what InboxPilot has read; it does not search the rest of your mailbox. Unlimited historical import is not supported.
- Voice in **Ask** understands English. It uses your graphics chip (Intel, AMD or NVIDIA) when there is one. Without one, the text takes several seconds and appears when you stop speaking. A noisy room lowers accuracy. Check the text before you ask. Before anything is sent, a list is shown and has to be confirmed clearly.
- A command works on job emails with an address to write to. Jobs that want a form or a website are listed with their link. One command sends at most 10 applications. A letter takes about half a minute on a graphics chip and longer without one, so a longer command runs in the background.
- **Model & setup** says whether your model runs on the graphics chip or the processor. If it says processor on a PC with built-in graphics, quit Ollama from its icon near the clock and choose **Start Ollama** in InboxPilot, which lets Ollama use that chip.
- Importance and OCR matches are estimates. Open the source email before acting on anything consequential. Name-only and OCR matches are marked as possible, not verified.
- Scanned-PDF OCR covers the first three pages. Password-protected or unsupported files need a text export.
- Dates are read from the email's own words and its sent date. Several possible times, recurring invitations and changes that could mean more than one event are shown for you to choose.
- Notifications depend on Focus Assist, Windows notification settings and the computer being awake.
- The installer has no Windows code-signing certificate, so SmartScreen may warn the first time you run it. Updates are checked against InboxPilot's own release signature before they install.
- From 1 February 2027, InboxPilot cannot open files attached to an email, because Google's service for AI tools does not hand them over. A selection list or an opening that is only in a file is shown with a note to open it in Gmail. Resumes you add yourself are read as before.
- A Google app for several accounts is unverified, so Google shows its "hasn't verified this app" screen when you connect, and the app can connect up to 100 accounts.
- Eligibility is read from criteria written in the email or post. Criteria only on a portal, or in an image, are not seen, and a fact missing from your profile shows as unknown.
- The ATS score is InboxPilot's own. There is no official one: every recruiting product reads and ranks in its own way. It follows what university career centres and makers of recruiting software recommend.
- The graphics numbers in **App health** come from Windows and are for the whole PC. They take a few seconds to appear.
- A portfolio page that loads its words from another service, or shows them only as pictures, has no text to import; your resume and GitHub can fill your profile instead.
- Direct Overleaf automation, other mail providers and Amazon Bedrock are not supported yet.

</details>

## Development

Requires Windows and Node.js 24 or later.

| Command | Purpose |
| --- | --- |
| `npm start` | Runs the server at <http://127.0.0.1:3210>, or at a free port when another program uses 3210, and prints a one-time link that opens it |
| `npm test` | Unit tests with the built-in `node:test` runner |
| `npm run check` | Syntax check of the entry points |
| `npm run test:automation` | End-to-end scan with synthetic mail, real local Ollama and a simulated Google adapter. Sends no email. |
| `npm run test:live` | Checks the manual workspace against a running app. Set `MODEL` to choose a model. |
| `node scripts/read-health-reports.mjs <folder>` | Merges the health reports people sent into one list: what fails for the most people comes first |
| `npm run eval -- --mock` | Scores the scan against 151 synthetic emails with a stand-in model. With `--model` and a separate Ollama server, scores a real model. `--set eval/sets/v3.json` tests automatic sending with 53 more. See [eval/README.md](eval/README.md). |

In VS Code, open this folder and use **Start InboxPilot** or **Run tests** from the Run and Debug panel.

Releases are built by the **Release build** workflow in GitHub Actions. It runs the tests, builds the setup and the ZIP, and records a build provenance attestation for each file. `.\scripts\release-from-ci.ps1 -RunId <run id>` then downloads the files, checks their attestations and checksums, and signs them with the release key, which never leaves the maintainer's computer.

To build the Windows ZIP and installer, run `scripts/package-windows.ps1 -NodeLicense <exact-runtime-license-file>`. It bundles Node.js, the code and parser dependencies, and excludes user data, test fixtures and model weights. Third-party licenses ship with the runtime and dependencies. The script downloads the Microsoft WebView2 SDK package at a pinned version and checks its SHA-256 hash and Microsoft signature (or pass `-WebView2Package <file.nupkg>`). The desktop app (`scripts/desktop/InboxPilot.cs`) and the installer (`scripts/installer/Setup.cs`) are compiled with the C# compiler included in Windows' .NET Framework 4, so no extra build tools are needed.

<details>
<summary><b>Project structure</b></summary>
<br>

The UI is buildless: the browser loads `public/` as-is, and the server is plain Node.js modules in `src/`. Every model, local or cloud, implements `generate({ model, messages, schema, signal })`.

| File | Responsibility |
| --- | --- |
| `src/server.mjs` | Entry point. Loopback HTTP server, API routes, security headers and static UI. |
| `src/automation-api.mjs` | API routes for accounts, schedules, drafts, rules and cloud API keys. |
| `src/automation.mjs` | Live sync and scheduled scans, classification, reminders, drafts and sending rules. |
| `src/pipeline/` | Reading emails in code: sender rules, dates, scams, copies, changes, delivery notices, priority groups and the lines a card shows. |
| `src/ask.mjs` | **Ask**: understands the question, looks up what InboxPilot has read and builds the answer. |
| `src/voice.mjs` | Speech to text on this PC with whisper.cpp, or with Groq if you choose it. |
| `src/profile/` | The profile hub: imports and their review, the knowledge base, target roles, eligibility and fit, and how a fit score is explained. |
| `src/ats.mjs` | The ATS score: reads a resume's text and layout and checks it against fixed rules and a job's keywords. |
| `src/health.mjs`, `src/metrics.mjs` | App health: the record of problems and times without personal data, the report, and the live numbers. |
| `src/profile-extract.mjs` | Extracts profile facts from an uploaded resume. |
| `src/application-writer.mjs` | Learns your writing style from sent applications and writes tailored letters. |
| `src/agent/` | Applications: which account sends, the eleven checks, the outbox and its drafts in Gmail, the queue, quiet hours, and the chosen account. Commands: the fixed list of actions, the settings that can be changed by chat, what your words mean, running the steps, and routines. |
| `src/workflows.mjs` | Workspace tasks (summarize, extract job details, draft a reply) with JSON schemas and result checks. |
| `src/ollama.mjs` | Local Ollama models: discovery, start-up, readiness test and generation. |
| `src/cloud.mjs` | Free cloud providers and fallback. `ModelRouter` sends `cloud:` models here and all others to Ollama. |
| `src/google.mjs`, `src/oauth-clients.mjs` | Google sign-in (OAuth with PKCE), which Google app each account uses, and Calendar. `src/google-app-file.mjs` finds the file from Google's page when you connect. `src/background.mjs` retries cancelling Google's access after you disconnect. |
| `src/mail/` | Every read of Gmail and every send, behind one gateway: Google's Gmail MCP server (`gmail-mcp.mjs`), the REST API used until 1 February 2027 (`gmail-rest.mjs`), the choice between them (`switch.mjs`) and the count of requests (`meter.mjs`). |
| `src/retention.mjs`, `src/security/erase.mjs` | The 30-day limit, what goes when an account is disconnected, and Delete my data. |
| `src/mail.mjs` | Email parsing, MIME building, calendar-event and link extraction. |
| `src/documents.mjs`, `src/document-worker.mjs` | Attachment and resume parsing in a bounded subprocess. |
| `src/db/`, `src/store.mjs` | The encrypted SQLite database, its key vault and the job queue; the starting settings and Windows' data protection. |
| `src/activity.mjs` | Writes the activity list. |
| `src/security/` | The session secret, the allow list for connections, the lock, the audit log, log masking and the check of release signatures. |
| `src/updates.mjs`, `src/download.mjs`, `src/start-check.mjs` | Finds, downloads, checks and installs updates, and tells setup whether the new version works. `scripts/installer/try-update.ps1` tries this on GitHub with updates that are broken on purpose, and `scripts/desktop/try-close.ps1` closes the app while an update is on its way. |
| `src/windows.mjs` | Windows notifications and the Start with Windows task. |
| `src/instance.mjs` | Finds the service already running for a data folder (`service.json`), so a second start reuses it. |
| `src/errors.mjs` | `AppError`, the error type returned to the UI. |
| `public/` | Page layout, styles and scripts: the workspace (`app.js`), accounts and applications (`automation-ui.js`), Ask (`ask-ui.js`), Google's rules and Delete my data (`google-ui.js`), commands and routines (`commands-ui.js`), voice (`voice-ui.js`), profile (`profile-ui.js`), ATS score (`ats-ui.js`), App health (`health-ui.js`) and the theme (`theme.js`). |
| `test/` | Unit tests, one file per module. |
| `eval/` | Synthetic emails and commands, and the programs that score InboxPilot against them. |
| `scripts/` | Smoke tests, the Windows packaging script, the desktop app (`desktop/`) and the installer (`installer/`). |
| `site/` | The download page, published to GitHub Pages by `.github/workflows/pages.yml`. It reads the latest release when it loads, so its version number needs no page update. |
| `docs/` | Brand guidelines, design notes, the roadmap and a report for each finished phase. |

</details>

## Roadmap

The architecture and milestone plan are in [`docs/roadmap`](docs/roadmap), and each finished phase has a report in [`docs/reports`](docs/reports) that explains how it works. Open work includes a code-signed installer, other mail providers and a verified public OAuth app. See the [changelog](CHANGELOG.md) for what has shipped.

## Brand

The InboxPilot logo, icon and colors are described in [`docs/brand.md`](docs/brand.md). Production assets live in [`public/`](public): `logo.svg` for light backgrounds, `logo-dark.svg` for dark backgrounds and `icon.svg` for favicons and app tiles.

> [!NOTE]
> InboxPilot was previously called Ollama Mail. From 0.4 your data is in `%LOCALAPPDATA%\InboxPilot Data`: the first start moves it from `%APPDATA%\OllamaMail` and keeps a backup of the old files in its `backup` folder. `OLLAMA_MAIL_DATA_DIR` still works alongside the preferred `INBOXPILOT_DATA_DIR`. If you enabled Windows startup in the old app, disable it there before switching folders, then enable it in InboxPilot.

## Author

InboxPilot is built by **Uditya Narayan Tiwari**, an AI/ML engineer (B.Tech CSE, AI & ML) who works on generative AI and retrieval-augmented generation (RAG) and co-authored [RAGWire](https://github.com/laxmimerit/RAGWire) and [SQL Notebook Studio](https://github.com/laxmimerit/sql-notebook-studio).

[Portfolio](https://udityanarayantiwari.netlify.app/) · [GitHub](https://github.com/udityamerit) · [LinkedIn](https://www.linkedin.com/in/uditya-narayan-tiwari-562332289/) · [Medium](https://udityanarayan.medium.com/)

Questions, ideas and bug reports are welcome in [Issues](https://github.com/udityamerit/inboxpilot/issues).

## License

InboxPilot is open source under the [Apache License 2.0](LICENSE). You may use, modify and distribute it, including commercially, provided you keep the copyright and license notices and mark files you change. The license includes an express patent grant. It does not grant rights to the InboxPilot name or logo.

Bundled third-party components, including the Node.js runtime and the document parsers, keep their own licenses. The Windows package lists them in `THIRD-PARTY-NOTICES.txt`.

<div align="center">
<br>
<img src="public/icon.svg" alt="" width="40">
<br>
<sub>InboxPilot · Your inbox. A clear next step.</sub>
</div>
