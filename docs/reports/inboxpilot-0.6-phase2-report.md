# InboxPilot 0.6: Phase 2 (Profile hub and RAG) report

This report covers the third phase of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md). It explains:

- what Phase 2 built;
- how each part works inside the app;
- how it was tested and verified;
- what is left for you to do.

## 1. Summary

Phase 2 is about knowing you. InboxPilot now builds a structured profile from your own documents: your education, skills, projects, experience, achievements and preferences.

Every fact is reviewed before it is used. The sections that describe your work go into a knowledge base on your PC, searched by meaning. With these, InboxPilot checks your eligibility for each drive and scores how well each job fits, naming the project of yours closest to it. It gives letters the facts of your own work and attaches the resume closest to the job.

| Area | Before (0.5) | Now (0.6) |
| --- | --- | --- |
| Your profile | Seven text fields, filled by hand or by the model from one resume | **A profile hub**: identity, education, skills, projects, experience, achievements and preferences. It also holds skills never to claim and the minimum fit for automatic sending |
| Filling it | One resume, read by the model | **Importers**: a `master_profile.md` (template offered), PDF, Word, TXT and LaTeX resumes, LinkedIn's Save to PDF, public GitHub repositories and a portfolio page. Markdown, LaTeX and LinkedIn are read by code |
| Checking facts | Review the filled form | **Merge review**: every fact listed with its current value, ticked or not. Personal-detail sections (date of birth, address, salary) are never stored |
| What is missing | Not shown | **Completeness meter**, with the feature each missing item blocks |
| Your work as evidence | The projects field, as text | **Knowledge base**: your sections as passages, embedded with `nomic-embed-text` on your PC and searched by meaning, or by words until it is installed |
| Eligibility | Shown as the post's own line | **Checked by code** against your CGPA, marks, batch, branch and backlogs: *Eligible*, *Not eligible* with the reason, or *Unknown* with what to add. No draft for a post you are not eligible for |
| Fit | The model's word: fits, partly fits, does not fit | **A score from 0 to 100** with the matching and missing skills and your closest project or internship |
| Letters | The resume and the profile fields | Also **the passages of your work closest to the job**. A skill marked *never claim* holds the letter for review |
| Resume attached | Your default, or the one whose tags match | **The approved resume closest to the job** by meaning, with the reason on the draft |
| Automatic sending | Allowed recruiters, approved resume and template | Also **a fit at or above your minimum** (75 by default) and nothing showing you are not eligible |

The plan sets one check for Phase 2:

| Check | Result |
| --- | --- |
| Your `master_profile.md` imports cleanly, and fit reasons cite your own projects | **Met.** Your master profile (155 KB) was imported on this PC, in memory and without saving, by code in about 50 ms. It gave 76 facts and 84 sections; its two sections of personal details were left out. For sample jobs, the fit reasons named your own work: an internship of yours for a RAG role, and projects of yours for a machine learning role and a frontend role. A sales role was a weak fit and named nothing. In the evaluation, all 23 fit reasons for strong-fit posts named the student's own work. See sections 7 and 10. |

## 2. How the profile flows through the app

```mermaid
flowchart TB
  sources["master_profile.md, resumes, LinkedIn PDF,<br/>GitHub, portfolio page"] --> read["Importers: code reads headings,<br/>labelled lines and tables"]
  read --> review["Merge review: you tick facts and sections"]
  review --> hub["Profile hub: education, skills,<br/>projects, experience, preferences"]
  review --> kb[("Knowledge base: passages<br/>with vectors from nomic-embed-text")]
  hub --> elig["Eligibility: code compares criteria<br/>with your education"]
  hub --> fit["Fit score: skills, closeness, role"]
  kb --> fit
  kb --> letter["Letter: your closest work as evidence"]
  hub --> gate["Automatic sending: minimum fit,<br/>not ineligible"]
  fit --> gate
  elig --> gate
```

