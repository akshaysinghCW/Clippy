# Setting up Clippy from scratch

This guide takes you from a fresh Mac and the project's zip file to a working app and a `.dmg` installer you can share. The zip is made with `npm run handover`.

**It takes about:**
- **30 minutes** for the app on its own (parts 1–4);
- **another 30–60 minutes** for accounts and teams with Supabase (part 5);
- **as long as each needs** for the optional extras (part 6).

**You need:**
- **A Mac with Apple Silicon** (M1 or later) and macOS 13 or later. The app is built for Apple Silicon only.
- **An internet connection.** The first install downloads about 500 MB.
- **An Anthropic API key** to use the app ([console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)). Building doesn't need one.

**Contents**

1. [Install the tools](#1-install-the-tools)
2. [Unzip the project and install its packages](#2-unzip-the-project-and-install-its-packages)
3. [Check it works](#3-check-it-works)
4. [Build the Mac app (the .dmg)](#4-build-the-mac-app-the-dmg)
5. [Accounts and teams: Supabase](#5-accounts-and-teams-supabase)
6. [Optional: email and calendars, and company sign-in](#6-optional-email-and-calendars-and-company-sign-in)
7. [If something goes wrong](#7-if-something-goes-wrong)

---

## 1. Install the tools

### Apple's command line tools

These give you Git, and the Swift compiler that builds the small computer-use helper.

1. Open **Terminal** (Applications → Utilities → Terminal).
2. Run:

   ```sh
   xcode-select --install
   ```

3. A window asks to install the command line developer tools. Press **Install**, agree to the licence, and wait for it to finish (5–15 minutes).
4. Check:

   ```sh
   xcode-select -p      # → /Library/Developer/CommandLineTools
   swift --version      # → swift-driver version … Apple Swift version 6.x …
   git --version        # → git version 2.x …
   ```

You don't need the full Xcode app. If `xcode-select --install` says the tools are already installed, go on.

### Node.js 26.11.1

The project was built and tested with **Node.js 26.11.1** (with npm 11, which comes with it). Use exactly this version.

**Either** use the installer (the simplest):
1. Download [node-v26.11.1.pkg](https://nodejs.org/dist/v26.11.1/node-v26.11.1.pkg).
2. Open it and follow the steps.

**Or** use nvm, if you already have it. The project has an `.nvmrc` file, so in the project folder (after step 2) run:

```sh
nvm install
nvm use
```

**Check**, in a new Terminal window:

```sh
node -v    # → v26.11.1
npm -v     # → 11.x
```

## 2. Unzip the project and install its packages

1. Put the zip (for example `Clippy-source-0.46.0-2026-10-14.zip`) in your Downloads folder. Then unzip it into a new folder:

   ```sh
   mkdir -p ~/Projects
   unzip ~/Downloads/Clippy-source-0.46.0-2026-10-14.zip -d ~/Projects/clippy
   cd ~/Projects/clippy
   ```

   Use your zip's exact name (type `unzip ~/Downloads/Clippy` and press Tab to complete it).

   The files are at the top of the zip, so they go straight into `~/Projects/clippy`. (Double-clicking the zip in Finder works too, and makes a folder named after the zip.) The project's Git history comes with it, in `.git`.

2. Install the project's packages, exactly as listed in `package-lock.json`:

   ```sh
   npm ci
   ```

   - **Time:** about 10 seconds to a few minutes, depending on your connection.
   - **`npm install` works too,** but it may update `package-lock.json`. `npm ci` doesn't.
   - **Warnings you can ignore:**
     - "deprecated …";
     - "8 moderate severity vulnerabilities" (in build and test tools, not in the app);
     - "New major version of npm available";
     - "4 packages have install scripts not yet covered by allowScripts" (electron-winstaller, fsevents, onnxruntime-node, protobufjs). The app doesn't need those scripts. Don't run `npm audit fix --force`.
   - **Electron:** the app's runtime, about 120 MB, is downloaded the first time it's used, not during `npm ci`.

## 3. Check it works

1. Build the computer-use helper. It needs the command line tools from step 1, and takes a few seconds:

   ```sh
   npm run build:helper     # → build-helper: built bin/cu-helper
   ```

2. Run the tests and the type check:

   ```sh
   npm test                 # → Test Files 81 passed (81), Tests 541 passed (541)
   npm run typecheck        # → no output means no errors
   ```

   - **Database rules:** the tests include every Supabase migration, run in order in a real Postgres (PGlite), with their rules checked.
   - **Without step 1:** if you skipped building the helper, one test is skipped. That's fine.
   - **A newer version:** the numbers grow as the app gains features. What matters is "passed", and no "failed".

3. Start the app in development mode:

   ```sh
   npm run dev
   ```

   - **The first time,** this downloads Electron. Then a Clippy window opens.
   - **Setup:** it asks for your Anthropic API key, then a working folder.
   - **Try it:** send "What files are here?".
   - **Stop it:** press Ctrl+C in Terminal, or quit the app (⌘Q).
   - **No `.env` yet:** without one, accounts are switched off (Settings → Account says so). Everything else works. Part 5 sets accounts up.

## 4. Build the Mac app (the .dmg)

1. If you're setting up accounts (part 5), do that first. The `.env` values are built into the app when you build it.
2. Quit any running Clippy (both `npm run dev` and an installed copy).
3. Once on this Mac, make the local signing certificate:

   ```sh
   npm run signing-cert
   ```

   It makes "Clippy Local Signing" in your login keychain (it never leaves this Mac). Every build is then signed with it, so the privacy permissions (microphone, Screen Recording, Accessibility) carry over from one build to the next. Without it, builds still work, signed ad hoc, and those permissions are asked again. The Keychain prompt for "Clippy Safe Storage" comes back once for each new build either way: the Keychain recognises an app across builds only by an Apple Team ID, which needs the Apple Developer Program.
4. Run:

   ```sh
   npm run dist
   ```

   - **Time:** about a minute. The first time, it also downloads Electron and the DMG builder (about 150 MB).
   - **The result:** `dist/Clippy-<version>-arm64.dmg`, about 280 MB.
   - **What it does:** builds the helper, builds the app, then packages it.
   - **Warnings you can ignore:** "missing optional dependencies" (other platforms' files) and "skipped macOS notarization".

5. Install it as [INSTALL.md](../INSTALL.md) describes, and give INSTALL.md to anyone you share the `.dmg` with.
   - **Unsigned:** the app isn't signed with an Apple Developer ID, so the first time it opens needs **Open Anyway** (or the one Terminal command in INSTALL.md).
   - **The Keychain prompt:** macOS asks to let Clippy use "Clippy Safe Storage". Choose **Always Allow**. It comes back once with each new build (see step 3).

**New versions:** before building one, raise `version` in `package.json` and add `release-notes/<version>.md`. A test fails without it.

## 5. Accounts and teams: Supabase

Accounts and teams need a Supabase project: sign-in, teams, shared chats and everything shared. Without one, the app works on each Mac on its own.

**Choose one way:**
- **(a) Take over an existing project.** The current owner transfers their Supabase project to you. Everyone's accounts, teams and shared chats come with it, and apps already installed keep working.
- **(b) Create your own project.** A fresh start: nobody has an account yet, and apps built for the old project won't sign in to yours.

### (a) Taking over the existing project

Supabase moves a project between **organisations**, and the person moving it must be an owner of both. So you'll work together:

1. **You:** create a free account at [supabase.com](https://supabase.com), sign in, and create an **organisation** (the dashboard offers this when you first sign in). Choose the plan you want to pay for: **Free** or **Pro**.
   - **Pro** is needed for company sign-in (part 6).
   - **Pro** also stops the project pausing after a week without use.
2. **You:** open your organisation → **Team** (or **Settings → Team**) → **Invite**, and invite the current owner's email as **Owner**.
3. **The current owner:** accepts the invitation.
4. **The current owner:** in their project, opens **Project Settings → General → Transfer project**, chooses your organisation, and confirms.
   - Supabase checks the project fits the new organisation's plan. A Free organisation can have two active projects.
   - If the button isn't there, search Supabase's docs for "Transfer project": they show where it is.
5. **You:** check the project is listed in your organisation, then remove the old owner from your organisation if you like.

**After the transfer:**
- **The same address and keys:** the project URL and publishable key don't change. Ask the old owner for the two `.env` lines (see step 7 of (b) for what they look like), or copy them from **Project Settings → Data API** and **API Keys** yourself. The keys are meant to be public, so sending them is fine. Never send or accept the secret key.
- **Database updates:** the ones already run stay run. Check which are left with the checklist at the top of [SUPABASE.md](SUPABASE.md). Running one of the earlier ones again fails with "already exists"; that means it was run.
- **Google sign-in:** the project's Google settings point at the old owner's Google Cloud project. To own that part too, follow step 11 of (b), and replace the Client ID and secret in Supabase.
- **Email sending (SMTP):** the same applies to the old owner's SMTP settings, if they set any up (step 10 of (b)).

### (b) Creating your own project, step by step

#### Step 1. Create the project

1. Go to [supabase.com](https://supabase.com) and press **Start your project**. Sign up with GitHub or with an email and password, and confirm your email.
2. Create an organisation if asked: a name (your company or your own name), type **Personal** or **Company**, plan **Free** (you can upgrade later).
3. Press **New project**:
   - **Name:** `clippy` (or anything).
   - **Database password:** press **Generate a password**. Copy it into your password manager. The app never needs it, but Supabase asks for it for some admin tasks.
   - **Region:** the one closest to you and your team.
   - Press **Create new project**, and wait about two minutes while it starts.

**The Free plan's two limits:**
- **It pauses after a week without use.** Sign-in then fails until you press **Restore project** in the dashboard. The Pro plan doesn't pause.
- **Uploads are limited to 50 MB a file.** That's too small for the `.dmg`. Step 13 shows how to share it from elsewhere.

#### Step 2. Find the project's address and public key

1. In the project's dashboard, open **Project Settings** (the gear at the bottom left).
2. **The Project URL:** under **Data API** (in some dashboards, **API**). It looks like `https://abcdefghijklmnop.supabase.co`.
3. **The publishable key:** under **API Keys**. It starts with `sb_publishable_`.
   - Some projects show **legacy API keys** instead. Then use the **anon** / **public** key, a long text starting with `eyJ`.

**Never use the secret key** (`sb_secret_…`) or the legacy **service_role** key. They bypass the database's rules. The app refuses them, and then keeps accounts off.

#### Step 3. Fill in .env

In the project folder:

```sh
cp .env.example .env
open -e .env
```

TextEdit opens it. Change the two Supabase lines to your values, and save:

```
MAIN_VITE_SUPABASE_URL=https://abcdefghijklmnop.supabase.co
MAIN_VITE_SUPABASE_ANON_KEY=sb_publishable_xxxxxxxxxxxxxxxxxxxxxxxx
```

- **Format:** no quotes and no spaces around `=`.
- **Leave the commented lines** (starting with `#`) as they are, unless you're setting up email (part 6).
- **Keep `.env` out of the zip:** it never goes into the handover zip, and isn't in Git.

#### Step 4. Create the database: run the migrations in order

The database's tables and rules are in `supabase/migrations/`, one file per feature. Run each one, **in this order**. Later files depend on earlier ones.

**How to run one:**
1. In the dashboard, open **SQL Editor** (the `>_` icon on the left) → **New query** (or the **+**).
2. In Finder, open the project's `supabase/migrations/` folder. Open the file with TextEdit (right-click → **Open With → TextEdit**). Select all (⌘A), copy (⌘C), and paste it into the query box (⌘V).

   Or, from Terminal, copy it straight to the clipboard:

   ```sh
   pbcopy < supabase/migrations/20261013000000_accounts_and_teams.sql
   ```

3. Press **Run** (or ⌘↩). It should say **Success. No rows returned**.
   - **"Potential issue detected" or "destructive operation":** Supabase sometimes asks for confirmation because a file contains `revoke` or `drop`. Press **Run this query**; the file is meant to do that.
4. Tick it off in the checklist below, and do the next one.

| # | File | What it adds | Check |
|---|---|---|---|
| 1 | `20261013000000_accounts_and_teams.sql` | Accounts, teams, members, invites, and the `releases` storage bucket | **Table Editor** lists `profiles`, `teams`, `team_members`, `team_invites`, each marked **RLS enabled**. **Storage** has a private bucket `releases`. |
| 2 | `20261014000000_projects_and_shared_chats.sql` | Projects and shared chats, with live updates | Table Editor lists `projects`, `shared_chats`, `shared_turns`. If it fails on `supabase_realtime`, check **Database → Publications** lists `supabase_realtime`. |
| 3 | `20261015000000_team_settings_and_usage.sql` | Team instructions and guardrails, team skills (a `team-skills` bucket), usage and budgets | `team_settings`, `usage_events`, `member_budgets` tables; a `team-skills` bucket |
| 4 | `20261016000000_team_connectors.sql` | Connectors the team publishes (definitions only) | `team_connectors` table |
| 5 | `20261017000000_search_shared_chats.sql` | Searching inside shared chats | **Database → Functions** lists `search_shared_chats` |
| 6 | `20261018000000_team_profiles.sql` | Team agent profiles | `team_profiles` table |
| 7 | `20261019000000_team_pages.sql` | Team Today pages | `team_pages` table |
| 8 | `20261020000000_team_tasks.sql` | Tasks for the team | `team_tasks` table |
| 9 | `20261021000000_team_workflows.sql` | Team workflows | `team_workflows` table |
| 10 | `20261022000000_team_versions.sql` | Versions of team profiles and workflows | `team_profiles` has a new `version` column (no new table) |
| 11 | `20261023000000_team_audit_log.sql` | The team's audit log | `audit_log` table |
| 12 | `20261024000000_live_shared_chats.sql` | Live shared chats | `live_sessions` table |
| 13 | `20261025000000_side_threads.sql` | Side threads, mentions and private notes | `side_threads`, `notifications` tables |
| 14 | `20261026000000_company_sign_in.sql` | Company sign-in and directory sync (only useful with part 6) | `company_domains`, `directories` tables |
| 15 | `20261027000000_problem_reports.sql` | Problem reports sent to the team | `problem_reports` table |

**Running them all is safe.** Each feature stays off until it's switched on or set up. If a later version of the project adds files, run them too, in name order. Each file's top lines say what it adds.

**Did one fail?** Read the error.
- **"already exists":** the file was run before; go on to the next one.
- **Anything else:** you probably skipped an earlier file. Run the skipped one, then this one again.

**With the Supabase CLI** (optional, instead of the SQL Editor): `supabase link --project-ref <ref>`, then `supabase db push` runs every file in order.

#### Step 5. Turn on email sign-in

**Authentication** (the person icon on the left) → **Sign In / Providers** → **Email**: make sure **Enable Email provider** is on. You can leave **Confirm email** as it is: the app's emailed links work either way.

#### Step 6. Sign-in addresses (redirect URLs)

After someone signs in in their browser, Supabase sends them back to the app. Tell it which addresses are allowed:

1. **Authentication → URL Configuration**.
2. **Site URL:** `clippy://auth-callback`, then **Save**.
3. **Redirect URLs → Add URL**, and add both of these:
   - `clippy://auth-callback` (the installed app)
   - `http://127.0.0.1:48217/auth-callback` (`npm run dev`, which can't receive `clippy://` links, so it listens on this address while you sign in)
4. **Save.**

#### Step 7. Check .env, then try signing in

1. Restart `npm run dev`. **Settings → Account** now offers sign-in.
2. Sign in with an emailed link to **your own** address, the one you signed up to Supabase with.
   - Open the link on the same Mac. The browser shows "You can close this tab", and the app says **Signed in as …**.
   - **Table Editor → profiles** now has your row.
3. Create a team: the top-bar button → **Create team**.

**Only your own address works at first:** Supabase's built-in email service only sends to members of your Supabase organisation, and only a few emails an hour. For anyone else, do step 10 (your own email sending) or step 11 (Google sign-in), or both.

#### Step 8. Build the app with your project

Run `npm run dist` (part 4). The `.dmg` now has your project's address built in. Share it with your team, with [INSTALL.md](../INSTALL.md).

#### Step 9. Invite your team

In the app: the top-bar button → **Create invite link** → **Copy**, and send it. They install the app, sign in, and open the link (or paste it into **Check invite**).

#### Step 10. Your own email sending (SMTP), so anyone can get sign-in links

Any SMTP service works. Resend, Postmark and Amazon SES have free or cheap tiers. You need a domain you own, to send from.

1. **Get SMTP details from the service:** sign up, verify your domain (the service shows DNS records to add), and note its SMTP host, port, user name and password.
2. **Enter them in Supabase:** **Authentication → Emails → SMTP Settings** → **Enable Custom SMTP**:
   - **Sender email:** for example `signin@yourdomain.com`;
   - **Sender name:** `Clippy`;
   - **Host, Port, Username, Password:** from your service (port 587 or 465);
   - **Save.**
3. **Raise the sending limit:** **Authentication → Rate Limits** controls how many emails an hour Supabase sends. Raise it if your team is larger than a few people.
4. **Test it:** sign out of the app, and sign in with a link to an address outside your Supabase organisation.

#### Step 11. Google sign-in (optional, but needs no email sending)

1. **Create a Google Cloud project:**
   - Go to [console.cloud.google.com](https://console.cloud.google.com) and sign in.
   - Use the project menu at the top → **New project** (name: `Clippy`) → **Create**, and select it.
2. **Set up the consent screen:** **APIs & Services → OAuth consent screen** (also called **Google Auth Platform**) → **Get started**.
   - **App name:** `Clippy`. **User support email:** yours.
   - **Audience:** **External** (or **Internal** if everyone is in your Google Workspace).
   - **Contact information:** your email. Agree, and **Create**.
   - **Who can sign in:** under **Audience**, while the app is in **Testing**, add each person's Google address as a **test user** (up to 100). Or press **Publish app**: sign-in only asks for name and email, which usually needs no verification by Google (it may ask you to confirm your app name and logo).
3. **Create the client:** **APIs & Services → Credentials** (or **Clients**) → **Create credentials → OAuth client ID**.
   - **Application type:** **Web application**. **Name:** `Clippy (Supabase)`.
   - **Authorised redirect URIs → Add URI:** paste the **Callback URL** that Supabase shows. Find it in Supabase under **Authentication → Sign In / Providers → Google**. It looks like `https://abcdefghijklmnop.supabase.co/auth/v1/callback`.
   - Press **Create**, and copy the **Client ID** and **Client secret**.
4. **Turn it on in Supabase:** **Authentication → Sign In / Providers → Google**:
   - turn on **Enable Sign in with Google**;
   - paste the **Client ID** and the **Client Secret**;
   - **Save.**
5. **Test it:** in the app, sign out, then **Continue with Google**.

The Google client secret stays in Supabase. It never goes into `.env` or the app.

#### Step 12. Check the checklist

Open [SUPABASE.md](SUPABASE.md). Its **Pending database updates** table is the record of which migrations were run. Mark the ones you've run as **Run**, so nobody runs them twice.

#### Step 13. Update notices (optional)

Team members see "Clippy X is available" when the `releases` bucket has a newer `latest.json` than their app. To publish a version:
1. Build the new `.dmg` (part 4).
2. Put it where your team can download it.
   - **The `releases` bucket:** if the file is under 50 MB, or you're on Pro, upload it there (**Storage → releases → Upload file**).
   - **Elsewhere:** a shared link from Google Drive, Dropbox or iCloud Drive.
3. Upload a `latest.json` to the `releases` bucket, replacing the old one:

   ```json
   { "version": "0.46.1", "url": "https://…your download link…", "notes": "What changed" }
   ```

   If the `.dmg` is in the bucket itself, use `"file": "Clippy-0.46.1-arm64.dmg"` instead of `"url"`.

## 6. Optional: email and calendars, and company sign-in

### Email and calendars (Gmail and Google Calendar, or Outlook)

This lets the agent read email, draft replies and use calendars, with each person's own account. It needs an app registration with Google, Microsoft, or both. The values go into `.env`, and the app is rebuilt.

**In short, for Google:**
1. **Enable the APIs:** in Google Cloud Console, enable the **Gmail API** and **Google Calendar API**.
2. **Set up the consent screen:** add these scopes:
   - `openid`, `email`;
   - `gmail.readonly`, `gmail.compose`;
   - `calendar.events`.
   Add your team as test users.
3. **Create the client:** an **OAuth client ID** of type **Desktop app**.
4. **Fill in `.env`:** uncomment and fill in `MAIN_VITE_GOOGLE_CLIENT_ID` and `MAIN_VITE_GOOGLE_CLIENT_SECRET`.

**For Microsoft:**
1. **Register the app:** in the Entra admin center, under App registrations, register an app.
   - **Redirect URI:** **Public client/native**, `http://127.0.0.1:48219/mail-callback`.
   - **Allow public client flows:** Yes.
2. **Add permissions:** delegated Microsoft Graph permissions `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite`, `User.Read` and `offline_access`.
3. **Fill in `.env`:** `MAIN_VITE_MICROSOFT_CLIENT_ID`, and optionally `MAIN_VITE_MICROSOFT_TENANT`.

The full click-by-click steps are in [EMAIL-CALENDAR.md](EMAIL-CALENDAR.md). Afterwards, restart `npm run dev` or rebuild with `npm run dist`. Each person then connects their own account in **Connectors → Email and calendars**.

### Company sign-in (SSO) and directory sync

These let people sign in with their company account (Okta, Microsoft Entra ID or Google Workspace). The company's directory can also add and remove team members.

**What it needs:**
- **Supabase's Pro plan,** with SAML 2.0 turned on.
- **The Supabase CLI** (`brew install supabase/tap/supabase`): you use it to add the company's identity provider to Supabase.
- **Migration 14** (`20261026000000_company_sign_in.sql`).
- **For directory sync:** the `scim` Edge Function, deployed with `supabase functions deploy scim --project-ref <ref> --no-verify-jwt`, and a token you make in the app's Team window.

Every step, for each provider, is in [SSO.md](SSO.md). Nothing for this goes into `.env`.

## 7. If something goes wrong

| What you see | What to do |
|---|---|
| `xcrun: error: invalid active developer path` | The command line tools aren't installed: `xcode-select --install`. |
| `node: command not found`, or `node -v` isn't v26.11.1 | Install Node 26.11.1 (step 1). Open a new Terminal window afterwards. |
| `npm ci` says the lock file is out of sync | Use the `package.json` and `package-lock.json` from the same zip. Don't mix files from different versions. |
| `npm ci` fails with network errors | Check your connection or proxy, then run it again. |
| `build-helper: swiftc isn't installed` | Install the command line tools. Without them the app builds, but computer use isn't available. |
| `npm run dev` window is blank | Quit it, delete the `out` folder, and run it again. |
| Settings → Account says accounts aren't set up | `.env` is missing, misnamed, or has a typo. Check it's called exactly `.env`, in the project folder, with both Supabase lines filled in. Then restart `npm run dev`, or rebuild. |
| The app says the Supabase key isn't allowed | You used the secret or service_role key. Use the publishable (or anon) key. |
| Signing in opens the browser but never comes back | Check the redirect URLs (step 6). In development, the address must be exactly `http://127.0.0.1:48217/auth-callback`. |
| The sign-in email never arrives | Supabase's built-in email only sends to your organisation's members, a few an hour. Set up SMTP (step 10), or use Google (step 11). |
| A migration fails | See "Did one fail?" in step 4. |
| `npm run dist` fails at "signing" | Quit any running Clippy, delete the `dist` folder, and try again. |
| macOS won't open the built app | That's expected for unsigned apps: see [INSTALL.md](../INSTALL.md). |
