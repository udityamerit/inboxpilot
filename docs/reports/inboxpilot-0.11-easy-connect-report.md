# InboxPilot 0.11: connecting in a few clicks, and a safe way back

This report covers two wishes: people without a technical background should be able to connect their Gmail in a few clicks, and a new version must never leave anyone with an InboxPilot that does not work.

## 1. Summary

| Asked for | State |
| --- | --- |
| **Continue with Google**, without copying anything | Built. Three steps in one window |
| The ways to connect that work today | Unchanged, under **More ways to connect** |
| Accounts that are connected now | Stay connected; nothing has to be done again |
| A new version that does not work goes back by itself | Built, and tried on a clean Windows with four broken updates |
| Outlook, Yahoo and other mail services | Not possible yet. InboxPilot says so next to the button |

**Results:**

| | Result |
| --- | --- |
| Unit tests | **488 of 488** pass, the 476 earlier ones and 12 new ones |
| Commands read right | **1,334 of 1,334** |
| Applications sent that were not asked for | **0** |
| Broken updates that went back by themselves with the same data | **4 of 4** |

**Not tested:** Google's real page with a real account. Google asks the person to accept its terms there, so only you can do that. The steps follow Google's own guide, and InboxPilot was tested with an imitation of Google and invented accounts.

## 2. Connecting Gmail

Before, a person had to create a project in Google Cloud, turn on services, fill in three pages and copy two codes. That took about 10 minutes.

Now the button **Continue with Google** opens a window with three steps:

1. **Open Google's page.** The page is Google's own, and everything is chosen there already. The person signs in, ticks the box to agree and chooses **Continue**.
2. **Choose Download JSON.** Google hands out a small file. InboxPilot finds it in the Downloads folder by itself. **Choose the file myself** is there for other folders.
3. **Allow InboxPilot.** Google's sign-in opens by itself. When it is done, the window closes and the account is there.

- Google makes an app that belongs to this one account. It has no warning screen, no end after 7 days, and it already meets Google's rules from 1 February 2027.
- InboxPilot looks in Downloads only while the window waits, for 30 minutes at most, and only at new files whose name begins with `client_secret`.
- The secret in the file stays inside InboxPilot's service. It is never sent to the page.
- A wrong file, a cancelled sign-in or a Downloads folder that cannot be read is explained in the window, and the step can be done again.
- An account that needs Google's new settings has a button **Set it up in a few clicks**. The account keeps its permissions and everything made from its mail.
- A person who saved one Google app for several accounts still connects with one click.

## 3. Why there is no single shared button

Apps such as shops or games have one Google app for all their users. For reading mail, Google asks more of such an app: a review of several weeks that is repeated every year. Without it, people see a warning, and only 100 can connect. Google's daily limit would also be shared by all users.

With an app of their own, each person has the whole limit, no warning and no one in between. A shared app stays possible later. The owner of InboxPilot would have to apply for it.

## 4. The way back

Setup already kept the version before when copying failed. New is what happens after a successful installation:

1. The version before stays on the PC.
2. The new version starts. It must open the data, answer for each of its parts and have its page open without a fault in any of its files. Accounts and resumes are counted against the copy made before the update.
3. If all of that works, the version before is removed.
4. If something fails, or nothing answers within a few minutes, setup closes the new version and puts the version before back. If the new version had already changed how the data is stored, the checked copy from before the update comes back too.
5. InboxPilot says what happened, and waits for the next version. It does not install the broken one again by itself.

A fault that the version before already had on the same PC does not count. Otherwise that person would never get the version that solves it.

The update to 0.11.0 is protected already, because its own setup does the checking.

## 5. How the way back was tested

The test runs on GitHub. Each kind of update gets a clean Windows of its own, which is thrown away afterwards. There the published version is installed, gets invented data and is then updated, four times to a version that was broken on purpose and once to the new one:

| Update | Result |
| --- | --- |
| The service does not start | Version before is back, same data |
| A page file cannot be read | Version before is back, same data |
| The page stops at its start | Version before is back, same data |
| The data is stored in another way, and one part of the page fails | Version before is back, same data |
| The new version, straight after a broken one | Stays, same data |

The test found a gap in the first build: a part of the page that failed while it was still loading was not noticed, and the broken update stayed. This is solved, and the table shows the result after it.

The test is part of every release from now on. A release whose way back does not work cannot be published.

## 6. What you can do now

- Choose **Update now** in InboxPilot.
- Open **Accounts & schedules** and look at each account card. If it says that Google needs new settings, choose **Set it up in a few clicks** before 1 February 2027.
- A school or work account can be blocked by its organization. Then keep the Google app you use now and follow the two steps shown on the account card.