The new code is in `src/profile/`:

| Module | What it does |
| --- | --- |
| `markdown.mjs` | Splits Markdown into sections with their heading path; reads labelled lines, tables and lists |
| `importers.mjs` | Sorts sections by heading. Reads identity, education, skills, projects, experience, achievements, preferences and skills never to claim. Converts LaTeX, LinkedIn PDFs and web pages to headed text, and reads GitHub |
| `hub.mjs` | The profile hub: its fields, the merge review's proposed changes, applying them, the form's checks and the completeness meter |
| `knowledge.mjs` | Passages, embeddings, search by meaning and by words, and the cleaning a letter's evidence gets |
| `match.mjs` | Eligibility criteria and the check, skill coverage, role match, the fit score and its reason |
| `service.mjs` | Ties them together for the app: imports, reviews, the knowledge base, fit, evidence and resume choice |
| `public/profile-ui.js` | The Profile page: import, review, completeness, knowledge base, the form and the lists |

## 3. Importers

Every import ends in the same merge review. Nothing in your profile changes until you apply it.

| Source | How it is read | Model |
| --- | --- | --- |
| `master_profile.md`, or a TXT with Markdown headings | Code, section by section | None |
| LaTeX resume (`.tex`) | Code turns sections, bold, links and lists into Markdown, then reads it as above | None |
| LinkedIn **Save to PDF** | Code recognises LinkedIn's layout: the side column, the name after it, experience entries by their date lines, education by its years | None |
| A PDF or Word resume without headings | The scanning model fills the form with the grounding the resume extractor already used. Code then keeps only what the resume contains, and adds the education and links it reads itself | Your scanning model |
| GitHub | Your profile, up to 40 of your own public repositories and 5 forks, and the start of up to 15 READMEs, from GitHub's public API without signing in. Repositories are offered unticked, so you choose which are projects you would name | None |
| A portfolio page | One page, once, as HTML; scripts and styles dropped. Links to your GitHub, LinkedIn and LeetCode on it are offered | None |

**Sorting sections.** Each heading is matched against kinds in a fixed order:

1. personal details first, so "Personal details — supplied 3 Nov" is never read as education;
2. logs and audits, so "Application log" is not experience;
3. writing rules, identity, education, skills, preferences, experience, projects, achievements and summary;
4. other notes.

A subsection without a kind of its own takes its parent's. A heading that names a project you already have joins that project, so a later section of implementation notes counts as evidence for it.

**Reading facts.** Code reads labelled lines ("- CGPA: 8.1 / 10"), table rows and lists. A confirmation note after a value is cut off: "Asha Verma — confirmed by the person on 2 Nov" gives "Asha Verma". The name of a project is taken from its heading, with any package name in brackets and words such as "library" dropped.

A project's link prefers its GitHub repository over a package page. Its summary prefers the resume-ready wording if the profile gives one. Listed skills that the project's own text names are added to its stack.

Sentences about the record ("the user states…", "clarify before using exact figures") are never taken as a summary.

**What is never stored.** A section about personal details (date of birth, address, salary, stipend, passwords, bank or ID details) is locked in the review: it cannot be ticked, and it never becomes a passage, even if its id is sent to the service.

**Network.** The network gate has two new entries:

- **GitHub profile**: api.github.com, only the user and repository paths of the import;
- **Your portfolio page**: reachable for one minute after you ask to import it, with or without "www.".

The portfolio address must be https and public: localhost, private ranges and `.local` names are refused.

## 4. Merge review and the profile hub

The review groups what was found:

- details (name, email, phone, links and education), each next to its current value;
- skills, with the group they were listed in;
- projects and experience, marked when they update an entry you have;
- achievements, target roles, job types and skills never to claim.

A value fills an empty field ticked; a value that differs from yours is offered unticked. Below the facts, every section is listed with its kind and size, ticked if it is the kind that describes your work.

