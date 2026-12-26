# Clippy admin guide

This guide is for a team's **owner** and **admins**. It covers:
- what each role can do, and what happens when people join and leave;
- team settings, publishing for the team, and money;
- oversight, and company sign-in;
- which database update each feature needs;
- step-by-step guides for common jobs;
- how all of this is enforced, and where its limits are.

For what each feature does from a user's point of view, see [USER-GUIDE.md](USER-GUIDE.md). For setting up Supabase, see [SETUP-FROM-SCRATCH.md](SETUP-FROM-SCRATCH.md) and [SUPABASE.md](SUPABASE.md).

**Contents**

1. [Roles](#1-roles)
2. [The permissions table](#2-the-permissions-table)
3. [People](#3-people)
4. [Team settings and guardrails](#4-team-settings-and-guardrails)
5. [Publishing for the team](#5-publishing-for-the-team)
6. [Money: usage and budgets](#6-money-usage-and-budgets)
7. [Oversight: what you can and can't see](#7-oversight-what-you-can-and-cant-see)
8. [Company sign-in (SSO) and directory sync](#8-company-sign-in-sso-and-directory-sync)
9. [Which database update each feature needs](#9-which-database-update-each-feature-needs)
10. [Step-by-step: common admin jobs](#10-step-by-step-common-admin-jobs)
11. [How it's enforced, and its limits](#11-how-its-enforced-and-its-limits)

---

## 1. Roles

Every team member has one of three roles:

| Role | Who | In short |
|---|---|---|
| **Owner** | The person who created the team. Exactly one per team. | Everything an admin can do, plus: changing roles, inviting admins, removing admins, deleting the team, company sign-in and directory sync. |
| **Admin** | Chosen by the owner | Runs the team day to day: invites members, removes members, sets team settings, guardrails and budgets, publishes things, sees usage, the activity log and problem reports. |
| **Member** | Everyone else | Uses what the team shares: shared chats, team instructions, skills, connectors, profiles, workflows, pages and tasks. Shares their own chats, makes projects, sends problem reports. |

**Every role uses its own Anthropic API key.** Nobody's key is shared or visible to anyone else, owner included.

Above the team roles is the **Supabase project owner**: whoever has access to the Supabase dashboard. They can see and change anything stored in Supabase directly (see [section 11](#11-how-its-enforced-and-its-limits)). They still never see anyone's local chats, files or keys, which aren't stored there.

## 2. The permissions table

✅ can · ❌ can't · "own" means their own items only.

### People and the team

| Action | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| See who's in the team (names, emails, roles) | ✅ | ✅ | ✅ |
| Rename the team | ✅ | ✅ | ❌ |
| Invite members (make invite links) | ✅ | ✅ | ❌ |
| Invite admins | ✅ | ❌ | ❌ |
| See and cancel pending invites | ✅ | ✅ | ❌ |
| Change someone's role (member ↔ admin) | ✅ | ❌ | ❌ |
| Remove a member | ✅ | ✅ | ❌ |
| Remove an admin | ✅ | ❌ | ❌ |
| Leave the team | ❌ (delete it instead) | ✅ | ✅ |
| Delete the team | ✅ | ❌ | ❌ |
| Transfer ownership | Not in the app: see [3.4](#34-transferring-ownership) | ❌ | ❌ |

### Team settings

| Action | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| Read team instructions and guardrails | ✅ | ✅ | ✅ |
| Change team instructions | ✅ | ✅ | ❌ |
| Change guardrails (turn off, always ask, blocked commands, files, hosts, allowed sites) | ✅ | ✅ | ❌ |
| Turn live shared chats on or off for the team | ✅ | ✅ | ❌ |

### Projects and shared chats

| Action | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| See projects | ✅ | ✅ | ✅ |
| Create a project | ✅ | ✅ | ✅ |
| Change or delete a project | ✅ (any) | ✅ (any) | own |
| Share their own chat | ✅ | ✅ | ✅ |
| Read the team's shared chats | ✅ | ✅ | ✅ |
| Read a team task's results | ✅ (all) | ✅ (all) | if in its audience |
| Update or stop sharing a shared chat | own | own | own |
| Take down someone else's shared chat | ✅ | ✅ | ❌ |
| Make their shared chat live, invite guests | own (when the team allows it) | own (when the team allows it) | own (when the team allows it) |
| Start side threads, comment, @mention, resolve | ✅ | ✅ | ✅ (on chats they can read) |
| Remove a side thread | ✅ (any) | ✅ (any) | ones they started, or on their own shared chat |
| Edit or delete a comment | own | own | own |
| Private notes | own only | own only | own only |

### Publishing

| Action | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| Use published skills, connectors, profiles, workflows, pages | ✅ | ✅ | ✅ |
| Publish, change and remove skills, connectors, profiles, workflows, Today pages | ✅ | ✅ | ❌ |
| Publish a version of a profile or workflow | ✅ | ✅ | ❌ |
| Publish their own task for the team | ✅ | ✅ | ❌ |
| Change a published team task | own | own | ❌ |
| Remove a published team task | ✅ (any) | ✅ (any) | ❌ |
| See all team tasks | ✅ | ✅ | ones in their audience |
| Subscribe to a task's results, make their own copy | ✅ | ✅ | ✅ (tasks they can see) |

### Money

| Action | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| See their own usage | ✅ | ✅ | ✅ |
| See everyone's usage | ✅ | ✅ | ❌ |
| See their own budget | ✅ | ✅ | ✅ |
| Set, change or remove anyone's budget | ✅ | ✅ (including the owner's and their own) | ❌ |

### Oversight

| Action | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| Read the activity (audit) log | ✅ | ✅ | ❌ |
| Change or delete activity entries | ❌ | ❌ | ❌ |
| Send a problem report | ✅ | ✅ | ✅ |
| Read the team's problem reports | ✅ | ✅ | their own only |
| Mark or remove problem reports | ✅ | ✅ | ❌ |
| Rewrite a problem report | ❌ | ❌ | ❌ |
| Read someone's local (unshared) chats, files, memory, API key | ❌ | ❌ | ❌ |
| Read someone's private notes or notifications | ❌ | ❌ | ❌ |

### Company sign-in and directory sync

| Action | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| See linked company domains | ✅ | ✅ | ✅ |
| Link or unlink a company domain | ✅ | ❌ | ❌ |
| See the directory's status and who it assigned | ✅ | ✅ | ❌ |
| Connect a directory, replace its token, turn it on or off, disconnect | ✅ | ❌ | ❌ |

## 3. People

### 3.1 Inviting

1. Open the Team window: the team icon (two people) in the toolbar; point at it to see the team's name.
2. **Create invite link**: choose **member** (or **admin**, if you're the owner) and how many people it's for, up to 50. Then **Copy**.
3. Send the link (`clippy://join?code=…`) by any means.
4. **What they do:** install the app (INSTALL.md), sign in, then open the link, or paste it into **Check invite**. They see "Join <team> as a member?" and press **Join**.

**About invite links:**
- **Expiry:** links expire after **7 days**, and stop working once used as many times as allowed.
- **Pending invites** are listed under the members, each with **Cancel**.
- **Without email sending:** someone who can't receive Supabase's sign-in emails should use **Continue with Google** (see SETUP-FROM-SCRATCH.md part 5, steps 10–11).

### 3.2 Changing roles

Only the **owner** can change roles: the Team window → the person → **Admin** or **Member**. The owner's own role can't be changed this way (see [3.4](#34-transferring-ownership)). Role changes are recorded in the activity log.

### 3.3 Removing someone, and what happens when someone leaves

**Who can remove whom:**
- the **owner** removes anyone;
- an **admin** removes members, but not other admins or the owner;
- anyone but the owner can **Leave**.

Removing asks for confirmation.

**What happens at once, in the database:**

| Their… | What happens |
|---|---|
| **Membership** | Gone. They no longer see anything of the team: members, settings, shared chats, projects, published items. |
| **Shared chats** | Removed from the team, including their team tasks' results. This also removes those chats' side threads, live sessions and others' private notes on them. Their own copies on their Mac are untouched. |
| **Published team tasks** | Removed from the team. The tasks keep running on their Mac as their own, unpublished. |
| **Skills, connectors, profiles, workflows and Today pages they published** | **Stay** with the team, unchanged. They belong to the team, not the person; the activity log records who published them. Remove them yourself if you want them gone. |
| **Comments in side threads on others' chats** | Stay. |
| **Live chats they were a guest in** | They're removed from them. |
| **Usage history** | Stays, so owners and admins can still see what they spent. |
| **Budget** | The setting stays in the database but no longer applies. Remove it if you like. |
| **Activity log entries** | Stay (for a year). The log records the removal. |
| **Pending invites they made** | Stay valid until they expire or you cancel them. Cancel them if you'd rather they didn't. |

**What happens on their Mac:**
- **Gone:** the team's instructions, guardrails, skills, profiles, workflows and budget stop applying.
- **Kept:**
  - their own chats, files, memory and settings;
  - copies they made of team tasks;
  - connectors they added from the team, with their own keys.
- **Signed in:** their account stays, and they can still be in other teams.

**What you can't take back:** whatever they already read or copied while they were a member, such as shared chats, or skills downloaded to their Mac. Removing someone stops access from now on.

### 3.4 Transferring ownership

**There's no button for this, in the app or in the database's functions.** The owner's role can't be changed by anyone through the app. To hand a team to someone else, choose one of these:

1. **Make them an admin.** Admins can do almost everything day to day (see [the table](#2-the-permissions-table)). Only what's left in the owner column needs the owner.
2. **Ask the Supabase project owner to transfer it in the database.** In the dashboard's **SQL Editor**, run the block below, with the team's name and the two people's emails filled in.
   - **The new owner** must already be in the team.
   - **The old owner** becomes an admin.
   - **Checks:** the block refuses to run if the team name matches more than one team, an email matches more than one account (or none), or the people aren't in the right roles.
   - **The record:** the change appears in the activity log as two role changes.

<!-- transfer-sql: start -->
```sql
-- Transfer a team's ownership. Fill in the three values, then Run.
do $$
declare
  team_name text := 'My team';                -- the team's name
  old_email text := 'current.owner@example.com';
  new_email text := 'new.owner@example.com';
  t uuid;
  old_owner uuid;
  new_owner uuid;
begin
  if (select count(*) from public.teams where name = team_name) <> 1 then
    raise exception 'No team, or more than one team, is called %.', team_name;
  end if;
  select id into t from public.teams where name = team_name;
  if (select count(*) from public.profiles where lower(email) = lower(old_email)) <> 1
     or (select count(*) from public.profiles where lower(email) = lower(new_email)) <> 1 then
    raise exception 'Each email must belong to exactly one account.';
  end if;
  select id into old_owner from public.profiles where lower(email) = lower(old_email);
  select id into new_owner from public.profiles where lower(email) = lower(new_email);
  if not exists (select 1 from public.team_members where team_id = t and user_id = old_owner and role = 'owner') then
    raise exception '% isn''t this team''s owner.', old_email;
  end if;
  if not exists (select 1 from public.team_members where team_id = t and user_id = new_owner and role in ('admin', 'member')) then
    raise exception '% must already be in the team.', new_email;
  end if;
  update public.team_members set role = 'admin' where team_id = t and user_id = old_owner;
  update public.team_members set role = 'owner' where team_id = t and user_id = new_owner;
end $$;
```
<!-- transfer-sql: end -->

The SQL Editor runs as the database's administrator, which is why this works there and nowhere else. A test (`tests/ownershipTransfer.test.ts`) runs this exact block against the real migrations.

**Linked domains and directory sync** belong to the team, not to the person: they keep working after a transfer. The new owner manages them.

### 3.5 Deleting the team

Only the **owner** can, from the Team window → **Delete this team** (with a confirmation). It deletes, for everyone and for good:
- the team and its members;
- its settings, projects, shared chats and published items;
- its usage records, budgets, activity log, problem reports, company domains and directory.

Each person's local chats and files are untouched.

## 4. Team settings and guardrails

Open the Team window → **Team settings**. Owners and admins can change them; members see them read-only. Every save is recorded in the activity log, with the old and new values. Members' apps pick up changes when they next reload the team's data: at start or sign-in, about once an hour, or when a shared chat or team task changes. It isn't instant.

### Team instructions

Text added to the start of every new chat for everyone in the team, up to 8,000 characters. For example: "Write in British English. Never email clients directly."
- **Where it applies:** chats started after the change; open chats keep what they started with.
- **Projects:** add their own instructions on top.

### Live shared chats (a switch)

Off by default. When on, a person who shared a chat can make it live, and invite teammates to send messages into it. These run on the host's Mac, with the host's key and budget.
- **Turning it off** stops new messages from guests at once, even in live chats already running.
- **Needs** the Stage 42 database update.

### Guardrails

Guardrails are rules for everyone's agent. They only add restrictions: they never loosen the working-folder fence, the sandbox or approvals.

**Turn off** (the tool can't be used at all) and **Always ask before** (the tool always waits for approval, even with approvals off or "always allow" chosen) each offer these tools:

| Tool | What it controls |
|---|---|
| **Read** | Reading files in the working folder |
| **Write** | Creating files |
| **Edit** | Changing existing files |
| **Glob** | Listing files by name pattern |
| **Grep** | Searching inside files |
| **Bash** | Shell commands (Terminal) |
| **Skill** | Using skills |
| **Connectors** | Every connector (MCP) tool. Also the **data tools** in chats, and connectors used by watchers and imports. Connector settings show "Your team has turned connectors off". |
| **Web** | Web search and reading web pages |
| **Computer** | Computer use (the agent seeing the screen and using other apps) |
| **Email** | All the built-in email and calendar tools |
| **Email changes** | The email and calendar tools that draft, send or change the calendar. With this off, email is read-only. |

**Text rules:**

| Rule | What it does |
|---|---|
| **Blocked command words** | Shell commands containing any of these words are refused, matched as whole words, ignoring case. Examples: `curl`, `git push`, `rm -rf`. |
| **Off-limits files** | File patterns, inside the working folder, that the agent can't read or change. Examples: `*.env`, `secrets/`, `**/*.pem`. |
| **Blocked hosts (commands and web tools)** | Sites shell commands, web tools, imports and remote connectors can't reach, even if the person allows network access. Examples: `example.com`, `*.internal`. A blocked site also blocks its subdomains. |
| **Web tools may only use** | If you list sites here, web search is limited to them, and other pages are refused. Empty means any site that isn't blocked. |

Up to 100 entries a list. When a guardrail stops something, the agent's step says **Refused by your team's rules (<team>): …**, and the agent explains it to the person.

**Where guardrails apply:**
- every chat, scheduled task, workflow and watcher run, in every member's app, including yours;
- the agent's helpers;
- the Today page's widgets (they're tasks).

**Limits worth knowing:**
- **They guide the agent; they aren't a wall.** A determined agent could reach a blocked host through a script rather than with `curl`, for example. The hard limit on the network is the sandbox: no network unless the person allows it.
- **They're applied by each person's app.** See [section 11](#11-how-its-enforced-and-its-limits).

## 5. Publishing for the team

Owners and admins can publish things they've made, so everyone in the team gets them.

**What's published:**
- **Definitions only:** never anyone's keys, chats or files.
- **The record:** each publish, change and removal is recorded in the activity log.
- **Before the database update:** the window says "Not set up" until its update is run.

| What | Where you publish it | What members get | How changes reach members | How to remove it |
|---|---|---|---|---|
| **Skills** | Team settings → **Team skills** → choose one → **Publish to the team…** | It downloads to their Mac, checked against its fingerprint, and is always on, under **From <team>** | **Publish** it again: their copy updates the next time their app loads the team | **Stop publishing**: it's removed from their Mac |
| **Connectors** | Connectors → the connector → **Publish to team…** | It's listed under **From <team>**. They press **Add…** and add their own key or sign-in; a local program needs their OK | Change it: their copy **turns off** until they press **Review change…** and accept | **Unpublish**. Copies they added stay as their own. |
| **Profiles** (with helpers) | Agent Studio → the profile → **Publish to team** | Listed as **Your team's**. They use it, run its tests, or **Make a copy to change** | **Publish changes**, or publish a chosen **version** (Versions tab). They keep the version they use until **Update to version N**, unless they tick **Always use the latest** | **Unpublish** |
| **Workflows** | Agent Studio → Workflows → **Publish to <team>…** (the profiles its steps use must be published first) | They run it with their own key, in their own folders, or make their own copy | The same as profiles, with versions | **Unpublish** |
| **Today pages** | Today → **Publish this page to the team…** | **Add to my page…**: they choose a folder and get the same widgets, as read-only tasks | Publish again; they add it again to update | Unpublish |
| **Team tasks** | Tasks → a task of **yours** → **Publish to <team>…**: choose a project and the audience (**everyone**, or **chosen people**) | It runs on **your** Mac, with your key and budget. Each run's chat is shared to the project, for the audience only. Members see results on Today (**From your team**), can **Notify me of new results**, or **Make my own copy…** | Edit and save: every change is a version, with who made it and when. Members see the changes. | **Stop publishing**: removes it and its shared results. It keeps running on your Mac. Owners and admins can also remove anyone's. |

Nobody can be made to run someone else's task: a team task always runs on its publisher's Mac.

## 6. Money: usage and budgets

**Each person pays for their own usage**, through their own Anthropic API key and account. The team's budgets are a spending guide on top of that.

### Seeing usage

**Settings → Usage…** shows:
- **This month:** total spending, by day and by chat.
- **By model this month:** spending per model (Opus, Sonnet, Haiku…), including helpers' models. This part is **per Mac**: it covers the person's own usage only.
- **Everyone in <team>** (owners and admins only): each person's spending this month, and their budget.

**Where the numbers come from:**
- **Each person's app** reports the cost of each run to the team, as Anthropic's API reports it.
- **Counted once:** a run reported twice counts once.
- **While offline,** reports are sent later.
- **The team table** shows totals per person, not per model; per-model figures stay on each Mac.

**Cost per model:** the app shows what Anthropic charges for each run. To lower costs, give people **profiles** on cheaper models (Haiku 5.5, Sonnet 5.5) for routine work. An **experiment** (Agent Studio) shows a profile's cost and quality on two models side by side.

### Budgets

In the **Everyone in <team>** table, type a monthly amount in US dollars next to a person, and press **Save**. Leave it empty and **Save** to remove the budget.
- **Who:** anyone in the team, including yourself and the owner.
- **Amounts:** from $0.01 to $100,000 a month.

**What happens:**

| Spending this month | What the person sees |
|---|---|
| Under 80% of the budget | Nothing |
| 80% or more | A warning banner: they're close to their budget |
| 100% or more | **New messages are refused**, with the budget explanation. So are scheduled task runs, which History lists as skipped, and Data Studio's questions. A run already going finishes. |

**The month** is the calendar month, in the Mac's local time. Budgets start again on the 1st.

**Raising or removing a budget** lets them carry on once their app reloads the team's data. That happens:
- when the app starts, or they sign in;
- about once an hour, when their sign-in refreshes;
- whenever a shared chat or team task in the team changes.

To make it immediate, ask them to quit and reopen the app.

**For a hard cap on spending,** also set a monthly limit on the Anthropic account behind the key, in the Anthropic Console. That's enforced by Anthropic, whatever any app does.

## 7. Oversight: what you can and can't see

### What you can see

| What | Who | Where |
|---|---|---|
| **Shared chats** (everything in them: messages, steps, answers) | Everyone in the team; a team task's results only its audience, plus owners and admins | The chat list's **Shared in <team>** |
| **Side threads** on shared chats | Everyone who can read the chat | Under each message |
| **Everyone's usage and budgets** | Owners and admins | Settings → Usage… |
| **The activity log** | Owners and admins | Team window → **Activity** |
| **Problem reports** | Owners and admins (and each sender, their own) | Team window → **Reports** |
| **Who the directory assigned** | Owners and admins | Team window → **Company sign-in** |
| **Live chats** | Only their host and invited guests (not admins, unless invited) | In the shared chat |

### What you can't see

Nobody in the team can see these, owner included:
- **Anyone's chats that they haven't shared.** Chats live on each person's Mac, and only shared chats are uploaded.
- **Anyone's files, working folders, memory or settings.**
- **Anyone's API key, connector keys, email account or email.**
- **Private notes** on shared chats: only their author can read them.
- **Someone else's mentions and notifications.**
- **The content of their runs,** beyond the cost the app reports.

### The activity (audit) log

It records changes to the team:
- **People:** joining, leaving, removal and role changes; invites made, used and cancelled.
- **Settings:** team settings and guardrails, with the old and new values.
- **Publishing:** everything published, changed or removed (skills, connectors, profiles, workflows, pages, tasks).
- **Shared chats:** ones taken down by someone else.
- **Money:** budgets set and removed.
- **Live chats:** invites and removals.
- **Company sign-in:** company domains linked and unlinked, company sign-ins, and sign-ins refused because the directory hadn't assigned the person.
- **Directory sync:** the directory connected, its token replaced, it turned on and off and disconnected, and people it added and removed.

**How it works:**
- **What each entry shows:** who did it, what and when.
- **Using it:** filter by person or kind, **Show the change** to see old and new values side by side, and **Export CSV**.
- **Who writes it:** only the database itself, through triggers, as changes happen. Nobody can add, change or delete an entry: not members, admins or the owner, and not through the app.
- **How long it's kept:** a year. Older entries are removed as new ones are written.
- **When it's lost:** deleting the team deletes its log.
- **What's not in it:** the content of chats and runs.

### Problem reports

Members send these with **Help → Report a Problem…**. Each one has:
- what happened and what they expected;
- a diagnostics summary: app and macOS version, which features are on, recent errors;
- optionally a screenshot of their window, and the app's recent log.

**What's removed first:** keys, tokens and passwords are taken out, on their Mac, before it's sent. The sender sees and can edit everything first.

**What to keep in mind:**
- **Screenshots can show what was on screen,** which may include a chat. Treat reports as private.
- **Handling them:** **Mark seen**, **Mark done**, **Remove**. Nobody can edit a report's content.
- **A limit:** each person can send 20 a day.

## 8. Company sign-in (SSO) and directory sync

Setting these up is in [SSO.md](SSO.md). Here's who controls what, and how they change access.

### Who controls them

1. **The Supabase project owner** decides which companies can sign in at all. They add each company's identity provider and email domain to Supabase, with the Supabase CLI. Nobody can do this from the app.
2. **The team's owner** links one of those domains to the team, in Team → **Company sign-in** → **Link domain**.
   - **Set up first:** only domains set up in step 1 can be linked.
   - **One team each:** each domain can belong to one team only, so another team can't claim your domain.
3. **The team's owner** connects the **directory** (Okta or Entra ID), and gets its token. Admins can see the status and who was assigned, but not change anything.

### How they change access

- **Signing in:** anyone who types an email on a linked domain is sent to their company's sign-in page, instead of getting an email link.
- **Joining:** someone who signs in through their company joins the team as a **member**. With a directory connected, only people the directory assigned join; others are refused and the refusal is logged.
- **Directory changes take effect within minutes**, as the directory syncs:
  - **Assigned in the directory:** they join the team as a member, now, or when they first sign in.
  - **Unassigned, deactivated or deleted:** **every account with that email** is removed from the team, with the effects in [3.3](#33-removing-someone-and-what-happens-when-someone-leaves).
  - **The team's owner is never removed** by the directory. It's logged instead.
  - **Roles:** groups from the directory are kept, but don't change roles. Make admins by hand.
- **A company sign-in is a separate account** from an email-link or Google account with the same email (Supabase keeps them apart).
  - **Moving over:** after switching to company sign-in, remove people's old accounts from the team if you want everyone to use company sign-in.
  - **Leaving:** directory deactivation removes both accounts.
- **Turning off or disconnecting** the directory stops changes from it; nobody is removed. **Unlinking** a domain stops company sign-in from adding people; nobody is removed.
- **The token:** shown once when made. The database keeps only its fingerprint. **Replace token…** stops the old one at once.

**Note:** linking a domain sends that domain's people to company sign-in, but it doesn't remove anyone, or stop an existing email-link account from working. To require company sign-in, remove the other accounts, or let the directory remove people who leave.

## 9. Which database update each feature needs

Each team feature needs its Supabase migration to have been run (see the checklist at the top of [SUPABASE.md](SUPABASE.md)). Until then, the app says "Not set up" for that feature, and everything else works.

| Feature | Migration (run in this order) |
|---|---|
| Sign-in, teams, members, roles, invites, update notices | `20261013000000_accounts_and_teams.sql` |
| Projects, shared chats | `20261014000000_projects_and_shared_chats.sql` |
| Team instructions, guardrails, team skills, usage, budgets | `20261015000000_team_settings_and_usage.sql` |
| Team connectors | `20261016000000_team_connectors.sql` |
| Searching inside shared chats (⌘K) | `20261017000000_search_shared_chats.sql` |
| Team profiles | `20261018000000_team_profiles.sql` |
| Team Today pages | `20261019000000_team_pages.sql` |
| Team tasks, and task results only for their audience | `20261020000000_team_tasks.sql` |
| Team workflows | `20261021000000_team_workflows.sql` |
| Versions of team profiles and workflows | `20261022000000_team_versions.sql` |
| The activity (audit) log | `20261023000000_team_audit_log.sql` |
| Live shared chats (and its team switch) | `20261024000000_live_shared_chats.sql` |
| Side threads, @mentions, private notes | `20261025000000_side_threads.sql` |
| Company sign-in, directory sync | `20261026000000_company_sign_in.sql` (plus the setup in SSO.md) |
| Problem reports to the team | `20261027000000_problem_reports.sql` (without it, reports are saved as files) |

**About the order:**
- **Activity entries:** the activity log starts recording from when its migration (20261023) is run. Changes before that aren't in it, and features from later migrations log into it.
- **Some files depend on earlier ones:**
  - 20261020 changes a rule from 20261014;
  - 20261022 adds a column to 20261018's and 20261021's tables;
  - 20261024 uses the audit log;
  - 20261025 needs 20261020.

## 10. Step-by-step: common admin jobs

### Add a teammate

1. **Check they can sign in:** either Supabase sends sign-in emails to anyone (SMTP set up), or Google sign-in is on. See SETUP-FROM-SCRATCH.md part 5, steps 10–11.
2. **Make an invite:** Team window → **Create invite link** → for **1** person, role **member** → **Copy**.
3. **Send them:** the `.dmg`, [INSTALL.md](../INSTALL.md), and the invite link.
4. **What they do:**
   - install the app;
   - enter **their own** Anthropic API key;
   - sign in;
   - open the invite link and press **Join**.
5. **Check:** they're listed in the Team window, and the activity log says they joined.
6. **Optionally:** set their budget, and make them an admin (owner only).

### Make someone an admin

The **owner**: in the Team window, next to their name → **Admin**. To undo it, choose **Member**.

### Remove someone (offboarding)

1. **Remove them:** Team window → their name → **Remove** → confirm. Admins can remove members; only the owner can remove admins.
2. **Check what they published:** skills, connectors, profiles, workflows and pages stay. Review them, and unpublish or take over anything you don't want.
3. **Cancel any invite links** still pending that they may have seen.
4. **Remove their budget** (optional; it no longer applies).
5. **With company sign-in:** deactivate them in your directory. That removes every account with their email. Also check they don't have an older email-link account still in the team.
6. **Check:** the activity log shows the removal.

What happens to their things: [3.3](#33-removing-someone-and-what-happens-when-someone-leaves).

### Set a budget

1. Settings → **Usage…** → **Everyone in <team>**.
2. Type the monthly amount next to the person, in dollars (for example `50`), and press **Save**.
3. They get a warning at 80% and are stopped at 100%, until the 1st of next month or until you raise it.

To remove it: empty the box, then **Save**.

### Lock down a feature for everyone

Team window → **Team settings** → **Guardrails** → **Turn off**, then tick what to lock and **Save team settings**:

| To lock down… | Tick |
|---|---|
| Computer use | **Computer** |
| The web | **Web**. Or allow only some sites: list them under **Web tools may only use**. |
| Email entirely | **Email** |
| Email, but allow reading | **Email changes** |
| Connectors, and the data tools in chats | **Connectors** |
| Shell commands | **Bash**. Or block particular commands under **Blocked command words**. |
| Changing files | **Write** and **Edit**. Or tick them under **Always ask before**, to keep them but always with approval. |

**When it applies:** in everyone's app, once it reloads the team's data:
- when it starts, or they sign in;
- about once an hour;
- whenever a shared chat or team task in the team changes.

It isn't instant. For something urgent, ask people to quit and reopen the app. A refused step shows "Refused by your team's rules (<team>)".

### Keep certain files away from the agent

**Off-limits files**: add patterns such as `*.env`, `secrets/`, `*.pem`, and **Save**.

### Turn on live shared chats

1. Run `20261024000000_live_shared_chats.sql` if it isn't run yet.
2. Team settings → **Live shared chats** → turn it on, and **Save**.

Turning it off stops guests' messages at once.

### Publish a skill for everyone

1. Install and test the skill on your own Mac (Skills).
2. Team window → Team settings → **Team skills** → choose it → **Publish to the team…** → confirm.

Members get it automatically, always on. To update it, publish it again; to remove it, **Stop publishing**.

### Publish a profile, and roll out a new version carefully

1. Agent Studio → the profile → **Publish to team**.
2. Later, change it, and check it with **Run an experiment**. Compare it with the old version's experiment.
3. In the **Versions** tab, publish the new version.

Members keep their version until they press **Update to version N**, unless they chose **Always use the latest**.

### Share a task's results with chosen people only

1. Tasks → your task → **Publish to <team>…**.
2. Choose the project and **Chosen people**, and tick them.

People left out don't see the task or its results. Owners and admins always do.

### Take down a shared chat

Open it from **Shared in <team>** → **Remove from team** → confirm. It's logged as taken down. The owner's own copy is untouched.

### Review activity

Team window → **Activity** → **Show activity**. Filter by person or kind. **Show the change** shows old and new values; **Export CSV** saves it.

### Handle a problem report

1. Team window → **Reports** → **Show reports** → open one.
2. Read it, look at the screenshot, and open **Diagnostics** and **Log**.
3. **Mark seen**, or **Mark done** once fixed. **Remove** it when you no longer need it.

### Set up company sign-in for a company

1. The Supabase project owner follows [SSO.md](SSO.md) steps 1–3.
2. The team's owner: Team → **Company sign-in** → type the domain → **Link domain**.
3. Optionally, directory sync: the project owner deploys the function (SSO.md step 5). The team's owner presses **Connect a directory…**, copies the token, and sets up Okta or Entra ID with it.

### Rotate the directory's token

Team → **Company sign-in** → **Replace token…** → confirm. Copy the new token into your directory's provisioning settings right away; the old one has stopped working.

### Delete the team

The owner: Team window → **Delete this team** → confirm. This can't be undone (see [3.5](#35-deleting-the-team)).

## 11. How it's enforced, and its limits

### Where the rules live

Everything shared lives in the team's Supabase database: members, settings, shared chats, published items, usage, budgets, the activity log and reports.

**The database decides what each person may do, not the app.** Every request from anyone's app arrives at the database signed in as that person. Supabase's **row-level security** then applies the rules in the migration files to every single row:

- **Reading:** a row is only returned to someone the rules allow. For a shared chat, that's "the person is a member of its team" (and, for a task's results, "in its audience, or an owner or admin"). Rows someone isn't allowed to see are simply invisible to them: they can't be fetched, searched or counted.
- **Changing:** a change is only accepted if the rules allow it. For example, "only an owner or admin of this team can change its settings, and must record themselves as the person who did". Anything else is rejected, whatever the app sent.
- **Sensitive actions go through functions** that check the caller's role inside the database before doing anything. These include inviting, changing roles, removing people, deleting the team, linking a domain, connecting a directory, and starting side threads. For example, the function that changes roles first checks "is the caller this team's owner?", then "is the target not the owner?".
- **Some columns can't be changed at all.** A problem report's text, an activity entry, and a published item's team can't be changed by anyone through the API: the permissions only allow changing named columns, such as a report's status.
- **The activity log is written by triggers,** small pieces of code inside the database that run on every change, whoever made it. The log has no write permission for anyone.
- **Keys and service accounts:**
  - The app only ever has the **publishable key**, which can do nothing beyond what a signed-in person's rules allow. It refuses to start with the all-powerful secret key.
  - The directory-sync functions can only be run by Supabase's server role, which exists only on Supabase's servers.
- **Tests:** every one of these rules is tested. `npm test` runs all the migrations in a real Postgres database (PGlite), and checks, for each feature, that:
  - members can't do admin things, and admins can't do owner things;
  - outsiders see nothing;
  - nobody can rewrite what they mustn't.

**So nobody can get around these rules from their own copy of the app.** That holds even if they change its code, or talk to Supabase directly with the publishable key and their own sign-in. A member can't:
- make themselves an admin, see another team, or read unshared chats (they're never uploaded);
- read private notes or others' notifications;
- change team settings, budgets or published items;
- remove people, rewrite reports, or touch the activity log.

### What's enforced by each person's app instead

Some rules act on what happens **on a person's own Mac**, with their own API key. The database can't see or control that, so it's each person's copy of Clippy that applies them:

| Rule | Applied by | So… |
|---|---|---|
| **Guardrails** (tools turned off, always ask, blocked commands, off-limits files, blocked and allowed sites) | The person's app, when their agent runs | A person who changes or replaces their own app could run their agent without them, on their own Mac and key. They still can't change the team's guardrails for anyone else. |
| **Team instructions** | The person's app, at the start of a chat | The same |
| **Budgets** (stopping new messages) | The person's app, which compares its own record of spending with the budget | A changed app could ignore the budget. Their spending is on **their own** Anthropic key, so the hard cap is the limit on that account (set in the Anthropic Console). |
| **Usage figures** in the team table | Reported by each person's app | A changed app could report wrongly. Anthropic's Console has the true figures for each key. |
| **Which approvals live-chat guests are offered** | The host's app | It only affects the host's own Mac, and guests can only answer what the host's app offers |
| **Sending a linked domain's people to company sign-in** | The person's app | Use the directory, and remove old accounts, to control membership itself (section 8) |
| **"Always use the latest" version, auto-installing team skills** | The person's app | These are conveniences, not controls |

In short:
- **Who's in the team, who can see what, and who can change the team** are enforced by the database, and can't be got around.
- **What someone's agent does on their own Mac** follows the team's rules through their app. That's the right protection against mistakes and accidents. Against someone deliberately running a modified app, it isn't a wall, and nothing on someone else's Mac can be.

For real limits on the agent's reach, rely on these:
- **The sandbox:** the network is off for commands unless the person allows it.
- **The working-folder fence.**
- **Each person's Anthropic account limits.**

### The Supabase project owner

Whoever can sign in to the Supabase dashboard can see and change everything stored in the database directly, outside these rules: shared chats, reports, the activity log, all teams. That's how the ownership transfer in [3.4](#34-transferring-ownership) works.
- **Keep it small:** only trusted people should have dashboard access, and it should be protected with two-factor sign-in (Supabase account settings).
- **What's never there:** even they never see anyone's unshared chats, files, memory or keys, which never leave each person's Mac.
