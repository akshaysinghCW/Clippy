# Setting up Supabase for Clippy

Accounts and teams (Stage 12 onwards) use a Supabase project that you own. This is a one-time setup, done by you, the app's owner. Teammates only install the app and sign in.

**Which project the app uses:** the one in `.env` is built into the app, and that's what teammates get. Since Dec 2026 you can also point your own copy at another project without rebuilding: Settings → **Team server** → **Change…**, with the project's address and its publishable key (never the secret key). Clippy checks it, signs you out and restarts; **Use built-in** goes back. Changing the built-in project for teammates still means changing `.env` and rebuilding.

**What's stored there:** people's emails and display names, teams, members and invites. Later stages add shared chats and team settings. API keys, local chats and files are never stored there.

## Pending database updates

Run these in order, in **SQL Editor → New query** (paste the file, then **Run**), and tick each one here once it's run. Each new stage that changes the database adds a line.

| | Migration | Stage | What it adds | Status |
|---|---|---|---|---|
| [x] | `20261013000000_accounts_and_teams.sql` | 12 | Accounts, teams, members and invites | Run |
| [x] | `20261014000000_projects_and_shared_chats.sql` | 13 | Projects and shared chats | Run |
| [x] | `20261015000000_team_settings_and_usage.sql` | 14 | Team settings, guardrails, team skills, usage and budgets | Run |
| [x] | `20261016000000_team_connectors.sql` | 15 | Team connectors | Run |
| [ ] | `20261017000000_search_shared_chats.sql` | 20 | Searching inside shared chats | **Unconfirmed**: check whether it was run (if `search_shared_chats` is listed under **Database → Functions**, it was) |
| [x] | `20261018000000_team_profiles.sql` | 21 | Team agent profiles | Run |
| [ ] | `20261019000000_team_pages.sql` | 23 | Team Today pages | **Not run** |
| [ ] | `20261020000000_team_tasks.sql` | 34 | Tasks for the team (and a stricter rule for shared chats) | **Not run** |
| [ ] | `20261021000000_team_workflows.sql` | 35 | Team workflows | **Not run** |
| [ ] | `20261022000000_team_versions.sql` | 36 | Versions of team profiles and workflows | **Not run** |
| [ ] | `20261023000000_team_audit_log.sql` | 40 | The team's audit log | **Not run** |
| [ ] | `20261024000000_live_shared_chats.sql` | 42 | Live shared chats (and the team's switch for them) | **Not run** |
| [ ] | `20261025000000_side_threads.sql` | 43 | Side threads, @mentions and private notes on shared chats | **Not run** |
| [ ] | `20261026000000_company_sign_in.sql` | 44 | Company sign-in (SSO) and directory sync (SCIM); needs the Pro plan's SSO to be useful, see SSO.md | **Not run** |
| [ ] | `20261027000000_problem_reports.sql` | 46 | Problem reports sent to the team (Help → Report a problem) | **Not run** |
| [ ] | Correction of the team's usage history (`usage_events`) | 27 | A one-off fix of costs synced before Stage 27 | **Not written yet**: waiting for your decision |

Run them in this order: later ones can depend on earlier ones (for example, 20261020 changes a rule from 20261014, and 20261022 adds a column to 20261018's and 20261021's tables; 20261025 needs 20261020's team tasks).

## 1. Create the project

1. Sign in at [supabase.com](https://supabase.com) and create a new project. Pick the region closest to you and your teammates, and save the database password somewhere safe (the app doesn't need it).
2. **Plan:** the free plan is enough for a small team, with two limits worth knowing:
   - **It pauses after a week without use.** Signing in fails until you press **Restore** in the dashboard. The Pro plan doesn't pause.
   - **Uploads are limited to 50 MB per file.** That's too small for the app's `.dmg`. Step 6 shows how to link to it from elsewhere.

## 2. Create the tables and rules

1. In the dashboard, open **SQL Editor → New query**.
2. Paste the whole of `supabase/migrations/20261013000000_accounts_and_teams.sql` and press **Run**. It should say "Success. No rows returned".
3. Check the result:
   - **Table Editor** lists `profiles`, `teams`, `team_members` and `team_invites`, each marked **RLS enabled**.
   - **Storage** has a private bucket named `releases`.

Run each later migration in `supabase/migrations/` the same way, in order, as the app gains features:

- `20261014000000_projects_and_shared_chats.sql` (Stage 13): projects, shared chats, and live updates. It adds two tables to Supabase Realtime. If that line fails, check that **Database → Publications** lists `supabase_realtime`.
- `20261015000000_team_settings_and_usage.sql` (Stage 14): team instructions and guardrails, team skills (a private `team-skills` bucket), usage reports and budgets. It also removes the TRUNCATE permission that Supabase grants by default on every table so far. Row-level security doesn't cover TRUNCATE, and the app never needs it.
- `20261016000000_team_connectors.sql` (Stage 15): connectors the team publishes. It stores definitions only: what a connector is, and where it connects or what it runs. Keys, tokens and environment values stay on each person's Mac.
- `20261017000000_search_shared_chats.sql` (Stage 20): search inside the team's shared chats from the ⌘K palette. It adds two functions and no tables. Search runs with the caller's permissions, so people only find shared chats they can already read. Until you run it, the palette still finds shared chats by title.
- `20261018000000_team_profiles.sql` (Stage 21): agent profiles that owners and admins publish for the team. A profile holds a name, instructions, a model, which tools, skills and connectors are on, and test prompts. Nothing secret is in it. Until you run it, profiles work on each Mac but can't be published, and the Profiles window says so.
- `20261019000000_team_pages.sql` (Stage 23): Today page layouts that owners and admins publish. A page lists its widgets (each a name, what the agent does, how it shows its answer, and a schedule) and built-in widgets. No folders, results or chats are shared. Until you run it, the Today page works on each Mac but pages can't be published, and the page says so.
- `20261020000000_team_tasks.sql` (Stage 34): tasks for the team.
  - **Publishing:** an owner or admin publishes one of their own tasks. It runs on their Mac, with their key and budget; nobody can be made to run someone else's task.
  - **Results:** each run's chat is shared to the task's project. Only the task's audience (everyone, or chosen people), plus the team's owner and admins, can read those chats.
  - **Members:** members can subscribe to notifications, and copy a task to run themselves. Every change is kept as a version, recording who made it.
  - **Changes to shared chats:** it adds a `team_task_id` column to `shared_chats`, and replaces the shared-chat read rule and `can_read_shared_chat` so that results stay within their audience. Ordinary shared chats are unchanged.
  - **Until you run it:** tasks work on each Mac, but can't be published, and the Tasks window says so.
- `20261021000000_team_workflows.sql` (Stage 35): workflows that owners and admins publish.
  - **What's in one:** its inputs, and its steps: each a message, the profile it uses, and an optional check. Nothing secret is in it.
  - **Members:** run them with their own key, in their own folders.
  - **Before publishing:** the profiles a workflow's steps use must be published first.
  - **Until you run it:** workflows work on each Mac, but can't be published, and Agent Studio says so.
- `20261022000000_team_versions.sql` (Stage 36): which version of a profile or workflow the team has.
  - **What it adds:** a version number on each published profile and workflow, so owners and admins can publish a chosen version.
  - **Members:** they keep the version they use on their own Mac until they update, or choose to follow the latest.
  - **Until you run it:** publishing works as before, without version numbers. Everything published counts as version 1.
- `20261023000000_team_audit_log.sql` (Stage 40): the team's audit log.
  - **What's recorded:** changes to the team, made by database triggers: people joining, leaving and being removed; role changes; invites; team settings and guardrails (old and new values); what's published or removed; shared chats taken down; and budgets.
  - **Who sees it:** only the owner and admins.
  - **Can't be changed:** nobody can add, change or delete entries. Entries older than a year are removed.
  - **Until you run it:** the Team window's Activity section says it's not set up.
- `20261024000000_live_shared_chats.sql` (Stage 42): live shared chats.
  - **Hosting:** the person who shared a chat can make it live and invite team members. Their messages are queued, and run on the host's Mac with the host's key and budget.
  - **Approvals:** the host chooses who may answer the approvals they're offered. Those are only steps that read or draft.
  - **The team's switch:** it adds **Live shared chats** (off by default) to team settings. Invites and removals go in the audit log.
  - **Run it after `20261023000000_team_audit_log.sql`,** which it uses.
  - **Until you run it:** a shared chat's live bar says "not set up".
- `20261025000000_side_threads.sql` (Stage 43): side threads, @mentions and private notes on shared chats. Until you run it, shared chats say side threads aren't set up.
- `20261026000000_company_sign_in.sql` (Stage 44): company sign-in and directory sync. Setting it up (Supabase SSO, the `scim` Edge Function) is in SSO.md. Until then, sign-in works as before.
- `20261027000000_problem_reports.sql` (Stage 46): problem reports, readable by the team's owner and admins. Until you run it, reports are saved as files.

If you use the Supabase CLI, `supabase link` and then `supabase db push` do the same thing.

The rules in that file are tested: `npm test` runs them in a real Postgres (PGlite) and checks that people outside a team see nothing, and that only owners and admins can manage it.

## 3. Sign-in addresses

Open **Authentication → URL Configuration**:

- **Site URL:** `clippy://auth-callback`
- **Redirect URLs:** add both of these:
  - `clippy://auth-callback` (the installed app)
  - `http://127.0.0.1:48217/auth-callback` (only for `npm run dev`. The development copy can't receive `clippy://` links, so it listens on this address while you sign in.)

## 4. Sign-in methods

### Email links (on by default)

Under **Authentication → Sign In / Providers → Email**, keep **Email** on.

**Important:** Supabase's built-in email service only sends to members of your Supabase organisation, and only a few emails an hour. To let teammates sign in by email, either:

- **Set up your own email sending:** **Authentication → Emails → SMTP Settings**. Any SMTP service works. Resend, Postmark and Amazon SES have free or cheap tiers. Use an address on a domain you own.
- **Or have teammates sign in with Google** (below), which needs no email sending.

The emailed link opens the app (or, in development, a "You can close this tab" page). The link has to be opened on the same Mac that asked for it: that's PKCE, which stops a link from being used anywhere else.

### Google (optional)

1. In [Google Cloud Console](https://console.cloud.google.com), go to **APIs & Services → OAuth consent screen**. Choose **External**, fill in the app name (Clippy) and your email, and add your teammates' Google addresses as **Test users**, or publish the app.
2. In **APIs & Services → Credentials → Create credentials → OAuth client ID**, choose **Web application**. Under **Authorised redirect URIs**, add the callback URL that Supabase shows on its Google provider page. It looks like `https://<your-project-ref>.supabase.co/auth/v1/callback`.
3. Copy the **Client ID** and **Client secret** into Supabase's **Authentication → Sign In / Providers → Google**, and turn it on.

## 5. Connect the app to the project

1. In the dashboard, open **Project Settings → API** (or **API Keys**). Copy the **Project URL**, and the **publishable** key (`sb_publishable_…`) or the legacy **anon** key. Never use a secret key (`sb_secret_…`) or the legacy `service_role` key: they bypass row-level security, so the app refuses them, and accounts stay off.
2. In the app's folder, copy `.env.example` to `.env` and fill in both values. `.env` is in `.gitignore`, so it isn't committed.
3. Restart `npm run dev`. Settings → **Account** now offers sign-in.
4. **Packaged builds** pick up these values when you run `npm run dist`. A build made without `.env` has accounts switched off.

The anon key is designed to be public. What a signed-in person can see and do is decided by the database's row-level security, not by keeping the key secret.

## 6. Publishing an update

Team members get a "Clippy X is available" notice when the `releases` bucket has a newer `latest.json` than their app.

1. Raise `version` in `package.json`, run `npm run dist`, and test the new `.dmg`.
2. Upload the `.dmg` somewhere your teammates can download it:
   - **Under 50 MB, or on the Pro plan:** upload it to the `releases` bucket (**Storage → releases → Upload file**).
   - **Otherwise:** use a shared link from Google Drive, Dropbox or iCloud Drive that your teammates can open.
3. Create `latest.json`, then upload it to the `releases` bucket (replace the old one).

   If the `.dmg` is in the bucket:

   ```json
   { "version": "0.12.1", "file": "Clippy-0.12.1-arm64.dmg", "notes": "Shared chats" }
   ```

   If it's elsewhere (https links only):

   ```json
   { "version": "0.12.1", "url": "https://drive.google.com/…", "notes": "Shared chats" }
   ```

4. Teammates see the notice the next time the app loads their teams (after they open it or sign in). **Download** opens the file. A bucket file opens through a link that expires after 10 minutes. Installing works as described in INSTALL.md → Updating.

Only team members can read the bucket, and only you upload to it, from the dashboard.