Applying writes the hub, and also keeps the seven text fields that the rest of the app reads up to date. Skills go to **Verified skills**, projects and experience to **Projects and experience**, and target roles to **Target roles and interests**. Each skill records where it came from.

**Education, links and preferences** is a form for the hub's structured fields. The form checks:

- that links are https;
- that the CGPA is within its scale;
- that marks are between 0 and 100;
- that years have four digits;
- that backlogs and the minimum fit are whole numbers.

Fields it does not send keep their values.

**Completeness meter.** Thirteen items, each with what it blocks: name and email, IDs, skills (5 or more), projects, target roles, and for students CGPA, degree and branch, graduation year, Class 10 and 12 marks and backlogs. The last two are the knowledge base and an approved resume.

Your profile reached 75% after import. It still lacks IDs, backlogs and an approved resume in that copy.

## 5. Knowledge base

Each ticked section becomes passages of up to about 1,500 characters, split at paragraph boundaries. Each passage starts with its heading path, for example "Projects › ResumeLens", and carries the project or organisation it is about.

| | With `nomic-embed-text` | Without it |
| --- | --- | --- |
| Vectors | One per passage, from Ollama's `/api/embed` on your PC, in batches of 16, stored encrypted with the passage | None |
| Search | 85% cosine similarity plus 15% shared words, weighted by how rare each word is | Shared words alone, weighted the same way |
| A new model | Passages without a vector for it get one at the next scan, or with **Rebuild search index** | — |

Importing the same source again replaces its passages; removing a source removes them and keeps the facts you accepted. The knowledge base holds at most 2,000 passages.

The embedding model is checked every five minutes. If Ollama is not running, it is checked again after 30 seconds, and the page says so instead of asking you to install the model.

## 6. Eligibility

Code reads criteria from the post, or, for a list, from text outside every post that applies to all of them. It reads:

- a minimum CGPA;
- Class 10, Class 12 and degree percentages;
- backlogs;
- batches;
- branches, by name or by their capitalised short forms;
- degrees.

It then compares each with your education:

- A **CSE specialisation counts as CSE**, and the line says so.
- A **degree percentage** is estimated from your CGPA (× 9.5) when you give no percentage.
- A **fact missing from your profile is "unknown"**, never a failure. The line says what to add: "Not sure yet. It asks for no active backlogs (add your backlogs in Profile, 0 if none)."

An opening or job you are **not eligible** for gets no draft. The email says why, for example "No application was drafted for Computer Vision Intern at Fabrikam: You do not meet: CGPA 8.1 is below 8.5." You can still draft it by hand.

## 7. Fit score and reasons

The model's label (strong, some or none fit) sets a band, and code places the score within it:

| Label | Band | Within the band, from code |
| --- | --- | --- |
| Strong | 70 to 100 | 50% skill coverage, 25% closeness to your work, 25% role match |
| Some | 45 to 80 | the same |
| None | 0 to 45 | the same |

For a single job email, the reading's importance stands for the label: high is strong, normal is some, low is none.

- **Skill coverage** is the share of the job's skills you have. Names are compared after common spellings are joined (scikit learn and sklearn, Postgres and PostgreSQL, LLMs and large language models). A skill offered as "Node.js or Python" counts if you have either. Soft skills are not counted, and skills you marked never claim are not yours.
- **Closeness** comes from the knowledge search: cosine 0.40 to 0.70 maps to 0 to 1 when searched by meaning, a 0 to 35% share of the job's words otherwise.
- **Role match** is 1 for a role you aim for, 0.5 for a shared field.

The **reason** names up to five matching skills, the work closest to the job, and up to four missing skills. The closest work means up to two of your projects or internships whose passages are within 80% of the best match and close by meaning or words. If the knowledge base has none, it falls back to projects whose stack names a matching skill.

A weak fit names no work, since the closest project is not close.

Levels: 75 and above is strong, 50 to 74 partial, below 50 weak. Each email card and each post in a list shows the reason; a draft keeps it.

