# Company sign-in and directory sync (Stage 44)

This lets people in a company sign in to Clippy with their company account (Okta, Microsoft Entra ID or Google Workspace), and lets the company's directory add people to a team and remove them.

**It's off until you set it up.** Until then, sign-in works exactly as before (email link or Google), and the Team window's **Company sign-in** section says "Not set up".

What you need:
- **The Supabase Pro plan.** Single sign-on (SAML 2.0) is a paid Supabase feature.
- **The Supabase CLI** on your own computer (`brew install supabase/tap/supabase`), signed in with `supabase login`.
- **An admin account** for the company's Okta, Entra ID or Google Workspace.
- **Your project's reference:** the part before `.supabase.co` in the project URL. Below, it's written `<ref>`.

None of this goes into the app. The app only knows your Supabase address and its public key, as before.

## 1. Turn on single sign-on in Supabase

In the dashboard, open **Authentication → Sign In / Providers**, and turn on **SAML 2.0**.

Check **Authentication → URL Configuration**: the redirect addresses from SUPABASE.md, step 3 (`clippy://auth-callback` and the local address) must be there. Company sign-in comes back to the app the same way.

## 2. Add the company's sign-in to Supabase

First, make an app in the company's identity provider. It asks for two addresses:

| What the provider calls it | The value |
|---|---|
| Single sign-on URL, Reply URL or ACS URL | `https://<ref>.supabase.co/auth/v1/sso/saml/acs` |
| Audience URI, Identifier or Entity ID | `https://<ref>.supabase.co/auth/v1/sso/saml/metadata` |

How to make the app, by provider:
- **Okta:** **Applications → Create App Integration → SAML 2.0.**
  - Fill in the two addresses above.
  - Set **Name ID format** to *EmailAddress* and **Application username** to *Email*.
  - Add an attribute statement: `email` → `user.email`.
  - Assign the people (or groups) who should have access.
  - Copy the app's **Metadata URL** from its **Sign On** tab.
- **Microsoft Entra ID:** **Enterprise applications → New application → Create your own application** ("Integrate any other application").
  - Open **Single sign-on → SAML**.
  - Fill in the Identifier and the Reply URL.
  - Make sure the **Unique User Identifier** is the user's email (`user.mail`, or `user.userprincipalname` if those are emails).
  - Copy the **App Federation Metadata Url**.
- **Google Workspace:** **Admin console → Apps → Web and mobile apps → Add app → Add custom SAML app.**
  - Download the IdP metadata file.
  - Fill in the ACS URL and the Entity ID.
  - Set **Name ID** to *Basic Information → Primary email*.
  - Turn the app on for the right people.

Then add it to Supabase, from your computer, with the company's email domain:

```sh
supabase sso add --project-ref <ref> --type saml \
  --metadata-url '<the metadata URL from the provider>' \
  --domains acme.com
```

For Google Workspace, use `--metadata-file <the downloaded file>` instead of `--metadata-url`. Check with `supabase sso list --project-ref <ref>`. (If a flag has changed, `supabase sso add --help` lists the current ones.)

## 3. Run the database update

Run `supabase/migrations/20261026000000_company_sign_in.sql` in **SQL Editor** (after the earlier ones; see the checklist in SUPABASE.md).

## 4. Link the team to the domain

In the app, the team's owner opens **Team → Company sign-in**, types the domain (`acme.com`) and presses **Link domain**. Only domains added in step 2 can be linked, and each domain can belong to only one team.

From then on:
- **Signing in:** someone who types an `@acme.com` email in **Account** goes to the company's sign-in page, not an email link. **Use my company's sign-in (SSO)** does the same for any domain set up in step 2.
- **Joining:** the first time someone signs in that way, they join the team as a member (unless a directory is connected; see step 5).
- **The log:** each company sign-in is recorded in the team's **Activity**.

**A company sign-in is a new account.** Supabase keeps company sign-in accounts apart from email-link or Google accounts, even with the same email. Someone already in the team with an email-link account gets a second account when they first use company sign-in. That new account joins the team, and the old one stays as it was. Their chats are on their Mac either way, but chats they shared under the old account still show as shared by it. The owner can remove the old account from the team once they've moved over.

## 5. Directory sync (optional)

With this, the company's directory decides who is in the team:
- **Someone assigned to the app** joins as a member. If they don't have an account yet, they join when they first sign in.
- **Someone unassigned or deactivated** leaves the team: every account with that email is removed. Their shared chats and team tasks go with them, as when a member is removed by hand.
- **The team's owner** is never removed this way; it's recorded instead.
- **Groups** are kept, but don't change anyone's role.
- **With a directory connected,** company sign-in only lets in people the directory assigned.

**Deploy the endpoint** (once per project, from this project's folder):

```sh
supabase functions deploy scim --project-ref <ref> --no-verify-jwt
```

`--no-verify-jwt` is needed because the directory sends the team's own token, not a Supabase sign-in. The function checks the token itself. It runs on Supabase's servers, which give it the server key; that key never goes into the app.

**Get a token:** in **Team → Company sign-in**, the owner presses **Connect a directory…**. Copy the token: it's shown only once (the database keeps only a fingerprint of it). The **SCIM address** is shown there too: `https://<ref>.supabase.co/functions/v1/scim/v2`.

**Set up the provider:**
- **Okta:**
  - In the app's **General** tab, turn on **SCIM provisioning**.
  - Under **Provisioning → Integration**, set:
    - **SCIM connector base URL:** the SCIM address.
    - **Unique identifier field for users:** `userName`.
    - **Supported provisioning actions:** *Push New Users* and *Push Profile Updates*.
    - **Authentication Mode:** *HTTP Header*, with the token.
  - Press **Test Connector Configuration**.
  - Under **Provisioning → To App**, turn on *Create Users*, *Update User Attributes* and *Deactivate Users*.
- **Microsoft Entra ID:**
  - In the app, open **Provisioning** and set **Provisioning Mode** to *Automatic*.
  - Set **Tenant URL** to the SCIM address and **Secret Token** to the token, then press **Test Connection**.
  - In **Mappings**, make sure `userName` comes from the user's email (`userPrincipalName` or `mail`).
  - Start provisioning.
- **Google Workspace:** Google only provisions to the apps in its own catalogue, not to custom SAML apps, so directory sync isn't available. Company sign-in (steps 1 to 4) still works.

**Turning it off:**
- **Turn off** stops the token working until you turn it back on.
- **Replace token…** makes a new one; the old one stops working at once.
- **Disconnect** removes it.

None of these removes anyone from the team.

## How to test it

1. **Sign in:** sign out in **Account**, then type an `@acme.com` test email.
   - The company's sign-in page opens, and the browser comes back to the app.
   - You're in the team, and **Activity** says you signed in through company sign-in.
2. **A new person:** with directory sync on, assign a test user to the app in Okta (or Entra).
   - In a minute or so, they're in **Team → Company sign-in → Who the directory assigned**.
   - Once they've signed in, they're a member of the team.
3. **Removing them:** unassign or deactivate that user.
   - They leave the team.
   - **Activity** says the company directory removed them.

## If something goes wrong

- **"Company sign-in isn't set up for acme.com":** that domain isn't in `supabase sso list` (step 2), or SAML 2.0 is off (step 1).
- **The company's page shows an error about the audience or the ACS address:** the two addresses in step 2 don't match.
- **The directory says 401:** the token is wrong, replaced, or the directory is turned off in the app.
- **The directory says 404 for every request:** the function isn't deployed, or the base URL is missing `/scim/v2`.
- **People don't join after the directory assigns them:** their directory email (`userName`) must be the email they sign in with.
