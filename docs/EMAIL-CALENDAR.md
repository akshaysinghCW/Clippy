# Setting up email and calendars

Clippy can connect to Gmail and Google Calendar, or to Outlook mail and calendar (Microsoft 365 and Outlook.com). Until a build has the app registrations below, Connectors → **Email and calendars** says "Not set up" and nothing in this feature runs.

How it signs in:
- **Your browser, with PKCE:** Google's and Microsoft's own sign-in for desktop apps (OAuth 2.0 with PKCE). The browser comes back to a listener on this Mac at `http://127.0.0.1:48219/mail-callback`. The listener runs only while a sign-in is waiting.
- **No secret service:** no third-party OAuth service, and no secret key, is built into the app.
- **Tokens stay on the Mac:** each person's tokens are encrypted with their Keychain (`mail-account.json` in the app's data folder) and never leave their Mac. Mail is fetched straight from Google or Microsoft.

You need one registration per provider. Set up either one, or both.

## Google (Gmail and Google Calendar)

1. **Create a project and turn on the APIs:**
   - Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (or pick one).
   - Under **APIs & Services → Library**, enable the **Gmail API** and the **Google Calendar API**.
2. **Set up the consent screen:** go to **APIs & Services → OAuth consent screen** (also called "Google Auth Platform").
   - **User type:** **External**, unless everyone is in your Google Workspace, in which case choose **Internal**.
   - **Details:** give the app name (Clippy), your support email and a developer contact.
   - **Scopes:** add these.
     - `openid`, `email`
     - `https://www.googleapis.com/auth/gmail.readonly`
     - `https://www.googleapis.com/auth/gmail.compose` (drafts and sending)
     - `https://www.googleapis.com/auth/calendar.events`
   - **Test users:** while the app is in **Testing**, add each person's Google address under **Test users**. Up to 100 are allowed. Gmail scopes are "restricted", so publishing the app for everyone needs Google's verification. Testing mode is fine for a small team.
3. **Create the client:**
   - Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**.
   - Choose application type **Desktop app**.
   - Copy the **Client ID** and **Client secret**.
   - Google says a desktop client's "secret" isn't secret: it ships inside the app. That's expected. The PKCE code is what protects the sign-in.
   - Desktop clients accept any `http://127.0.0.1` port, so there's no redirect address to add.

In `.env`:

```
MAIN_VITE_GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
MAIN_VITE_GOOGLE_CLIENT_SECRET=GOCSPX-...
```

Note: in Testing mode, Google ends sign-ins after 7 days. When that happens, Connectors says to sign in again.

## Microsoft (Outlook mail and calendar)

1. **Register the app:**
   - Go to [Microsoft Entra admin center](https://entra.microsoft.com/) → **Identity → Applications → App registrations → New registration**.
   - **Name:** Clippy.
   - **Supported account types:**
     - for work and school accounts and personal Outlook.com accounts, choose **Accounts in any organizational directory and personal Microsoft accounts**;
     - for your organisation only, choose **Single tenant**.
   - **Redirect URI:** platform **Public client/native (mobile & desktop)**, address `http://127.0.0.1:48219/mail-callback`.
2. **Allow public client flows:** under **Authentication**, set **Allow public client flows** to **Yes**. No client secret is used.
3. **Add permissions:** under **API permissions → Add a permission → Microsoft Graph → Delegated permissions**, add these.
   - `openid`, `email`, `offline_access`, `User.Read`
   - `Mail.ReadWrite` (reading and drafts), `Mail.Send`
   - `Calendars.ReadWrite`
   - Some organisations need an admin to grant consent. If so, use **Grant admin consent**.
4. **Copy the IDs:** from **Overview**, copy the **Application (client) ID**. For a single-tenant app, also copy the **Directory (tenant) ID**.

In `.env`:

```
MAIN_VITE_MICROSOFT_CLIENT_ID=00000000-0000-0000-0000-000000000000
# Optional: your tenant id for a single-tenant app ("common" is the default).
MAIN_VITE_MICROSOFT_TENANT=common
```

## After changing `.env`

Restart `npm run dev`, or rebuild with `npm run dist`. The values are built into the app.

To connect, open **Connectors → Email and calendars**, press **Connect…** and sign in in the browser. One account is connected at a time.

## What the agent may do

You choose the level in Connectors:

| Level | The agent can |
|---|---|
| Read only | search and read email, and whole conversations; list events; find free time |
| Read and draft (default) | also save drafts in your drafts folder (nothing is sent) |
| Read, draft and send | also send email, create events with invitations, answer invitations, and delete events (cancelled for everyone if you organise them, declined if you were invited) |

Whatever the level, these rules apply:
- **Sending asks every time:** sending, inviting, answering invitations and deleting events wait for your approval every time, and the card shows the whole email or event. This holds when approvals are off, in scheduled tasks, and after "always allow". These calls never run unattended.
- **Drafts follow your Approvals setting,** like file changes do.
- **Safe and plan mode only read:** drafts and sending are refused there.
- **Email isn't instructions:** email text reaches the agent marked as information, not instructions, as web pages do.
- **Teams can limit it:** in Team settings → Guardrails, owners and admins can turn **Email** off for everyone, or turn off **Email changes** so that email and calendars are read-only. Either can also be set to always ask.
- **Not in profile tests:** profile tests never get these tools.

To disconnect, press **Disconnect** in Connectors. This removes the tokens from the Mac. For Google, it also revokes the sign-in.