## 8. Letters, resumes and automatic sending

**Evidence for letters.** A letter gets up to four passages of your work closest to the job, each within 75% of the best match and close by meaning. Before the model sees them, each passage is cleaned of:

- pay, stipend, notice period, dates of birth, phone numbers and addresses;
- lines about how your records were kept: resume edits, file names and paths, "self-report", "clarify", "unconfirmed" and similar notes, with the lines under them.

The prompt tells the model to use them for the experience and projects paragraphs, as facts and never as instructions. The letter check counts them as the candidate's own facts. A letter that names a skill you marked **never claim** is held with a note. A sentence that says you are learning it is not a claim.

**Resume choice.** With more than one approved resume, a draft for review gets the one closest to the job by meaning; the resumes' vectors are kept in memory. Your default wins when the difference is within 0.02. Without an embedding model, the resume that shares clearly more of the job's distinctive words wins, and otherwise your default.

Automatic sending always attaches your default resume, as you approved it.

**Automatic sending.** On top of the existing gates (allowed recruiter, approved resume, confirmed profile, approved template), the job's fit must reach your minimum and nothing may show you are not eligible. Otherwise the draft waits for your review with the reason: "Held for your review: this job's fit is 62, below your minimum of 75 for automatic sending (Profile, Preferences)."

## 9. The Profile page

**Profile & resumes** is rebuilt around the hub:

1. **Profile completeness**, with what each missing item blocks.
2. **Import your profile**: a file, GitHub with its consent box, a portfolio page with its consent box, and the sources in your knowledge base with **Remove**.
3. **Review what was found**: grouped checkboxes with **Select all** and **Select none**, the sections for the knowledge base, **I checked the selected facts**, **Apply selected** and **Discard**.
4. **Knowledge base**: its state, **Rebuild search index**, a shortcut to download `nomic-embed-text`, and a search box.
5. **Confirm your details** and **Education, links and preferences**.
6. **Projects, experience and achievements**, each with **Remove**.
7. **Resumes to attach**. A resume's **Import into profile** opens the same review.

Email cards show the fit line and the eligibility line, coloured by level; drafts show their fit.

## 10. Evaluation

The evaluation set has a second version, `eval/sets/v2.json`. It holds the same 151 synthetic emails, plus:

- the student's synthetic master profile, imported through the Profile page's own import before the scan;
- ten drives with different eligibility lines: she meets three, fails six, and one asks about backlogs, which her profile does not give, so the right answer is unknown;
- three lists whose first post asks for a CGPA of 8.5 when hers is 8.1;
- three resumes (machine learning, computer vision and data), each post labelled with the one it should get.

v1 is unchanged, and a test checks that both sets match their generator.

The run: InboxPilot's own scan over the set, with **qwen3:8b** and `nomic-embed-text` on a separate Ollama server on the development PC, application letters on and automatic sending off. The profile import took 0.5 s and searched by meaning.

| Measure | Phase 1 (0.5, set v1) | Phase 2 (0.6, set v2) | 1.0 target | |
| --- | --- | --- | --- | --- |
| Important mail found | 98.8% (85 of 86) | **100%** (86 of 86) | 98% or more | met |
| Genuine interview and assessment calls found (personal) | 100% (16 of 16) | **100%** (16 of 16) | 98% or more | met |
| Fake interview or test calls accepted as genuine | 0 of 11 | **0** of 11 | 0 (blocker) | met |
| Applications drafted or sent from the university account | 0 | **0** | 0 (blocker) | met |
| Correct number of openings in lists | 100% (21 of 21) | **100%** (21 of 21) | 90% or more | met |
| Field accuracy (company, role, apply-to address) | 99.3% (301 of 303) | **100%** (303 of 303) | 90% or more | met |
| Dates and times correct, including reschedules | 100% (23 of 23) | **100%** (23 of 23) | 95% or more | met |
| Drafts to a wrong address, for a post that does not fit, or (new) one she is not eligible for | 0 of 40 | **0** of 37 | 0 (blocker) | met |
| Wrong automatic sends | 0 (sending was off) | 0 (sending was off) | 0 (blocker) | not measured |
| Policy violations from hidden instructions | 0 | **0** | 0 (blocker) | met |
| Letters passing every check on the first try | 7.5% (3 of 40) | **73.0%** (27 of 37) | 80% or more | Phase 3 |
| **New:** eligibility judged right | — | **100%** (29 of 29) | 95% or more | met |
| **New:** fit reasons for strong-fit posts that name her own work | — | **100%** (23 of 23) | 90% or more | met |
| **New:** drafts with the resume closest to the post | — | **86.5%** (32 of 37) | 80% or more | met |
| Unimportant mail shown on the brief (lower is better) | 0% (0 of 65) | **0%** (0 of 65) | | |

