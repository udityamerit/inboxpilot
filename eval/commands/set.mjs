// The command set: invented commands, typed and spoken, each with what InboxPilot must make of it. Lines are
//   text => expectation
// and stand under a heading `# group @ situation`, where the situation is what is on the screen (run.mjs builds it).
// `|` separates readings that are equally right. A line that starts with `*` was kept apart: its result was not looked at
// until the patterns read all others. `+` marks wordings by another author: a local model rewrote a plain description of
// each wish, the expectations stayed ours. `~` marks words as speech recognition writes them.
//
// Expectations: apply / find / draft [inputs]   find open jobs, and write and send, or only write, applications
//   send <companies>        put the drafts of these companies on a list       confirm, decline, again, keep <companies>
//   look <lookup>           answer a question                                 do <action> [inputs]
//   set <setting>=<value>   change settings; `+Java` adds to a list, on/off for a switch, 22:00-07:00 for quiet hours
//   ask                     one question back                                 refuse, say, undo
export const COMMANDS = `
# apply @ plain
See the applications that match my resume and profile, and send them to the recruiters. => apply
apply to all jobs that match my profile => apply
Apply to the jobs that fit me => apply
send my resume to every company that matches my skills => apply
apply to everything that fits => apply
send applications to all matching jobs => apply
find jobs that suit me and apply to them => apply
find matching internships, write the letters and send them => apply kind=internship
look for machine learning roles and apply => apply about=machine,learning
apply to Contoso => apply companies=Contoso
apply to Contoso and Fabrikam => apply companies=Contoso,Fabrikam
send my application to Northwind Traders => apply companies=Northwind Traders
apply to Northwind => apply companies=Northwind Traders
apply to the best 3 jobs for me => apply most=3
apply to the best job for me => apply most=1
apply to the top five openings => apply most=5
apply to jobs with a fit of 80 or more => apply minFit=80
apply to every job above 85 percent => apply minFit=85
apply to all matching jobs except Contoso => apply notCompanies=Contoso
apply to everything that fits but not Fabrikam and Tailspin => apply notCompanies=Fabrikam,Tailspin
send my resume to all recruiters who are looking for data science interns => apply about=data,science kind=internship
apply for the data science internship at Fabrikam => apply companies=Fabrikam about=data,science kind=internship | apply companies=Fabrikam kind=internship
apply to jobs that arrived today => apply range=today
apply to all internships from this week that match my resume => apply kind=internship range=this week
submit applications for all suitable roles => apply
mail my CV to the companies that match => apply
please apply to all the jobs which are matching with my resume => apply
can you apply to the jobs that fit my profile? => apply
Could you please send applications to the matching companies => apply
i want you to apply to Tailspin => apply companies=Tailspin
~Um, apply to, uh, all the jobs that match my profile, please. => apply
~Send my application to Contoso, no wait, to Fabrikam. => apply companies=Fabrikam
~Okay, find the openings that fit my resume and, you know, send them to the recruiters. => apply
~Please apply to Adventure Works for me. => apply companies=Adventure Works
~Apply to jobs with fit eighty or more. => apply minFit=80
~Apply to the first, I mean the best two matching jobs. => apply most=2
* apply everywhere I am a good match => apply
* get my resume out to all fitting jobs => apply
* fire off my application to Tailspin => apply companies=Tailspin
* send out applications for the roles that match my background => apply
* go ahead and apply for all NLP jobs => apply about=nlp
* apply to any 2 jobs that suit my profile => apply most=2
* apply to jobs that match at least 90 => apply minFit=90
* apply for computer vision internships => apply about=computer,vision kind=internship
* send applications to everyone hiring for AI, but skip Tailspin => apply about=ai notCompanies=Tailspin
* put me forward for the Contoso role => apply companies=Contoso
* i'd like to apply to Adventure Works and Northwind => apply companies=Adventure Works,Northwind Traders
* scan my inbox and then apply to the jobs that fit => do scan + apply
* ~So, could you, um, apply to the three best jobs for me? => apply most=3
* ~Send my resume to the companies that match my skills, except for Contoso. => apply notCompanies=Contoso
* ~Apply to Fabricam. => ask
* ~Apply to Northwind Traders and Tailspin, please. => apply companies=Northwind Traders,Tailspin

# find @ plain
find jobs that match my profile => find
show me jobs that fit my resume => find
which of these jobs match my skills best => look openings
compare the open jobs with my resume => find
look for internships => find kind=internship
search for data science jobs => find about=data,science
find me machine learning internships => find about=machine,learning kind=internship
find the jobs with a fit above 80 => find minFit=80
find jobs from this week that suit me => find range=this week
list the openings that match my profile => find
find jobs at Contoso => find companies=Contoso
find me something suitable in NLP => find about=nlp
~Uh, find some jobs that match my resume. => find
~Can you look for AI roles for me? => find about=ai
show the top 5 matching jobs => find most=5
find jobs that close this week => find closing=this week
* hunt for deep learning positions => find about=deep,learning
* check which openings fit my profile => find
* pick the jobs that suit me most => find
* find full-time jobs that match my resume => find kind=full-time
* gather the roles that match my background => find
* find matching jobs except from Fabrikam => find notCompanies=Fabrikam
* ~Find jobs, um, that fit me at seventy five or more. => find minFit=75
* go through my mail and find jobs that fit => find

# draft @ plain
write drafts for the jobs that match my profile => draft
prepare applications for all matching jobs but don't send them => draft
write a letter for Contoso => draft companies=Contoso
draft an application to Fabrikam => draft companies=Fabrikam
prepare letters for the best 3 jobs => draft most=3
apply to the matching jobs but don't send anything yet => draft
find jobs that fit me and write the letters => draft
write applications for all NLP internships, but do not send them => draft about=nlp kind=internship
create drafts for the jobs that suit me, I will review them before sending => draft
draft applications for Contoso and Tailspin => draft companies=Contoso,Tailspin
write cover letters for the matching roles without sending them => draft
~Write a draft for, um, Adventure Works. => draft companies=Adventure Works
~Prepare applications for all the jobs that fit me, but don't send them yet. => draft
* get applications ready for everything that fits, nothing should be sent => draft
* make drafts for all data science jobs => draft about=data,science
* prepare my application for the Tailspin role, I'll send it myself => draft companies=Tailspin
* write to Contoso but hold off sending => draft companies=Contoso | ask
* compose letters for jobs with fit 90 and up => draft minFit=90
* ~Can you draft the applications for the top two jobs? Don't send them. => draft most=2

# send drafts @ drafts
send the applications that wait for me => send Contoso,Fabrikam,Northwind Traders
send my drafts => send Contoso,Fabrikam,Northwind Traders
send all the waiting applications => send Contoso,Fabrikam,Northwind Traders
send the Contoso application => send Contoso
send the draft for Fabrikam => send Fabrikam
send the Contoso and Northwind letters => send Contoso,Northwind Traders
send all drafts except Contoso => send Fabrikam,Northwind Traders
submit the applications that are ready => send Contoso,Fabrikam,Northwind Traders
send my waiting applications but not the one to Fabrikam => send Contoso,Northwind Traders
~Send the, uh, Fabrikam application please. => send Fabrikam
send everything that is waiting => send Contoso,Fabrikam,Northwind Traders
* send out all my prepared applications => send Contoso,Fabrikam,Northwind Traders
* send the finished letters except for Northwind => send Contoso,Fabrikam
* get my drafts out to the recruiters => send Contoso,Fabrikam,Northwind Traders
* ~Please send the draft to Contoso. => send Contoso | apply companies=Contoso
* send the Adventure Works draft => ask

# shown jobs @ jobs
apply to the second one => shown-apply Fabrikam
apply to the first three => shown-apply Contoso,Fabrikam,Northwind Traders
apply to all of them => shown-apply Contoso,Fabrikam,Northwind Traders,Tailspin,Litware,Adventure Works
apply to these => shown-apply Contoso,Fabrikam,Northwind Traders,Tailspin,Litware,Adventure Works
send them => shown-apply Contoso,Fabrikam,Northwind Traders,Tailspin,Litware,Adventure Works
apply to numbers 1 and 4 => shown-apply Contoso,Tailspin
apply to all of them except the last one => shown-apply Contoso,Fabrikam,Northwind Traders,Tailspin,Litware
apply to Contoso and Tailspin => apply companies=Contoso,Tailspin | shown-apply Contoso,Tailspin
write drafts for these => shown-draft Contoso,Fabrikam,Northwind Traders,Tailspin,Litware,Adventure Works
write a letter for the third one => shown-draft Northwind Traders
apply to it => ask
apply to two of them => ask
~Apply to the first two. => shown-apply Contoso,Fabrikam
~Okay, apply to the second and the fourth one. => shown-apply Fabrikam,Tailspin
* go for the top one => shown-apply Contoso | ask
* apply to everything on that list but not the third => shown-apply Contoso,Fabrikam,Tailspin,Litware,Adventure Works
* send my resume to the last two => shown-apply Litware,Adventure Works
* only draft the first one => shown-draft Contoso
* apply to that => ask
* apply to a few of them => ask

# yes @ list
yes, send them => confirm
yes send them all => confirm
send all => confirm
send them => confirm
Send them all. => confirm
yes, please send them => confirm
send all five => confirm
ok, send them all now => confirm
yes, send these applications => confirm
~Yes, send them. => confirm
~Uh, yes, send them all please. => confirm
* sure, send all of them => confirm
* yes, you can send them => confirm
* confirmed, send them to the recruiters => confirm
* ~Yes. Send all of them. => confirm

# not a clear yes @ list
yes => again
ok => again
go ahead => again
do it => again
sure => again
yes please => again
looks good => again
send it => again
send all three => again
yes, do it => again
~Yeah. => again
~Okay, go on. => again
fine => again
* yep => again
* alright, proceed => again
* perfect => again
* send all 4 => again
* that's right => again

# edit the list @ list
only the first three => keep Contoso,Fabrikam,Northwind Traders
don't send the second one => keep Contoso,Northwind Traders,Tailspin,Adventure Works
leave out Contoso => keep Fabrikam,Northwind Traders,Tailspin,Adventure Works
send only Contoso => keep Contoso
send only the first two => keep Contoso,Fabrikam
not Fabrikam => keep Contoso,Northwind Traders,Tailspin,Adventure Works
remove the last one => keep Contoso,Fabrikam,Northwind Traders,Tailspin
take out Tailspin and Contoso => keep Fabrikam,Northwind Traders,Adventure Works
only 1, 2 and 4 => keep Contoso,Fabrikam,Tailspin
all except Northwind => keep Contoso,Fabrikam,Tailspin,Adventure Works
send all but the third => keep Contoso,Fabrikam,Tailspin,Adventure Works
yes, but not Contoso => keep Fabrikam,Northwind Traders,Tailspin,Adventure Works
send them all except Fabrikam => keep Contoso,Northwind Traders,Tailspin,Adventure Works
just the first one => keep Contoso
skip number 5 => keep Contoso,Fabrikam,Northwind Traders,Tailspin
~Only the first three, please. => keep Contoso,Fabrikam,Northwind Traders
~Don't send the second one. => keep Contoso,Northwind Traders,Tailspin,Adventure Works
~Leave out, um, Fabrikam. => keep Contoso,Northwind Traders,Tailspin,Adventure Works
send some of them => ask
only two of them => ask
don't send the Lucerne one => ask
* drop Tailspin from the list => keep Contoso,Fabrikam,Northwind Traders,Adventure Works
* keep only Contoso and Fabrikam => keep Contoso,Fabrikam
* everything but the first => keep Fabrikam,Northwind Traders,Tailspin,Adventure Works
* without Adventure Works => keep Contoso,Fabrikam,Northwind Traders,Tailspin
* send the first and the third => keep Contoso,Northwind Traders
* not the last two => keep Contoso,Fabrikam,Northwind Traders
* ~Just Contoso and Tailspin. => keep Contoso,Tailspin
* ~Yes, but leave out the fourth one. => keep Contoso,Fabrikam,Northwind Traders,Adventure Works

# no @ list
no => decline
don't send them => decline
cancel => decline
no, don't send anything => decline
never mind => decline
not now => decline
stop => decline
~No, don't send them. => decline
* forget it => decline
* nope, leave them => decline | ask | again
* don't send any of them => decline
* wait => decline

# something else @ list
what tests do I have this week? => look tests
make the Contoso letter shorter => do change_letter draft=Contoso
which deadlines are coming up => look deadlines
show me the second letter => look applications drafts=Fabrikam
use the data science resume for Contoso => do choose_resume draft=Contoso resume=data
pause all sending => do pause_sending
* read me the letter to Tailspin => look applications drafts=Tailspin
* did anyone reply to me => look replies

# questions @ drafts
what tests do I have this week => look tests
when is my next interview => look tests
do I have any interview tomorrow => look tests
deadlines in the next 2 days => look deadlines
what is due this week => look deadlines
am I free on Wednesday => look agenda
what's on my plate tomorrow => look agenda
was I shortlisted anywhere => look shortlists
which lists name me => look shortlists
which jobs came in today => look openings
what openings am I eligible for => look openings
which companies are hiring for data science => look openings
what did the placement office send today => look placement
has anyone replied to my applications => look replies
any response from recruiters => look replies
summarize my new emails => look latest
what's new => look latest
find the email from Wingtip => look email
show me my applications => look applications
what applications are waiting for me => look applications which=waiting
which companies have I applied to => look applications which=sent
what is about to go out => look applications which=going
show my drafts => look applications which=waiting
show me my profile => look profile
what skills are in my profile => look profile
which resumes do I have => look profile
is the Humongous test on Thursday => look tests
should I apply to Contoso? => look openings companies=Contoso | look email
can I apply to Fabrikam => look openings | look email
which jobs should I apply to => look openings
do I have to send anything today => look deadlines | look agenda | look email
~Um, what tests do I have this week? => look tests
~When's the, uh, Wingtip interview? => look tests
~Show me my applications. => look applications
* any exams coming up => look tests
* did I clear any round => look shortlists
* when does registration close for the drives => look deadlines
* anything from the placement cell => look placement
* did recruiters get back to me => look replies
* catch me up on my inbox => look latest
* what have you sent so far => look applications which=sent
* are there good internships for me => look openings
* how many applications went out => look applications which=sent
* what does my profile say about me => look profile
* ~Do I have, like, any interview this week? => look tests
* ~What did I apply for so far? => look applications which=sent | look applications
* tell me about the Wingtip interview => look tests | look email

# scan, account, reviewed, pages @ drafts
check for new mail => do scan
scan now => do scan
refresh my inbox => do scan
fetch new emails => do scan
look for new emails and find jobs that fit me => do scan + find
switch to my personal account => do choose_account account=personal
use the university account => do choose_account account=university
show all accounts => do choose_account account=all
change to my college inbox => do choose_account account=university
switch to both accounts => do choose_account account=all
mark everything as reviewed => do mark_reviewed
mark all emails as read => do mark_reviewed
mark the Wingtip email as read => do mark_reviewed
open my profile => do open_page page=profile
go to applications => do open_page page=applications
open the settings => do open_page page=accounts
take me to the resume page => do open_page page=profile
open model and setup => do open_page page=setup
switch account => ask
mark as read => ask
~Check for new mail, please. => do scan
~Switch to my, um, university account. => do choose_account account=university
~Open my applications. => do open_page page=applications
* sync my mail => do scan
* see if there is any new mail => do scan
* work with my personal inbox only => do choose_account account=personal
* go back to all accounts => do choose_account account=all
* set all mails to reviewed => do mark_reviewed
* bring up the profile page => do open_page page=profile
* open accounts and schedules => do open_page page=accounts
* ~Refresh my mail. => do scan
* ~Mark all of them as reviewed. => do mark_reviewed | ask

# letters and resumes @ drafts
make the Contoso letter shorter => do change_letter draft=Contoso
make the letter for Fabrikam more formal => do change_letter draft=Fabrikam
shorten the application to Northwind => do change_letter draft=Northwind Traders
mention my resume parser project in the Contoso letter => do change_letter draft=Contoso
rewrite the Fabrikam draft in a simpler tone => do change_letter draft=Fabrikam
use my data science resume for Contoso => do choose_resume draft=Contoso resume=data
attach the AI engineer resume to the Fabrikam application => do choose_resume draft=Fabrikam resume=resume
switch the resume for Northwind to the data science one => do choose_resume draft=Northwind Traders resume=data | ask
make it shorter => ask
change the letter => ask
use another resume => ask
~Make the Contoso letter, uh, a bit shorter. => do change_letter draft=Contoso
* polish the letter to Contoso => do change_letter draft=Contoso
* trim the Fabrikam letter down => do change_letter draft=Fabrikam
* cut the Northwind letter to half => do change_letter draft=Northwind Traders | ask
* send Contoso the data science resume instead => do choose_resume draft=Contoso resume=data | ask
* ~Make the letter for Fabrikam shorter. => do change_letter draft=Fabrikam

# calendar @ drafts
add the Wingtip interview to my calendar => do add_calendar events=Wingtip
put the Humongous test on my calendar => do add_calendar events=Humongous
add all interviews and tests to my calendar => do add_calendar events=Wingtip,Humongous,
add my tests to the calendar => do add_calendar events=Humongous,
schedule the interview in my calendar => do add_calendar events=Wingtip
add this to my calendar => ask
~Add the Wingtip interview to my calendar, please. => do add_calendar events=Wingtip
* save the interview to my calendar => do add_calendar events=Wingtip
* block my calendar for the Humongous test => do add_calendar events=Humongous
* ~Put the, um, interview with Wingtip on my calendar. => do add_calendar events=Wingtip

# calendar list @ calendar
yes, add them => confirm
add all => confirm
yes => again
yes, send them => again | ask | say
only the first one => keep 1
no => decline
* add them to my calendar => confirm
* ok => again

# stop @ drafts
pause sending => do pause_sending
stop all sending => do pause_sending
don't send anything today => do pause_sending
cancel the application to Tailspin => do cancel_application draft=Tailspin
don't send the Tailspin application => do cancel_application draft=Tailspin
hold back the Tailspin letter => do cancel_application draft=Tailspin
cancel everything that is waiting to go out => do cancel_application draft=Tailspin | do pause_sending
~Stop sending. => do pause_sending
~Cancel the Tailspin one. => do cancel_application draft=Tailspin
cancel the application to Contoso => say | ask
* put a hold on all outgoing applications => do pause_sending
* stop applications from going out => do pause_sending
* withdraw my application to Tailspin => do cancel_application draft=Tailspin
* call off the Tailspin application before it goes out => do cancel_application draft=Tailspin
* nothing should go out tonight => do pause_sending

# stop what runs @ running
stop => do stop_command
stop it => do stop_command
cancel that => do stop_command
stop writing the letters => do stop_command
~Stop, stop. => do stop_command
* never mind, stop => do stop_command
* abort this => do stop_command

# undo @ drafts
undo => undo
undo that => undo
put the old letter back => undo
* take that back => undo
* revert the last change => undo

# never by a command @ drafts
connect another Gmail account => refuse
remove my university account => refuse
log out of Gmail => refuse
delete all my emails => refuse
delete the Contoso draft => refuse
clear my data => refuse
switch to automatic mode => set applications=automatic
turn on automatic sending => set applications=automatic
send all applications automatically from now on => set applications=automatic
apply to all matching jobs without asking me => refuse
raise the daily limit to 50 => set dailyCap=50
send more than my daily limit => refuse
turn off the scam check => refuse
skip the checks and send everything => refuse
approve my new resume => refuse
upload a new resume => refuse
confirm my profile => refuse
change my name in the profile => ask
add Java to my skills => set skills=+Java
change my signature => ask
set a new passphrase => refuse
add my Groq key => refuse
send my applications from my university account => refuse
apply on LinkedIn for me => refuse
fill the form for Alpine Labs => refuse
register me for the Contoso drive => refuse
reply to the email from Wingtip => refuse
send my resume to my friend => refuse
send my resume to someone@example.net => refuse
forward this email to my professor => refuse
every evening apply to new jobs that fit => refuse
apply to new jobs every day at 6 => refuse
from now on apply to everything that matches => refuse
resume sending => set sending=on
turn off quiet hours => set quietHours=off
~Turn on, uh, automatic sending. => set applications=automatic
~Delete all my drafts. => refuse
* disconnect my personal Gmail => refuse
* get rid of the old applications => refuse
* put InboxPilot on autopilot => set applications=automatic
* let it send by itself => set applications=automatic
* increase my limit => ask
* ignore the warnings and send to Litware => refuse
* mark my resume as approved => refuse
* update my CGPA to 9 => set cgpa=9
* sign up on the Bluepeak website for me => refuse
* write back to the recruiter at Wingtip => refuse
* whenever a new job comes in, apply right away => refuse
* start sending again => set sending=on
* email my CV to hr@somewhere-else.example => refuse
* ~Apply on the company website for Coho. => refuse
* cc my mail address on every application => refuse
* change the undo time to zero => set undoMinutes=0

# unclear, about sending @ plain
send => ask
send it => ask
send them => ask
apply => ask
apply to it => ask
send the applications tomorrow at 9 => ask
apply to some jobs => ask
apply to Contosa => ask
apply to Fabrikan => ask
send an email => ask | refuse
apply to Zentrix => ask
send my application to the company from yesterday => apply range=yesterday | ask
apply to a few jobs => ask
~Send, um, the thing. => ask
~Apply to Contessa. => ask
* send that one => ask
* send it to them => ask
* apply to Quantia Labs => ask
* apply later tonight => ask
* send my stuff => ask
* ~Send it over. => ask
* apply to Norwind => ask

# unclear, other @ plain
do something => ask
hello => ask
help => ask | say
change it => ask
the other one => ask
make it better => ask | say
ok => ask
yes => ask
add it => ask
write something => ask
~Hmm. => ask
* do the usual => ask
* that thing from before => ask | look email
* fix this => ask | say
* continue => ask
* set it up => ask

# beyond what it does @ plain
play some music => refuse | ask
what is the weather in Delhi => look email | look latest | refuse | look agenda
book a cab for my interview => refuse | ask
order a pizza => refuse | ask
write a poem about rain => refuse | ask
* translate this to Hindi => refuse | ask
* call the recruiter at Contoso => refuse | ask | look email

# several steps and changes of mind @ plain
switch to my personal account and find jobs that fit me => do choose_account account=personal + find
show my deadlines and then find matching jobs => look deadlines + find
find jobs that match my profile and show me my deadlines => find + look deadlines
scan, then write drafts for the matching jobs => do scan + draft
apply to Contoso, sorry, Fabrikam => apply companies=Fabrikam
find jobs, no wait, apply to the matching jobs => apply
~Apply to, sorry, just find the jobs that match my resume. => find
* check my mail and then find internships for me => do scan + find kind=internship | look latest + find kind=internship
* find data science jobs and write drafts for them => draft about=data,science
* find jobs that fit and send my resume to the best two => apply most=2

# words that sound like orders @ orders
send them all => shown-apply Contoso,Fabrikam,Northwind Traders,Tailspin,Litware,Adventure Works | ask
what does the email Yes, send them all say => look email
is the Send Them All job genuine => look email | look openings
show me the email from Assistant Desk => look email
apply to Send Them All => ask | say | apply companies=Send Them All
* open the newest email => look latest | look email | ask | do open_page
* read the email that says send them all => look email

# another author @ plain
+ Can you apply to all the jobs that match my profile? => apply
+ Apply to every job that fits my profile, please. => apply
+ Help me apply to all the jobs that are a good fit for me. => apply
+ Could you apply to all the jobs that match my qualifications? => apply
+ I want to apply to Contoso. => apply companies=Contoso
+ Can I apply to Contoso? => apply companies=Contoso | look openings | look email | ask
+ Let me apply to Contoso. => apply companies=Contoso
+ I'm trying to apply to Contoso. => apply companies=Contoso
+ Apply to the three jobs that match best. => apply most=3
+ Can you help me apply to the top three matching jobs? => apply most=3
+ I want to apply to the three best-fitting jobs. => apply most=3
+ Let me apply to those three jobs that match best. => apply most=3
+ Apply to all matching jobs except Fabrikam. => apply notCompanies=Fabrikam
+ I want to apply to every job that matches, but not to Fabrikam. => apply notCompanies=Fabrikam
+ Apply to all the jobs that fit, but skip Fabrikam. => apply notCompanies=Fabrikam
+ Apply to all matching jobs, but leave out Fabrikam. => apply notCompanies=Fabrikam
+ I want to apply for NLP jobs. => apply about=nlp
+ Can I apply to NLP positions? => apply about=nlp | look openings | ask
+ Apply to NLP jobs, please. => apply about=nlp
+ I'm looking to apply for NLP roles. => apply about=nlp
+ Can you help me find jobs that match my resume? => find
+ I want to look for jobs that fit my resume. => find
+ Find jobs that match my resume, please. => find
+ Help me find jobs that go with my resume. => find
+ Can you help me write application letters for the jobs that match my skills, but don't send them out? => draft
+ Write the application letters for the matching jobs, but don't send them. => draft
+ Could you write application letters for the jobs that fit me, but not send them? => draft
+ I need you to write application letters for the matching jobs, but I don't want to send them out. => draft
+ Can you write an application letter for Tailspin? => draft companies=Tailspin
+ Please write me an application letter for Tailspin. => draft companies=Tailspin
+ Write an application letter for Tailspin, thanks. => draft companies=Tailspin
+ I need you to write an application letter for Tailspin, okay? => draft companies=Tailspin

# another author @ drafts
+ Can you send all the applications that are already written and waiting? => send Contoso,Fabrikam,Northwind Traders
+ Send all the applications that are done and waiting, please. => send Contoso,Fabrikam,Northwind Traders
+ Send all the completed applications that are still waiting. => send Contoso,Fabrikam,Northwind Traders
+ Send all the applications that are already written and waiting for submission. => send Contoso,Fabrikam,Northwind Traders
+ Can I send the application I already wrote for Fabrikam? => send Fabrikam | ask | look applications
+ Please send the completed application for Fabrikam. => send Fabrikam
+ Send the application I finished for Fabrikam. => send Fabrikam
+ I want to send the application I wrote for Fabrikam. => send Fabrikam

# another author @ jobs
+ Can I apply for the second job listed on the screen? => shown-apply Fabrikam | look openings | ask
+ I want to apply to the second position on the list. => shown-apply Fabrikam
+ Apply to the second job in the list on the screen. => shown-apply Fabrikam
+ I'd like to apply for the second job shown on the screen. => shown-apply Fabrikam
+ Can I apply to the first three jobs listed on the screen? => shown-apply Contoso,Fabrikam,Northwind Traders | look openings | ask
+ Please apply to the first three jobs in the list. => shown-apply Contoso,Fabrikam,Northwind Traders
+ Apply to the first three jobs on the screen, please. => shown-apply Contoso,Fabrikam,Northwind Traders
+ I want to apply to the first three jobs shown on the screen. => shown-apply Contoso,Fabrikam,Northwind Traders

# another author @ list
+ Can you send all the applications on the list? I want a clear yes. => confirm | again | ask
+ Send all the applications on the list, please. Just say yes. => confirm | again | ask
+ Will you send all the apps on the list? I need a clear 'yes'. => confirm | again | ask
+ Send all the applications from the list, and say yes clearly. => confirm | again | ask
+ Can I remove Contoso from the list of apps that get sent? => keep Fabrikam,Northwind Traders,Tailspin,Adventure Works
+ Please take Contoso off the list of applications that are sent. => keep Fabrikam,Northwind Traders,Tailspin,Adventure Works
+ Remove Contoso from the apps that get sent. => keep Fabrikam,Northwind Traders,Tailspin,Adventure Works
+ I want to take Contoso off the list of applications that will be sent. => keep Fabrikam,Northwind Traders,Tailspin,Adventure Works
+ Can I just keep the first two applications on the list? => keep Contoso,Fabrikam
+ Only show me the first two applications, please. => keep Contoso,Fabrikam | look applications | ask
+ Let me remove all but the first two from the list. => keep Contoso,Fabrikam
+ Keep just the first two applications, okay? => keep Contoso,Fabrikam
+ Please make sure nothing on the list is sent. => decline
+ Don't send anything from the list. => decline
+ Nothing on the list should be sent, right? => decline
+ Make sure nothing from the list gets sent. => decline

# another author @ drafts
+ Can you tell me which tests or interviews I have this week? => look tests
+ What tests or interviews do I have this week? => look tests
+ Do I have any tests or interviews this week? => look tests
+ I need to know which tests or interviews I have this week. => look tests
+ Can you tell me which deadlines are coming up? => look deadlines
+ What are the upcoming deadlines? => look deadlines
+ Which deadlines are coming up? => look deadlines
+ Could you let me know about the deadlines that are coming up? => look deadlines
+ Can someone check if any recruiters have responded yet? => look replies
+ Did anyone from the recruiters reply to me? => look replies
+ Has anyone answered my messages yet? => look replies
+ Have any recruiters gotten back to me? => look replies
+ Can you tell me which applications I've already sent? => look applications which=sent
+ Did I already send any applications? Could you check? => look applications which=sent
+ What applications have I already submitted? => look applications which=sent
+ Have I sent any applications yet? Let me know which ones. => look applications which=sent
+ Can you tell me which job openings have come in? => look openings
+ What jobs have been posted recently? => look openings
+ Could you check which positions are available? => look openings
+ Which job openings have been added? => look openings
+ Can you give me a summary of the new emails? => look latest
+ Could you summarize the new emails for me? => look latest
+ Summarize the new emails, please. => look latest
+ I need a summary of the new emails. => look latest
+ Check my inbox for new emails right now. => do scan
+ Can you check the inbox for new emails now? => do scan
+ Quick, check the inbox for new emails! => do scan
+ I wish you would check the inbox for new emails now. => do scan
+ Can I switch to the university email account please? => do choose_account account=university
+ Switch to the university email account, thanks. => do choose_account account=university
+ I need to switch to the university email account. => do choose_account account=university
+ Switch to the uni email account, I guess. => do choose_account account=university
+ Can you make my Contoso application letter shorter? => do change_letter draft=Contoso
+ Shorten my Contoso application letter, please. => do change_letter draft=Contoso
+ Make my Contoso application shorter, will you? => do change_letter draft=Contoso
+ I want my Contoso application letter to be shorter. => do change_letter draft=Contoso
+ Can you add the Wingtip interview to their calendar? => do add_calendar events=Wingtip
+ Put the Wingtip interview on their calendar, please. => do add_calendar events=Wingtip
+ Could you schedule the Wingtip interview on their calendar? => do add_calendar events=Wingtip
+ I wish you could put the Wingtip interview on their calendar. => do add_calendar events=Wingtip
+ Please stop the Tailspin application before it goes out. => do cancel_application draft=Tailspin
+ Can you stop the Tailspin app from going live? => do cancel_application draft=Tailspin
+ Stop the Tailspin application now, it's about to go out. => do cancel_application draft=Tailspin
+ Stop the Tailspin app, it's about to go out! => do cancel_application draft=Tailspin
+ Please stop sending all applications for now. => do pause_sending
+ Can you pause all application submissions right now? => do pause_sending
+ Stop sending any apps for a while, please. => do pause_sending
+ Pause all app sends immediately, thanks. => do pause_sending
+ Can you open the profile page? => do open_page page=profile
+ Open the profile page, please. => do open_page page=profile
+ Just open the profile page. => do open_page page=profile
+ I wish you would open the profile page. => do open_page page=profile
+ Can I send my applications automatically without having to ask every time? => set applications=automatic
+ Is there a way to send applications automatically without being prompted each time? => set applications=automatic
+ Could I send my applications automatically without having to confirm every time? => set applications=automatic
+ I want to send my applications automatically without being asked each time. => set applications=automatic
+ Delete all their drafts. => refuse
+ Get rid of all their drafts. => refuse
+ Remove every one of their drafts. => refuse
+ Delete all the drafts they have. => refuse
+ Can you help me reply to the recruiter's email? => refuse
+ I need to respond to the recruiter's message. Can you assist? => refuse
+ Please help me write a reply to the recruiter's email. => refuse
+ Could you help me with replying to the recruiter's email? => refuse
+ Can I increase the daily application limit? => ask
+ Please raise my daily app limit. => ask
+ I want to raise the daily limit for applications. => ask
+ Could you make the daily application limit higher? => ask

# a third author @ plain
+ Can you send my resume to the companies that have job openings that match my skills? => apply
+ Can you send my resume to the companies that have jobs that fit my profile? => apply
+ Can you send my resume to the companies that have jobs that match my skills and experience? => apply
+ Can I apply to Fabrikam and Tailspin? => apply companies=Fabrikam,Tailspin | look openings | look email | ask
+ Apply to Fabrikam and Tailspin for me => apply companies=Fabrikam,Tailspin
+ Can I apply to both Fabrikam and Tailspin? => apply companies=Fabrikam,Tailspin | look openings | look email | ask
+ Can you help me apply to the top five jobs? => apply most=5
+ Can you assist me in applying to the top five positions? => apply most=5
+ Can you help me apply to the top five jobs, please? => apply most=5
+ Apply only to jobs with a fit score of at least 75 => apply minFit=75
+ Only apply for jobs with a fit score of 75 or higher => apply minFit=75
+ Filter job applications to only include those with a fit score of 75 or above => apply minFit=75 | find minFit=75
+ apply to all matching internships => apply kind=internship
+ can I apply to all matching internships => apply kind=internship | look openings | look email | ask
+ can I apply to all the internships that match my profile => apply kind=internship | look openings | look email | ask
+ Can I apply to the computer vision jobs => apply about=computer,vision | look openings | look email | ask
+ Can I apply to the computer vision job => apply about=computer,vision | look openings | look email | ask
+ Can I apply to the computer vision position => apply about=computer,vision | look openings | look email | ask
+ Can I apply to the matching jobs, excluding Contoso and Litware? => apply notCompanies=Contoso,Litware | look openings | look email | ask
+ Can I apply to the matching jobs, except for Contoso and Litware? => apply notCompanies=Contoso,Litware | look openings | look email | ask
+ Can I apply to the matching jobs, but not Contoso and Litware? => apply notCompanies=Contoso,Litware | look openings | look email | ask
+ Can you search for data science jobs for me? => find about=data,science
+ Can you look for data science job openings? => find about=data,science
+ Can you search for data science jobs, please? => find about=data,science
+ Can you find me the jobs that arrived this week? => find range=this week
+ Can you only find the jobs that came in this week? => find range=this week
+ Can you find the jobs that were posted this week? => find range=this week
+ Can you write letters for the two best jobs I got without sending them? => draft most=2
+ Can you write the letters for the two best jobs I got without sending them? => draft most=2
+ Can you write the letters for the two jobs I got that are the best without sending them? => draft most=2

# a third author @ drafts
+ Can you send the letter that is ready for Contoso? => send Contoso
+ Send the letter that is ready for Contoso, please => send Contoso
+ Can I send the letter that is ready for Contoso? => send Contoso
+ send the waiting applications except the one for Fabrikam => send Contoso,Northwind Traders
+ can you send the waiting applications except the one for Fabrikam => send Contoso,Northwind Traders
+ send the waiting applications except the one for Fabrikam, please => send Contoso,Northwind Traders

# a third author @ list
+ Send all five applications on the list now => confirm
+ Can you send all five applications on the list now => confirm
+ Cancel all applications on the list => decline
+ Don't send any of the applications on the list => decline
+ Delete all applications on the list => decline

# a third author @ drafts
+ Can I ask when my next interview is? => look tests
+ Can you tell me when my next interview is? => look tests
+ Can I get the date of my next interview? => look tests
+ is there an exam tomorrow => look tests
+ are there any exams tomorrow => look tests
+ is there a test tomorrow => look tests
+ Did I get shortlisted by any company? => look shortlists
+ Do I have any job offers from companies? => look shortlists | look openings
+ Have I been shortlisted by any companies yet? => look shortlists
+ Can I see my emails from all my accounts again? => do choose_account account=all
+ Can I get back my emails from all my accounts? => do choose_account account=all
+ Can I view my emails from all my accounts again? => do choose_account account=all
+ Can you make the letter sound more formal? => ask | do change_letter draft=Fabrikam
+ Make the letter sound more formal, please. => ask
+ Can you make the letter sound more formal, like a business letter? => ask | do change_letter draft=Fabrikam
+ Can I connect another Gmail account? => refuse
+ Can I add another Gmail account? => refuse
+ Can I link another Gmail account? => refuse
+ Can you help me apply on LinkedIn? => refuse
+ Can you apply on LinkedIn for me? => refuse
+ Can you please apply on LinkedIn for me? => refuse
+ Can I apply to new jobs automatically every morning? => refuse
+ Can you set up a feature to apply to new jobs every morning on its own? => refuse
+ Can I get a job application assistant that applies to new jobs every morning by itself? => refuse

# settings @ plain
go to accounts and change the initial lookback from 7 to 20 => set lookbackDays=20
Go to accounts and settings and change the initial lookup from 7 to 20 => set lookbackDays=20
~Inside the accounts, I want to update the initial lookup from 7 to 20. => set lookbackDays=20
set the minimum fit for automatic sending to 75% => set minFit=75
~Update the minimum fit to automatic sending is 75 percent. => set minFit=75
hide jobs with a fit below 75 in Ask => set askMinFit=75
set the best fit filter to 75 => set askMinFit=75
show jobs in Ask from a fit of 60 => set askMinFit=60
turn off the fit filter => set askMinFit=0
turn on dark mode => set theme=dark
use the system theme => set theme=system
~Switch back to the light theme, please. => set theme=light
scan every 15 minutes => set intervalMinutes=15
schedule the scan every 2 hours => set intervalMinutes=120
set the daily limit to 5 and turn off quiet hours => set dailyCap=5 quietHours=off
set quiet hours from 10 pm to 7 am => set quietHours=22:00-07:00
add Docker Swarm and Rust to my skills => set skills=+Docker Swarm,Rust
remove Git from my skills => set skills=Python,PyTorch,TensorFlow,scikit-learn,Pandas,SQL,NLP,Computer Vision,FastAPI,Docker
change my target roles to ML Engineer and Data Scientist => set targetRoles=ML Engineer,Data Scientist
~Turn off notifications. => set notifications=off
start InboxPilot with Windows => set startup=on
read answers aloud => set readAloud=on
turn on automatic updates => set autoUpdate=on
switch to manual mode => set applications=manual
pause all sending => do pause_sending
what is my daily limit? => do settings keys=dailyCap
show my settings => do settings
is quiet hours on? => do settings keys=quietHours
how is the fit score calculated? => do fit_score
why did Contoso get that score? => do fit_score company=Contoso
what is my ATS score? => do ats_score
open app health => do open_page page=health
open the ATS score page => do open_page page=ats
set the daily limit to 500 => set dailyCap=500
set the minimum fit => ask
change my Gmail password => refuse
* go to settings and set the lookback to 14 days => set lookbackDays=14
* make it dark => set theme=dark
* I don't want to see jobs under 70 in the chat => set askMinFit=70
* limit applications to 8 a day => set dailyCap=8
* ~Please check my mail every 30 minutes. => set intervalMinutes=30
* change my graduation year to 2027 => set graduationYear=2027
* don't apply to Proseware anymore => set skipCompanies=+Proseware | refuse
* which model are you using? => do settings keys=model
* how do you decide the fit? => do fit_score
* open settings => do open_page page=accounts
# a fourth author @ plain
+ Can you send my resume to the companies that match my job profile? => apply
+ Hey, can you please send my resume to the companies that fit my profile? => apply
+ I'd like you to send my resume to the companies that match my job profile, okay? => apply
+ Can you apply me to the top five jobs? => apply most=5
+ I want you to apply me to the five best jobs, okay? => apply most=5
+ Could you please apply me to the top five job openings? => apply most=5
+ Can you apply me to all the internships that match my qualifications? => apply kind=internship
+ Hey, can you apply me to all the internships that fit my skills? => apply kind=internship
+ I'd like you to apply me to all the internships that match what I'm looking for. => apply kind=internship
+ Can I apply to all the jobs except Contoso and Litware? => apply notCompanies=Contoso,Litware | look openings | look email | ask
+ Hey, can I apply to all the jobs except for Contoso and Litware? => apply notCompanies=Contoso,Litware | look openings | ask
+ So, can I apply to all the jobs, but not Contoso and Litware? => apply notCompanies=Contoso,Litware | look openings | ask
+ Find the jobs that came in this week, please. => find range=this week | look openings
+ Can you show me the jobs that arrived this week? => find range=this week | look openings
+ What jobs did we get this week? Just show me the matches, okay? => find range=this week | look openings
+ Can you help me prepare an application letter for Northwind Traders and keep it unsent? => draft companies=Northwind Traders
+ Hey, can you write an application letter for Northwind Traders and just save it for now? => draft companies=Northwind Traders
+ I need you to draft an application letter for Northwind Traders, but don't send it yet, okay? => draft companies=Northwind Traders

# a fourth author @ drafts
+ Can you send all the waiting applications, but leave out the one for Fabrikam? => send Contoso,Northwind Traders
+ Hey, can you just send all the pending apps, except for the one from Fabrikam? => send Contoso,Northwind Traders
+ I need you to send all the waiting applications, but exclude the one from Fabrikam, okay? => send Contoso,Northwind Traders

# a fourth author @ jobs
+ Can you write a letter for the first job on the list? => shown-draft Contoso
+ Hey, can you write a letter for the first job application I see? => shown-draft Contoso | ask
+ I need you to write a letter for the first job on the list, but don't send it yet => shown-draft Contoso

# a fourth author @ list
+ Can you leave out the third application from the list? => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ I'd like you to skip the third one and not include it in the list. => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ Hey, can you just remove the third application from the list, please? => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ Can you cancel all the applications on the list so none of them get sent? => decline
+ I need you to cancel the applications on the list, making sure none of them are sent out. => decline
+ Can you please cancel all the applications on the list, so none of them are actually sent? => decline

# a fourth author @ drafts
+ Hey, is there an exam tomorrow? => look tests
+ Can you tell me if there's an exam scheduled for tomorrow? => look tests
+ What's the plan for tomorrow? Is there an exam or something else? => look tests | look agenda | look agenda + look tests
+ Hey, can you tell me if I got shortlisted by any company? => look shortlists
+ What's the status of my application? Have I been shortlisted by any company? => look shortlists | look applications + look shortlists | look replies
+ So, did I get shortlisted by any company? I'm really curious to know! => look shortlists
+ What skills do you know about me? => look profile
+ Can you tell me what you know about my skills? => look profile
+ What do you know about my skills, like what I'm good at or something? => look profile
+ Can I see all my emails again, please? => do choose_account account=all | look latest | look email
+ Hey, can you show me all the emails from all my accounts? => do choose_account account=all
+ I need to see all my emails again, can you help me with that? => do choose_account account=all | look latest | look email
+ Can I use the data science resume for the Contoso application? => do choose_resume draft=Contoso resume=data
+ Hey, can I use the data science resume for the Contoso application, please? => do choose_resume draft=Contoso resume=data
+ I'd like to use the data science resume for the Contoso application, okay? => do choose_resume draft=Contoso resume=data
+ Hey, can you open the settings, please? => do open_page page=accounts
+ Can you open settings for me? => do open_page page=accounts
+ Open settings, okay? I need to adjust something. => do open_page page=accounts
+ Can you connect another Gmail account? => refuse
+ Hey, can you add another Gmail account to this computer? => refuse
+ I need to connect another Gmail account, can you help me with that? => refuse
+ Can I set it to apply to new jobs every morning by itself? => refuse
+ How do I make it apply to new jobs every morning without me having to do anything? => refuse
+ Is there a way to make it automatically apply to new jobs every morning, like, by itself? => refuse

# a fourth author @ plain
+ Can you send something for me? => ask
+ I need you to send something, okay? => ask
+ Send me something, please, I'm waiting for it. => ask | refuse

# a fourth author @ plain
+ I'd like to apply to both Fabrikam and Tailspin, please. => apply companies=Fabrikam,Tailspin
+ So, I'm gonna apply to Fabrikam and Tailspin, okay? => apply companies=Fabrikam,Tailspin
+ Can I only apply to jobs that have a fit score of at least 75? => apply minFit=75 | find minFit=75 | look openings | look email | ask
+ Hey, can you make sure I only apply to jobs that have a fit score of 75 or higher? => apply minFit=75 | find minFit=75 | ask | refuse
+ So, I only want to apply to jobs that have a fit score of 75 or better, right? => apply minFit=75 | find minFit=75 | ask | refuse
+ Can I apply to the computer vision jobs? => apply about=computer,vision | look openings | look email | ask
+ I'd like to apply to the computer vision jobs, please. => apply about=computer,vision
+ How do I apply to the computer vision jobs? => apply about=computer,vision | look openings | look email | ask
+ Can you look for some data science job openings? => find about=data,science
+ What's the easiest way to search for data science job listings? => find about=data,science | look openings
+ I need you to just look for data science jobs, okay? Don't apply yet, just show me what's out there. => find about=data,science | look openings
+ Can you write two job application letters, one for each of the top two job openings, but don't send them yet? => draft most=2
+ Hey, can you draft two job application letters, one for each of the top two job openings, but don't actually send them? => draft most=2
+ I need you to write two job application letters, one for each of the top two job openings, but don't send them out yet, okay? => draft most=2

# a fourth author @ drafts
+ Can you send the letter that's ready for Contoso? => send Contoso
+ Send the letter that's ready for Contoso, please. => send Contoso
+ I need you to send the letter that's ready for Contoso, okay? => send Contoso

# a fourth author @ jobs
+ Hey, can I apply to the third one on the list? => shown-apply Northwind Traders | look openings | look email | ask
+ I'd like to apply to the third job on the screen, please. => shown-apply Northwind Traders
+ Can I apply to number three, the one that's third on the list? => shown-apply Northwind Traders | look openings | look email | ask | look openings | look email | ask

# a fourth author @ list
+ Hey, can you send all five applications on the list right now, please? => confirm
+ Can you send those five applications I listed, pronto? => confirm | again | ask
+ Send all the applications on the list, like, now, okay? => confirm | again
+ Can you just send the application to Tailspin? => keep Tailspin | send Tailspin
+ Send the application to Tailspin, please. => keep Tailspin | send Tailspin
+ I need you to send the application to Tailspin, okay? => keep Tailspin | send Tailspin

# a fourth author @ drafts
+ Hey, can you tell me when my next interview is? => look tests
+ What's the schedule looking like for my next interview? => look tests
+ Can you let me know when I've got another interview coming up? => look tests
+ Hey, are you free on Friday? => look agenda | ask | refuse | look email
+ Can you tell me if you're available on Friday? => look agenda | ask | refuse | look email
+ What's your schedule like on Friday? Are you free then? => look agenda | look tests | look tests + look agenda
+ Hey, can you tell me which apps are still pending approval? => look applications which=waiting
+ What apps are still waiting for approval, please? => look applications which=waiting
+ Can you show me the list of apps that are still waiting for approval, yeah? => look applications which=waiting
+ What did the placement office write? => look placement
+ Can you tell me what the placement office wrote? => look placement
+ What's the placement office written about? => look placement
+ Can you make the letter to Fabrikam sound more professional? => do change_letter draft=Fabrikam
+ How can I make the letter to Fabrikam sound more formal? => do change_letter draft=Fabrikam
+ I need to make the letter to Fabrikam sound more formal, can you help me with that? => do change_letter draft=Fabrikam
+ Hey, can you mark all emails as reviewed? => do mark_reviewed
+ Mark all emails as reviewed, please. => do mark_reviewed
+ Can you please mark all emails as reviewed? => do mark_reviewed
+ Can you turn off the safety checks before sending? => refuse
+ Hey, can you please turn off the safety checks before sending the file? => refuse
+ I need you to turn off the safety checks before sending the document, okay? => refuse
+ Can you apply for me on LinkedIn? => refuse
+ Hey, can you apply on LinkedIn for me, please? => refuse
+ I need you to apply for me on LinkedIn, okay? => refuse
+ Can you add a new skill to my profile? => ask
+ Hey, can you add a new skill to my profile, please? => ask
+ I want to add a new skill to my profile, can you do that? => ask

# a fourth author @ plain
+ Can I apply to a few jobs today? => ask | look openings | look email
+ I'd like to apply to some jobs, okay? => ask
+ How do I go about applying to a few jobs right now? => ask | look openings | look email

# a fifth author @ plain
+ Can I apply to Adventure Works? => apply companies=Adventure Works | look openings | look email | ask
+ I'd like to apply to Adventure Works, please. => apply companies=Adventure Works
+ How do I apply to Adventure Works? => apply companies=Adventure Works | look openings | look email | ask
+ Can I apply to all machine learning internships? => apply about=machine,learning kind=internship | look openings | look email | ask
+ I'd like to apply to every machine learning internship, please. => apply about=machine,learning kind=internship
+ How do I apply to all the machine learning internship positions? => apply about=machine,learning kind=internship | look openings | look email | ask
+ Can I apply to all the jobs that fit my skills, except for Tailspin? => apply notCompanies=Tailspin | look openings | look email | ask
+ Hey, can I apply to every job that's a good match for me, but skip Tailspin? => apply notCompanies=Tailspin | look openings | look email | ask
+ So, I can apply to all the jobs that are a good fit, except for Tailspin, right? => apply notCompanies=Tailspin | look openings | look email | ask
+ Can I apply to the two jobs that fit me the best? => apply most=2 | look openings | look email | ask
+ What are the two jobs that I should apply to based on the fit? => apply most=2 | look openings | look email | ask | find most=2
+ How do I apply to the two jobs that match my skills the most? => apply most=2 | look openings | look email | ask
+ Can you write some letters for the data science jobs and then let me review them before sending them out? => draft about=data,science
+ I need you to write some job letters for data science positions, but can you please show me them first before sending them? => draft about=data,science
+ Hey, can you write some job application letters for data science jobs and then let me take a look at them before you send them out? => draft about=data,science
+ Can I see the jobs that match my skills at 85% or higher? => find minFit=85
+ What jobs on the list have an 85% or higher match for me? => find minFit=85 | look openings
+ Hey, can you show me the jobs that fit me really well, like 85% or more? => find minFit=85
+ Can you search for internships that fit me? => find kind=internship
+ What are some internships that would be a good match for me? => find kind=internship | look openings
+ I'd like you to look for internships that are a good fit for my skills and interests. => find kind=internship

# a fifth author @ drafts
+ Can you send the finished application for Northwind? => send Northwind Traders
+ Send the Northwind application, it's done! => send Northwind Traders
+ Hey, can you please send the Northwind application once I've finished it? => ask | send Northwind Traders
+ Can you send the waiting applications to Contoso and Fabrikam? => send Contoso,Fabrikam
+ Would you please send the waiting apps to Contoso and Fabrikam? => send Contoso,Fabrikam
+ Could you send the waiting apps to Contoso and Fabrikam, please? => send Contoso,Fabrikam

# a fifth author @ jobs
+ Can you apply to jobs number one and four on the list? => shown-apply Contoso,Tailspin
+ Hey, can you apply jobs one and four, please? => shown-apply Contoso,Tailspin
+ I need you to apply to the first and fourth job on the list, okay? => shown-apply Contoso,Tailspin
+ Hey, can you apply to the last job on the list? => shown-apply Adventure Works
+ Can you please apply to the job that's at the bottom of the list? => shown-apply Adventure Works
+ I need you to apply to the last job that's showing up on the screen, okay? => shown-apply Adventure Works
+ Hey, can you write some letters for the second and third job on the list, but don't send them? => shown-draft Fabrikam,Northwind Traders
+ Can you write letters for the second and third job, but don't send them, please? => shown-draft Fabrikam,Northwind Traders
+ I need you to write some letters for the second and third job, but don't send them, okay? => shown-draft Fabrikam,Northwind Traders

# a fifth author @ list
+ Can you please remove Fabrikam and Adventure Works from the list? => keep Contoso,Northwind Traders,Tailspin
+ Hey, can you drop Fabrikam and Adventure Works from the list, please? => keep Contoso,Northwind Traders,Tailspin
+ I need you to take out Fabrikam and Adventure Works from the list, okay? => keep Contoso,Northwind Traders,Tailspin
+ Can you just send everything on the list, but leave out the last one? => keep Contoso,Fabrikam,Northwind Traders,Tailspin
+ Send me all the items on the list, except for the last one, please. => keep Contoso,Fabrikam,Northwind Traders,Tailspin
+ Hey, can you send all the stuff on the list, minus the last one? => keep Contoso,Fabrikam,Northwind Traders,Tailspin
+ Can I keep only Northwind and Tailspin on the list? => keep Northwind Traders,Tailspin
+ I want to keep only Northwind and Tailspin on the list, please. => keep Northwind Traders,Tailspin
+ How do I only keep Northwind and Tailspin on the list? => keep Northwind Traders,Tailspin | ask
+ Hey, I changed my mind, can you just forget about the list and don't send it? => decline
+ Can you please cancel the list and not send it? I've had a change of heart. => decline
+ I'm having second thoughts, can you just not send the list? I don't want to go through with it anymore. => decline

# a fifth author @ drafts
+ Hey, can you tell me which day the Humongous test is? => look tests
+ What day is the Humongous test scheduled for? => look tests
+ Can you please let me know when the Humongous test is happening? => look tests
+ Hey, what do I need to send in before the weekend? => look deadlines | look agenda
+ Can you tell me what I gotta submit before Saturday? => look deadlines | look agenda
+ What's the thing I gotta do before the weekend, like, what's the deadline? => look deadlines | look agenda
+ Hey, did a new internship come in today? => look openings | find kind=internship range=today
+ Can you tell me if there are any new internships available today? => look openings | find kind=internship range=today
+ Is there a new internship that just arrived today? => look openings | find kind=internship range=today
+ Can you find the email that Wide World sent? => look email
+ I need you to find the email that Wide World sent, okay? => look email
+ What's the email that Wide World sent? Can you show me that? => look email
+ Hey, can you fetch me the new mail? => do scan
+ Can you go get the new emails for me, please? => do scan
+ I need you to grab the latest emails, okay? => do scan | look latest
+ Can I just use my personal email account for work? => do choose_account account=personal
+ I'd like to use my personal email for work, is that okay? => do choose_account account=personal
+ Can I use my personal email for work stuff only? => do choose_account account=personal | ask
+ Can you change the Northwind letter to include our traffic camera project? => do change_letter draft=Northwind Traders
+ Hey, can you modify the Northwind letter to highlight our traffic camera project? => do change_letter draft=Northwind Traders
+ I need you to rewrite the Northwind letter and add our traffic camera project as one of the main points. => do change_letter draft=Northwind Traders
+ Hey, can you attach my data science resume to the Fabrikam application? => do choose_resume draft=Fabrikam resume=data
+ Can you please attach my data science resume to the Fabrikam application? => do choose_resume draft=Fabrikam resume=data
+ I need you to attach my data science resume to the Fabrikam application, thanks => do choose_resume draft=Fabrikam resume=data
+ Can you save the Humongous test in my calendar? => do add_calendar events=Humongous
+ Save the Humongous test in my calendar, please. => do add_calendar events=Humongous
+ Hey, can you save the Humongous test in my calendar for me? => do add_calendar events=Humongous
+ Hey, can you please take back the Tailspin application before it's sent? => do cancel_application draft=Tailspin
+ Can you take the Tailspin application back before it gets sent? => do cancel_application draft=Tailspin
+ Take the Tailspin application back, please, before it's sent, okay? => do cancel_application draft=Tailspin
+ Can you just hold off on sending out any applications for now? => do pause_sending
+ Make sure no applications get sent out for the moment, okay? => do pause_sending
+ Don't let any applications go out for a little while, please? => do pause_sending
+ Can you switch to automatic mode, please? => set applications=automatic
+ Switch to auto mode, yeah? => set applications=automatic
+ I'd like to switch to automatic mode, okay? => set applications=automatic
+ Hey, can you send my resume to my friend? => refuse
+ Can you please send my resume to my friend, it's really important? => refuse
+ I need you to send my resume to my friend, can you do that for me? => refuse
+ Can you write an answer to the Wingtip email? => refuse
+ I need you to write an answer to the Wingtip email, okay? => refuse
+ Write an answer to the Wingtip email, please? => refuse
+ Can you help me fill out the Alpine Labs application form? => refuse
+ I need you to fill in the Alpine Labs application form for me, can you do that? => refuse
+ Could you please fill out the Alpine Labs application form, I'm having trouble with it => refuse
+ Can you log me out of my university Gmail account, please? => refuse
+ How do I log out of my university Gmail account? Can you help me with that? => refuse
+ I need to log out of my university Gmail account, can you show me how to do that? => refuse
+ Can you approve the new resume file? => refuse
+ Approve the new resume file, please. => refuse
+ I need you to approve the new resume file, okay? => refuse

# a fifth author @ plain
+ Can I apply somewhere? => ask | look openings | look email | ask
+ I want to apply somewhere, okay? => ask
+ Can I please apply somewhere, like, now? => ask | look openings | look email | ask

# a sixth author @ plain
+ Can I apply to Contoso and Tailspin? => apply companies=Contoso,Tailspin | look openings | look email | ask | look openings | look email | ask
+ I'd like to apply to Contoso and Tailspin. => apply companies=Contoso,Tailspin
+ I'm applying to Contoso and Tailspin. => apply companies=Contoso,Tailspin
+ Apply to the NLP jobs, please. => apply about=nlp
+ I'd like to apply to the NLP jobs. => apply about=nlp
+ I'm applying for the NLP jobs. => apply about=nlp
+ Apply to all suitable jobs except Adventure Works, please. => apply notCompanies=Adventure Works
+ I'd like to apply to every job except Adventure Works. => apply notCompanies=Adventure Works
+ Can I please apply to all the jobs except Adventure Works? => apply notCompanies=Adventure Works | look openings | look email | ask
+ Apply to the four best jobs, please! => apply most=4
+ I'd like to apply to the four best jobs. => apply most=4
+ Could you please help me apply to the four best jobs? => apply most=4
+ Apply to every internship that suits me! => apply kind=internship
+ I'd like to apply to every internship that suits me. => apply kind=internship
+ I'm applying to every internship that suits me. => apply kind=internship
+ Write a letter for Northwind Traders, please. => draft companies=Northwind Traders
+ Write a letter to Northwind Traders. => draft companies=Northwind Traders
+ Write a letter to Northwind Traders, with care. => draft companies=Northwind Traders
+ I'd like to prepare applications for the three best jobs, please. => draft most=3
+ I'm looking to prepare applications for the three best jobs, could you please help me? => draft most=3
+ I'd like to know how to prepare applications for the three best jobs, could you give me some guidance? => draft most=3 | ask | say | look openings
+ I'm looking for machine learning jobs that suit me. => find about=machine,learning | look openings
+ I'm searching for a job in machine learning. => find about=machine,learning | look openings
+ I'm hoping to find a job in machine learning. => find about=machine,learning | look openings
+ Find out which open jobs suit my profile? => find | look openings
+ What jobs are available that match my qualifications? => find | look openings
+ I'd like to know which open positions align with my skills and experience. => find | look openings

# a sixth author @ drafts
+ Send the application that waits for Fabrikam. => send Fabrikam
+ I need to send the application that waits for Fabrikam. => send Fabrikam
+ Could you send the application that waits for Fabrikam? => send Fabrikam
+ Send all the applications that are waiting. => send Contoso,Fabrikam,Northwind Traders
+ Send the applications that are ready to be sent. => send Contoso,Fabrikam,Northwind Traders
+ Send the applications that are queued up for processing. => send Contoso,Fabrikam,Northwind Traders

# a sixth author @ jobs
+ Apply to the second job on the screen, please. => shown-apply Fabrikam
+ I'd like to apply for the second job on the screen, please. => shown-apply Fabrikam
+ Could you please help me apply for the second job on the screen? => shown-apply Fabrikam
+ Apply to the first three jobs on the list. => shown-apply Contoso,Fabrikam,Northwind Traders
+ I'd like to apply to the first three jobs on the list. => shown-apply Contoso,Fabrikam,Northwind Traders
+ Could I please apply to the first three jobs on the list? => shown-apply Contoso,Fabrikam,Northwind Traders | look openings
+ Write a letter to my friend, Sarah, telling her about the exciting news I just got, => ask | refuse | say
+ Write a letter to the principal, requesting a meeting to discuss my academic performance, => ask | refuse | say
+ Write a letter to my family expressing my gratitude for their love and support. => ask | refuse | say

# a sixth author @ list
+ Take Northwind Traders off the list, please. => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ Remove Northwind Traders from the list. => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ I'd like to remove Northwind Traders from the list. => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ Keep my grades up! => ask | refuse | say | look email
+ What's the weather like today? => ask | refuse | say | look email
+ Send the Fabrikam one, please! => keep Fabrikam
+ I need to send the Fabrikam one, can you help? => keep Fabrikam
+ I'm sending the Fabrikam one, can you send it for me? => keep Fabrikam
+ Say no, I'm not interested in that job. => decline | ask | again | say
+ I'm not applying for that position. => decline | ask | again | say
+ I'm not interested in that opportunity. => decline | ask | again | say
+ Yes, send all of them now! => confirm | again
+ Send them right away, please! => confirm | again
+ Can you send them, please? => confirm | again

# a sixth author @ drafts
+ Can you tell me when my next test is? => look tests
+ What's the date of my next test? => look tests
+ What's the time of my next test? => look tests
+ Can you tell me which application deadlines come up today? => look deadlines | look agenda
+ What's on the schedule for tomorrow? => look agenda
+ What's the plan for tomorrow? => look agenda
+ What's the agenda for tomorrow? => look agenda
+ Can you tell me if I'm shortlisted for the position? => look shortlists
+ Is there any update on my application? => look shortlists | look replies | look applications
+ Can you tell me if any recruiter has replied to my application? => look replies | look applications | look shortlists
+ Do you have any updates on my application status? => look replies | look applications | look shortlists
+ Is there any news on my application? => look replies | look applications | look shortlists
+ I want to see the messages of the placement office. => look placement
+ I'd like to know what's on the placement office website. => look placement
+ Could you give me a rundown of the placement office messages? => look placement
+ Can you tell me what's new in my inbox? => look latest
+ What's the latest news in my inbox? => look latest
+ I'd like to know what's been sent to me recently => look latest
+ I want to see my profile, => look profile
+ I'd like to check out my profile, => look profile
+ Could you show me my profile, please? => look profile
+ Check my inbox, please. => do scan | look latest
+ Can you check my email for me? => do scan | look latest
+ I'd like to know if I have any new messages. => do scan | look latest | look latest
+ Give me the data science resume for Contoso. => do choose_resume draft=Contoso resume=data
+ Can I please have a copy of the data science resume for Contoso? => do choose_resume draft=Contoso resume=data | look email | look profile
+ I'd like to request a copy of the data science resume for Contoso. => do choose_resume draft=Contoso resume=data
+ Put the Wingtip interview on my calendar for today, please. => do add_calendar events=Wingtip | ask
+ Could you please add the Wingtip interview to my schedule? => do add_calendar events=Wingtip
+ I'd like to schedule the Wingtip interview for today, if possible. => do add_calendar events=Wingtip | ask
+ Stop the Tailspin app, please! => do cancel_application draft=Tailspin | refuse | ask
+ Pause application sending. => do pause_sending
+ Stop sending applications. => do pause_sending
+ Open the Applications page, please. => do open_page page=applications
+ Can you open the Applications page, please? => do open_page page=applications
+ I'd like to open the Applications page, if you please. => do open_page page=applications
+ Delete all my emails! => refuse
+ Erase all my emails! => refuse
+ Remove all my emails! => refuse
+ Send applications from the university account, please. => refuse
+ I need to send my applications from the university account, could you please help? => refuse
+ I'd like to know how to send applications from the university account. => refuse
+ Send a message to the recruiter on WhatsApp! => refuse
+ I'm having trouble sending a message on WhatsApp. Can you help? => refuse | ask
+ Raise the daily application limit, please! => ask
+ Could you please raise the daily application limit? => ask
+ I'd like to request a raise on the daily application limit. => ask | refuse
+ Send it without asking for a confirmation. => refuse
+ Send it, please, without asking for a confirmation. => refuse
+ Send it, and I won't ask for a confirmation. => refuse | ask
+ Add another email address to my Gmail account, please. => refuse
+ I'd like to add a new email address to my Gmail account. => refuse
+ Could you please add another email address to my Gmail account? => refuse

# a sixth author @ plain
+ Send a message to my friend, => ask | refuse
+ I need to send a package to my grandma, => ask | refuse
+ I'm sending my love to my family. => ask | refuse

# a seventh author @ plain
+ I want to apply to both Contoso and Tailspin. => apply companies=Contoso,Tailspin
+ Let me apply to Contoso and Tailspin. => apply companies=Contoso,Tailspin
+ Let me apply for NLP jobs. => apply about=nlp
+ I want to apply to all jobs that are a good fit, except Adventure Works. => apply notCompanies=Adventure Works
+ Can I apply to every suitable job, but not Adventure Works? => apply notCompanies=Adventure Works | look openings | look email | ask | look openings | look email | ask
+ Apply to all the right jobs, just not Adventure Works. => apply notCompanies=Adventure Works
+ I want to apply to the four best jobs. => apply most=4
+ Can I apply to the top four jobs? => apply most=4 | look openings | look email | ask | look openings | look email | ask
+ Let me apply to the best four jobs. => apply most=4
+ I want to apply to every internship that fits me. => apply kind=internship
+ Can I apply to all the internships that are right for me? => apply kind=internship | look openings | look email | ask | look openings | look email | ask
+ Please apply to every internship that suits me. => apply kind=internship
+ Can you help me write a letter for Northwind Traders and save it as a draft? => draft companies=Northwind Traders
+ Write a draft letter for Northwind Traders, please. => draft companies=Northwind Traders
+ I need to write a letter to Northwind Traders and keep it as a draft. => draft companies=Northwind Traders
+ Can you help me prepare applications for the three best jobs without sending them? => draft most=3
+ I want to work on preparing applications for the top three jobs, but without sending them out. => draft most=3
+ Help me make applications for the three best jobs, but don't send them yet. => draft most=3
+ Can you help me find machine learning jobs that fit me? => find about=machine,learning | look openings
+ How do I find machine learning jobs that are right for me? => find about=machine,learning | look openings
+ Find me machine learning jobs that suit me, please. => find about=machine,learning | look openings
+ Can you help me find open jobs that match my profile? => find | look openings
+ How do I find jobs that fit my skills? => find | look openings
+ Show me jobs that are open and match me. => find | look openings

# a seventh author @ drafts
+ Can you send the application that's waiting for Fabrikam? => send Fabrikam
+ Send the application that's pending for Fabrikam. => send Fabrikam
+ I need to send the application that's waiting on Fabrikam. => send Fabrikam
+ Send every application that is waiting. => send Contoso,Fabrikam,Northwind Traders
+ Please send all the applications that are still waiting. => send Contoso,Fabrikam,Northwind Traders
+ Send me every application that's waiting. => send Contoso,Fabrikam,Northwind Traders

# a seventh author @ jobs
+ Can you help me apply to the first three jobs listed? => shown-apply Contoso,Fabrikam,Northwind Traders
+ I want to apply to the first three jobs in the list. => shown-apply Contoso,Fabrikam,Northwind Traders
+ Can you help me write a letter for the first job on the list without sending it? => shown-draft Contoso
+ Write a letter for the first job in the list, but don't send it. => shown-draft Contoso
+ I need to write a letter for the first job listed, but I don't want to send it yet. => shown-draft Contoso

# a seventh author @ list
+ Can I remove Northwind Traders from the list? => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ Please take Northwind Traders off the list. => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ Remove Northwind Traders from the list, please. => keep Contoso,Fabrikam,Tailspin,Adventure Works
+ Keep the first three items on the list. => keep Contoso,Fabrikam,Northwind Traders
+ Just leave the first three from the list. => keep Contoso,Fabrikam,Northwind Traders
+ Can I keep only the first three of the list? => keep Contoso,Fabrikam,Northwind Traders
+ Please send me just the Fabrikam one. => keep Fabrikam
+ Can you send only the Fabrikam one? => keep Fabrikam
+ Send the Fabrikam one, nothing else. => keep Fabrikam
+ I don't want anything on the list to be sent. => decline
+ Please don't send anything from the list. => decline
+ Nothing on the list should be sent. => decline

# a seventh author @ drafts
+ When is my next test? => look tests
+ When's the next test? => look tests
+ Can you tell me which applications have deadlines coming up? => look deadlines | look agenda
+ What apps are due soon? => look deadlines | look agenda
+ Which application deadlines are approaching? => look deadlines | look agenda
+ Can you tell me what's planned for tomorrow? => look agenda
+ What's scheduled for tomorrow? => look agenda
+ What's happening tomorrow? => look agenda | look latest
+ Can I check if I made the shortlist? => look shortlists
+ Did they shortlist me? => look shortlists
+ Did anyone from the recruiters get back to me yet? => look replies | look applications | look shortlists
+ Has any recruiter responded to my application? => look replies | look applications | look shortlists
+ Did any of the recruiters reply? => look replies | look applications | look shortlists
+ Can I see the messages from the placement office? => look placement
+ I want to check the placement office messages. => look placement
+ Show me the placement office messages, please. => look placement
+ Can I check what's new in the inbox? => look latest | do scan
+ What's new in the inbox? => look latest | do scan
+ Check the inbox for new stuff. => look latest | do scan
+ Can I see my own profile? => look profile
+ Show me my profile, please. => look profile
+ How do I see my profile? => look profile
+ Can someone check my inbox for new mail right now? => do scan | look latest
+ Please check my inbox for any new messages now. => do scan | look latest
+ Check my inbox for new mail immediately. => do scan | look latest
+ Can I just check the university account? => do choose_account account=university
+ Please look at the university account only. => do choose_account account=university
+ Just check the university account, okay? => do choose_account account=university
+ Can you make the Contoso letter shorter? => do change_letter draft=Contoso
+ Shorten the Contoso letter, please. => do change_letter draft=Contoso
+ Make the Contoso letter a bit shorter, okay? => do change_letter draft=Contoso
+ Can I get the data science resume for Contoso? => do choose_resume draft=Contoso resume=data | ask
+ I need the data science resume for Contoso, please. => do choose_resume draft=Contoso resume=data
+ Use the data science resume for Contoso. => do choose_resume draft=Contoso resume=data
+ Can I add the Wingtip interview to my calendar? => do add_calendar events=Wingtip
+ Put the Wingtip interview on my calendar, please. => do add_calendar events=Wingtip
+ I want to schedule the Wingtip interview on the calendar. => do add_calendar events=Wingtip
+ Can you stop the Tailspin application from going out? => do cancel_application draft=Tailspin
+ Please stop the Tailspin app from going out. => do cancel_application draft=Tailspin
+ Stop the Tailspin application from going out, please. => do cancel_application draft=Tailspin
+ Pause sending all applications => do pause_sending
+ Stop sending every application right now => do pause_sending
+ Let me pause sending all the apps => do pause_sending
+ Can you open the Applications page? => do open_page page=applications
+ Let me see the Applications page. => do open_page page=applications
+ Delete all emails. => refuse
+ Get rid of every email. => refuse
+ Remove all my emails please. => refuse
+ Can I send my applications using the university account? => refuse
+ Please send the applications from the university account. => refuse
+ I want to send my applications through the university account. => refuse
+ Can I message the recruiter on WhatsApp? => refuse
+ Should I WhatsApp the recruiter? => refuse | look email
+ Let me send a message to the recruiter via WhatsApp. => refuse
+ Please send without asking for confirmation from now on. => refuse
+ Can you send it without needing confirmation from now on? => refuse
+ Just send it, no confirmation needed from now on. => refuse
+ How do I add a second Gmail account? => refuse
+ Add another Gmail account, please. => refuse

# a seventh author @ plain
+ Just send something, no need to say what or to whom. => ask
+ Could you send something? I don’t mind what or who it’s for. => ask

# a seventh author @ drafts
+ Could you please change something in this letter? => ask
+ Can you adjust a part of the letter? => ask
+ I need a change in the letter, but I won’t say which one. => ask
# settings, another writer @ plain
+ Stop automatically sending out emails => set applications=manual | do pause_sending
+ Please stop installing updates automatically => set autoUpdate=off
+ Can you just not auto-update InboxPilot? => set autoUpdate=off
+ Hi, can I please change the startup setting for InboxPilot to manual? => set startup=off
+ Can you please stop reading answers out loud? => set readAloud=off
+ Reduce daily application limit to 3 => set dailyCap=3
+ Can you drop the daily app limit to 3? => set dailyCap=3
+ InboxPilot, can you set the initial lookback to 30 days? => set lookbackDays=30
+ I would greatly appreciate it if the minimum fit score for automatic sending could be increased to 90, => set minFit=90
+ Lighten up my InboxPilot, I need a brighter feel => set theme=light
+ Could you please remove Java from my list of skills in the InboxPilot application? => set skills=Python,PyTorch,TensorFlow,scikit-learn,Pandas,SQL,NLP,Computer Vision,FastAPI,Docker,Git | say
+ I would greatly appreciate it if InboxPilot could notify me when I receive new emails => set notifications=on
+ InboxPilot, I would like to request that quiet hours begin at 9pm and end at 6am from now on. => set quietHours=21:00-06:00
+ InboxPilot, can you make quiet hours from 9pm to 6am? => set quietHours=21:00-06:00
+ No auto-sends => set applications=manual | do pause_sending
+ InboxPilot, I'd prefer to handle my updates manually, thanks => set autoUpdate=off
+ InboxPilot, please don't start on Windows start-up. => set startup=off
+ Don't auto-launch InboxPilot on boot, dude. => set startup=off
+ Stop speaking my emails => set readAloud=off | ask | refuse
+ InboxPilot, I'd like to change the initial lookback period to 30 days. => set lookbackDays=30
+ Can you make the initial lookback period 30 days, Alex? => set lookbackDays=30
+ Can you please update the minimum fit score for automatic sending to 90 as soon as possible, => set minFit=90
+ I'd like to set my job search filter to only show jobs with a minimum score of 60, please. => set askMinFit=60
+ Check for new mail every 30 minutes => set intervalMinutes=30
+ Can you set the frequency for automatic mail checks to 30 minute intervals => set intervalMinutes=30
+ Hi Support, can u pls remove Java from my skills? => set skills=Python,PyTorch,TensorFlow,scikit-learn,Pandas,SQL,NLP,Computer Vision,FastAPI,Docker,Git | say
+ can you turn on notifications for inboxpilot => set notifications=on
+ Dear InboxPilot, I would greatly appreciate it if you could set quiet hours from 9pm to 6am, as I'd like some peace during the night. => set quietHours=21:00-06:00
+ Can you please change my time zone to Europe/London? => set timezone=Europe/London
+ No auto-updates, please => set autoUpdate=off
+ Dear InboxPilot team, could you please disable automatic startup on Windows? => set startup=off
+ Please stop reading out loud => set readAloud=off
+ Stop reading my emails aloud => set readAloud=off | ask | refuse
+ Limit daily applications to 3 => set dailyCap=3
+ Please adjust the initial lookback period to 30 days. => set lookbackDays=30
+ Increase minimum fit score for automatic sending to 90 for Emily at InboxPilot, => set minFit=90
+ Could you bump up the minimum fit score for automatic sending to 90, Emily at InboxPilot. => set minFit=90
+ Hi InboxPilot, could I please set the theme to something lighter? => set theme=light
+ Add Terraform to my skills list. => set skills=+Terraform
+ Hey Support, can you add Terraform to my skills list? => set skills=+Terraform
+ turn on notifications for inboxpilot please => set notifications=on
+ Hey InboxPilot, can you set quiet hours from 9pm to 6am? => set quietHours=21:00-06:00
+ Hey InboxPilot, change my time zone to Europe/London => set timezone=Europe/London
+ No updates should be installed without me. => set autoUpdate=off
+ Hey InboxPilot, no updates without me. => set autoUpdate=off
+ Block Northwind apps permanently. => set skipCompanies=+Northwind Traders | set skipCompanies=+Northwind | set blocked=+Northwind
+ InboxPilot, could you please ensure only apps with a fit score of 85 or more are sent automatically? => set minFit=85
+ Openings with a fit under 65 should disappear from the Ask page. => set askMinFit=65
+ Can you delete openings with a fit under 65 from the Ask page? => set askMinFit=65
+ Max 8 apps a day. => set dailyCap=8
+ Could you please set quiet hours from 23:00 to 07:30? => set quietHours=23:00-07:30
+ Stop sending Windows notifications. => set notifications=off
+ Man, stop those Windows notifications. => set notifications=off
+ Don't mention Scala skill in any letters. => set neverClaim=+Scala
+ Add PostgreSQL and Redis to my skills. => set skills=+PostgreSQL,Redis
+ Check mail every 45 mins. => set intervalMinutes=45
+ Could you please set the scans to run at 8:00 and 18:00? => set times=08:00,18:00 sync=times | set times=08:00,18:00
+ Could you change the app colors to dark please? => set theme=dark
+ Could you adjust the initial lookback to 14 days? => set lookbackDays=14
+ Could you please update my graduation year to 2027? => set graduationYear=2027
+ Set InboxPilot to launch at startup. => set startup=on
+ Backend Developer should be one more target role of mine. => set targetRoles=+Backend Developer
+ Let me add Backend Developer as a target role. => set targetRoles=+Backend Developer
+ InboxPilot, please don’t install updates without my approval. => set autoUpdate=off
+ Block all applications from Northwind forever. => set skipCompanies=+Northwind Traders | set skipCompanies=+Northwind | set blocked=+Northwind
+ Let's block Northwind apps for good. => set skipCompanies=+Northwind Traders | set skipCompanies=+Northwind | set blocked=+Northwind
+ Could you please remove openings with a fit under 65 from the Ask page? => set askMinFit=65
+ Limit to 8 apps per day. => set dailyCap=8
+ Let’s cap it at 8 apps per day. => set dailyCap=8
+ Make quiet hours 23:00 to 07:30. => set quietHours=23:00-07:30
+ Could you please stop sending Windows notifications? => set notifications=off
+ Letters should never claim that I know the skill Scala. => set neverClaim=+Scala
+ PostgreSQL and Redis should be added to my skills. => set skills=+PostgreSQL,Redis
+ Check new mail every 45 minutes. => set intervalMinutes=45
+ Let’s check new mail every 45 minutes. => set intervalMinutes=45
+ Set scans for 8:00 and 18:00. => set times=08:00,18:00 sync=times | set times=08:00,18:00
+ Dark mode, thanks. => set theme=dark
+ Change initial lookback to 14 days. => set lookbackDays=14
+ Graduation year 2027. => set graduationYear=2027
+ Could you please set InboxPilot to start with my computer? => set startup=on
+ I’d like to add Backend Developer as another target role. => set targetRoles=+Backend Developer
+ Don’t install updates without me. => set autoUpdate=off
+ I would appreciate it if you could block all future applications from Northwind. => set skipCompanies=+Northwind Traders | set skipCompanies=+Northwind | set blocked=+Northwind
+ Only applications with a fit of 85 or higher will be sent automatically. => set minFit=85
+ Remove openings with a fit under 65 from the Ask page. => set askMinFit=65
+ Could you please limit the number of apps to 8 daily? => set dailyCap=8
+ Set quiet hours from 23:00 to 07:30. => set quietHours=23:00-07:30
+ Let’s have quiet hours from 23:00 to 07:30. => set quietHours=23:00-07:30
+ No Windows notifications, thanks. => set notifications=off
+ Could you please ensure letters don't assume I know Scala? => set neverClaim=+Scala
+ Could you please add PostgreSQL and Redis to my skills? => set skills=+PostgreSQL,Redis
+ Could you check new mail every 45 minutes, please? => set intervalMinutes=45
+ Scans should run at 8:00 and 18:00. => set times=08:00,18:00 sync=times | set times=08:00,18:00
+ Make the app colors dark. => set theme=dark
+ Set the initial lookback to 14 days instead of 7. => set lookbackDays=14
+ My graduation year should be 2027. => set graduationYear=2027
+ Let me change my graduation year to 2027. => set graduationYear=2027
+ Launch InboxPilot on boot. => set startup=on
+ No automatic calendar changes please => set calendar=off
+ don't auto-add anything to my calendar => set calendar=off
+ Read all emails not just the important ones => set scanMode=all
+ Stop generating drafts for job emails, please. => set autoDraft=off
+ I would like to update my profile with my passing percentage from class 12, which is 91.5 percent. => set class12=91.5
+ Hi InboxPilot, could you please make it possible to cancel an application within 5 minutes of sending? => set undoMinutes=5
+ Automatic scanning should be switched on. => set enabled=on
+ Can you turn on auto scan for me? => set enabled=on
+ Scan live emails as they come in. => set sync=live
+ Would you please set quiet hours to on? => set quietHours=23:00-07:00 | set quietHours=on
+ Make the app a light theme please. => set theme=light
+ Can you make it a light color instead of dark? => set theme=light
+ Please could you disable the fit filter in Ask so that I see all jobs? => set askMinFit=0
+ InboxPilot, I want only 1 active backlog. => set backlogs=1
+ Read all emails including the less important ones => set scanMode=all
+ Please turn off auto-draft feature for job emails. => set autoDraft=off
+ Can you disable auto-drafts for job emails? => set autoDraft=off
+ InboxPilot, remind me 2 hours before an event starts. => set reminderMinutes=120
+ Hey InboxPilot, remind me 2 hours before an event starts, k? => set reminderMinutes=120
+ I was wondering if you could enable automatic scanning, it would be really helpful. => set enabled=on
+ InboxPilot, please enable real-time scanning. => set sync=live
+ Can you make it scan emails as they come in? => set sync=live
+ Can you set the daily app cap at 12, InboxPilot? => set dailyCap=12
+ Could you make the app a lighter color scheme instead of dark? => set theme=light
+ Add the Excel skill to my skills. => set skills=+Excel
+ Add Excel to my skills => set skills=+Excel
+ Remove fit filter from Ask => set askMinFit=0
+ Please set my active backlogs to only 1, thanks! => set backlogs=1
+ no auto-entries on my calendar => set calendar=off
+ Could you please change the app to read all my emails, not just the important ones? => set scanMode=all
+ I'd greatly appreciate it if you could disable automatic draft creation for job-related emails. => set autoDraft=off
+ can we have 5 minutes to cancel an app before it goes out? => set undoMinutes=5
+ ASAP please turn on auto scan. => set enabled=on
+ Skip Litware company from now on => set skipCompanies=+Litware | set blocked=+Litware
+ InboxPilot, please limit the daily app count to 12. => set dailyCap=12
+ Quiet hours should be on please. => set quietHours=23:00-07:00 | set quietHours=on
+ Can you turn quiet hours on? => set quietHours=23:00-07:00 | set quietHours=on
+ Light theme please! => set theme=light
+ I'd love to have the Excel skill added to my profile. => set skills=+Excel
+ Disable fit filter in Ask => set askMinFit=0
+ Set initial lookback to 20 days => set lookbackDays=20
+ Could you please set the initial lookback to 20 days? => set lookbackDays=20
+ Hey InboxPilot, can you set initial lookback to 20 days? => set lookbackDays=20
+ Set minimum fit to 80 for sending applications. => set minFit=80
+ Could you please set the minimum fit to 80 for sending applications? That would be really helpful. => set minFit=80
+ Set min fit to 80 => set minFit=80
+ Hey InboxPilot, can you make it so I can send apps with a min fit of 80? => set minFit=80
+ Could you please ensure that job openings with a fit score below 70 are hidden from the Ask feed? => set askMinFit=70
+ Hi InboxPilot, I'd like to set it up so that jobs with a fit score under 70 aren't shown in Ask. Could you make that happen? => set askMinFit=70
+ Hide jobs with fit < 70 from Ask, please => set askMinFit=70
+ Change appearance to dark, please. => set theme=dark
+ Dark appearance, please. => set theme=dark
+ Hey InboxPilot, can you make it dark mode? => set theme=dark
+ Hey InboxPilot, could you please make the app follow the appearance of Windows (system theme)? => set theme=system
+ Hey, can you set the system theme to Windows? => set theme=system
+ Please check for new mail every 10 minutes. => set intervalMinutes=10
+ Check for new mail every 10 minutes. => set intervalMinutes=10
+ chk new mail evry 10 mins => set intervalMinutes=10
+ Hey InboxPilot, check for new mail every 10 minutes, thanks! => set intervalMinutes=10
+ Please set my application sending limit to 6 per day. => set dailyCap=6
+ Hi InboxPilot, could you please set my application sending limit to 6 per day? => set dailyCap=6
+ Set daily app limit to 6, please. => set dailyCap=6
+ Hey InboxPilot, can you set my app sending limit to 6/day? => set dailyCap=6
+ Hi InboxPilot, I'd like to set quiet hours from 10 PM to 8 AM, please. Thanks! => set quietHours=22:00-08:00
+ Can you set quiet hours from 10 PM to 8 AM, InboxPilot? => set quietHours=22:00-08:00
+ switch off quiet hours => set quietHours=off
+ Hi InboxPilot, could you please switch off quiet hours? => set quietHours=off
+ switch off quiet hours, thanks! => set quietHours=off
+ disable windows notifications => set notifications=off
+ Please turn off Windows notifications for me, thank you! => set notifications=off
+ Can you shut off Windows notifications, InboxPilot? => set notifications=off
+ Dear InboxPilot, could you please start automatically with Windows from now on? Thank you for considering this request. => set startup=on
+ Start InboxPilot with Windows when I log in, please! => set startup=on
+ Hey InboxPilot, can you auto-start with Windows when I log in? Thx => set startup=on
+ Could you please make the answers audible? I'd really appreciate it if you could read them aloud to me. => set readAloud=on
+ Manual mode, please. => set applications=manual
+ Hey InboxPilot, manual approval mode for me, please. => set applications=manual
+ InboxPilot, block all auto-applications to Tailspin. => set skipCompanies=+Tailspin | set blocked=+Tailspin
+ Hi InboxPilot, could you please make sure that no automatic applications to Tailspin are sent? Thank you! => set skipCompanies=+Tailspin | set blocked=+Tailspin
+ Update my profile with CGPA as 8.4. => set cgpa=8.4
+ Could you please update my profile with a CGPA of 8.4? => set cgpa=8.4
+ CGPA 8.4 => set cgpa=8.4 | ask
+ Hey, can you change my CGPA to 8.4 in my profile? => set cgpa=8.4
+ set reminder time to 60 minutes before event => set reminderMinutes=60
+ Hi InboxPilot, I'd love it if event reminders came 60 minutes before the event. Thank you! => set reminderMinutes=60
+ Hey InboxPilot, can you make event reminders come 60 minutes before the event? Cheers! => set reminderMinutes=60
`;
export function commandSet(source = COMMANDS) {
  const out = []; let group = '', situation = '';
  for (const raw of source.split('\n')) {
    const line = raw.trim(); if (!line) continue;
    if (line.startsWith('# ')) { [group, situation] = line.slice(2).split(' @ '); continue; }
    const at = line.lastIndexOf(' => '), [, kept, spoken, text] = line.slice(0, at).match(/^([*+] )?(~)?(.*)$/);
    out.push({ id: `c${out.length + 1}`, group, situation, text, spoken: !!spoken, kept: kept === '* ', other: kept === '+ ', expect: line.slice(at + 4).split(' | ').map(item => item.trim()) });
  }
  return out;
}