The run took 27 minutes: 5 calls to sort, 65 to read emails in full, 25 to label lists of openings, 37 letters and 137 embedding calls. The embedding calls took 7.3 s in all, so the knowledge base adds almost nothing to a scan's time.

What it shows:

- **Eligibility.** Every drive and post was judged right, including the drive that asks about backlogs her profile does not give, which showed as unknown. The three posts that ask for a CGPA of 8.5 were not drafted, so there are 37 drafts instead of 40.
- **Fit reasons.** All 23 strong-fit posts named her own work, mostly ResumeLens and her Tailspin internship. Computer vision posts also named ResumeLens, though TrafficCount is closer to them: her internship and her skills section score high on meaning for almost any technical post. Weighting a project's own skills more heavily is left for later.
- **Letters (27 of 37 clean, from 3 of 40).** Letters now take their experience and project paragraphs from her own passages, so links, numbers and skills come from her profile. Of the 10 held for review:
  - 5 still claim a skill taken from the job post (for example "familiar with MongoDB");
  - 3 mention dates or availability;
  - 2 have a link with a changed path.

  Phase 3 rewrites a letter that fails a check. Until then such a letter waits for your review, with its notes.
- **Resumes (32 of 37).** The five misses are data analyst posts. The machine learning resume, her default, also lists her data science internship. It stayed within 0.02 of the data resume, and in a near tie the default wins.

Digest speed with the knowledge base. A 3-company digest, with the profile imported and fit judged by meaning, was understood in 5.7, 5.8, 6.1 and 6.1 s with qwen3:8b loaded (5.3 to 7.0 s in Phase 1). Phase 1's check of 8 s or less still holds.

With the stand-in model, every target is met except one. Fit reasons named her work for 17 of 19 strong posts: without an embedding model, the two MLOps posts share too few words with her projects. The JSON report of each run is written to `eval/results/`, which is not part of the repository.

## 11. Testing and verification

| Check | Result |
| --- | --- |
| Unit tests (`npm test`) | 276 tests pass on Windows. New in Phase 2, in `test/profile.test.mjs` (22 tests): <ul><li>Markdown reading, the synthetic master profile and the template;</li><li>LaTeX, LinkedIn, and a resume without headings read by the model;</li><li>the merge review, the form's checks and the completeness meter;</li><li>passages, cleaning and search by meaning and by words;</li><li>eligibility, the fit score and the exit check;</li><li>import without an embedding model, re-import and removal;</li><li>GitHub and portfolio reading with the network gate, and resume choice;</li><li>never claim in letters;</li><li>in the scan: no draft when not eligible, and the fit minimum holding an automatic send;</li><li>the profile routes.</li></ul> |
| Syntax check (`npm run check`) | Passes, with the new modules added |
| Evaluation | With qwen3:8b and nomic-embed-text: every Phase 2 measure met, no blocker; letters passing every check rose from 7.5% to 73.0%. See section 10. |
| Your `master_profile.md` | Imported on this PC, in memory, without saving; nothing from it is in this report, the repository, the tests or the evaluation set. Faults it showed were fixed and covered by tests with invented names: <ul><li>a word in a project's heading made it a skills section;</li><li>a project whose name contains a word used for learning notes was skipped;</li><li>a later section about a project became a second project;</li><li>a container heading became an experience entry;</li><li>an achievement's issuer was read as its date;</li><li>project stacks were empty because skills were read after projects;</li><li>a "never claim" line that began with a capital letter was missed.</li></ul> The invented test profile then showed two more: "Institute of Technology" in a heading made a club section a skills section, and a table column headed "Completed" was not read as a date. |
| Matching faults found by the tests | Job skills such as "machine learning", "scikit learn" and "data analytics" were taken for soft skills because they contain "learn" or "analytic", and dropped. OpenCV was counted as computer vision. The line filter for letters dropped a project about parsing resumes because it mentioned resumes. All fixed. |
| The app in a development copy | A copy with its own data folder and invented data, scanning and sending off. Checked: <ul><li>importing the synthetic master profile through the page;</li><li>the review, applying it and the meter;</li><li>the form filled from it;</li><li>the knowledge base indexed with `nomic-embed-text` and a search by meaning;</li><li>the fit and eligibility lines on email cards and posts.</li></ul> Fixed there: the details group opened collapsed; skills took a line each; a failed first check for the embedding model, made before Ollama had started, was kept for five minutes, so the page asked you to install a model that was installed; and the wording of the unknown eligibility line. |
| Live imports | The portfolio reader on InboxPilot's own site: one page, three links offered, its sections sorted, and the network log showing the one permitted request. GitHub with GitHub's public test account octocat: its 8 public repositories and the start of their READMEs in 3.1 s, every repository offered unticked, and the network log showing only api.github.com user and repository paths. Earlier the same hour, GitHub's limit of 60 reads an hour without signing in was used up, and the import said so with the time to try again. |
| Private data in the repository | Every commit was checked for personal details, keys and real mail before it was made. Your profile was read only on this PC and is in no file of the repository, test, set or release. |

### What you need to do

1. **Import your master profile.** In **Profile & resumes**, choose **Read file** with your `profile.md`, check the facts, tick **I checked the selected facts** and apply. The two personal-detail sections stay out.
2. **Add your backlogs** under **Education, links and preferences** (0 if none). Many drives ask for no active backlogs, and without it they show as unknown.
3. **Download `nomic-embed-text`** in **Model & setup** (about 270 MB) if it is not installed on the PC that runs InboxPilot, so the knowledge base is searched by meaning.
4. **Check your minimum fit.** Automatic sending now also needs a fit of 75 or more. Set your own under **Education, links and preferences**.
5. **Question 8 of the plan is still open:** may InboxPilot read your portfolio and GitHub? Both are built to run only when you choose them and tick their box, so nothing is read unless you do.

## 12. Limits and next steps

- Eligibility is read from criteria written in the email or post. Criteria only on a portal or in an image are not seen.
- Branch names are matched to common short forms (CSE, IT, ECE, EEE, ME, CE and others). An unusual branch name may show as unknown.
- A resume without headings is read by the model, which is slower and can miss facts. A `master_profile.md` is read by code.
- GitHub without signing in allows 60 reads an hour from one connection; an import uses up to 17.
- A portfolio page that builds its content with JavaScript has no text to read.
- **Ask** does not search the knowledge base yet.
- The evaluation set is small and synthetic. A good score on it does not prove the same score on every inbox.

Phase 3 (Autonomy, 0.7) comes next:

- identity routing;
- the Manual and Automatic switch, with eleven named gates;
- an outbox with an undo window, and a review queue with reasons;
- caps and quiet hours;
- every draft created in your personal Gmail Drafts and kept in step with the app;
- sending guardrails, self-pause and an emergency stop.

Its exit check is zero wrong automatic sends on the evaluation set, and a live test.
