# Moving to a new Mac

This guide moves your own Clippy setup to a new Mac: the project (so you can keep building the app), the app and your chats, and everything else. It's for the app's owner, but the "Your data" part works for anyone.

**What moves, and what you re-enter**

| Thing | How it moves |
|---|---|
| The project folder (source, docs, Git history) | Copy it |
| `.env` (your Supabase and email settings) | Copy it separately, privately |
| Your chats, tasks, memory, skills, settings, connectors, imports, the speech model | Copy the app's data folder |
| Your working folders (the folders you chat in) | Copy them, to the same place |
| **Your Anthropic API key** | **Re-enter it** |
| **Your team sign-in** | **Sign in again** |
| **Connectors' keys and sign-ins, your email account, import keys** | **Re-enter, or sign in again** |
| macOS permissions (Screen Recording, Accessibility, microphone) | Allow again when asked |
| Your Supabase project, teams and shared chats | Nothing to do: they're online |

**Why some things need re-entering:** the app encrypts secrets with a key kept in your Mac's Keychain (the item **Clippy Safe Storage**). A new Mac has a new Keychain, so the copied secrets can't be read there. The app then simply treats them as not set, and asks again. Nothing breaks.

## The easiest way: Migration Assistant

macOS's **Migration Assistant** (on the new Mac, during setup or from Applications → Utilities) copies your user account: your files, apps, the app's data folder, and usually your Keychain too.
- **With the Keychain:** your API key and sign-ins often keep working. Expect a "Clippy wants to use … Clippy Safe Storage" prompt; choose **Always Allow**.
- **Afterwards:** do the checks in [step 5](#5-check-everything-and-re-enter-what-it-asks-for), and re-enter whatever the app asks for.

If you'd rather move things yourself, or Migration Assistant isn't an option, follow the steps below.

## 1. On the old Mac: prepare

1. **Quit Clippy completely:** ⌘Q, or **Quit Clippy** from the ring icon in the menu bar. It must not be running while you copy its data.
2. **Note your settings** (optional): the shortcuts you set, which skills and connectors are on, your Approvals setting. They're copied, but a note helps you check.
3. **Note your connectors' keys**, or know where to get them again. They can't be read on the new Mac.
4. **Make sure Git has everything** in the project:

   ```sh
   cd ~/"ML Projects/Clippy"     # wherever your project is
   git status                          # → nothing to commit, working tree clean
   ```

   Commit anything outstanding first. There's no GitHub copy, so this folder **is** the project.

## 2. Copy the project

**Either** copy the whole project folder (with a USB drive, AirDrop or a file share). Then on the new Mac, delete `node_modules`, `out` and `dist`, and reinstall (step 4).

**Or** make the handover zip, which leaves those out (and `.env`):

```sh
npm run handover          # → handover/Clippy-source-<version>-<date>.zip
```

On the new Mac, unzip it into a folder of your choice.

**Then copy `.env` separately**, privately:
- **How:** AirDrop it, or copy it from a USB drive. Don't email it, or put it in a shared folder.
- **What's in it:** your Supabase URL and publishable key (designed to be public), and, if you set up email, your Google client ID and "secret" (not secret by Google's design). It's still best kept private.
- **Name and place:** it must be named exactly `.env`, in the project folder. Finder hides files starting with a dot: press ⇧⌘. to show them.

## 3. Copy your data

**The app's data folder** is `~/Library/Application Support/Clippy/`. To open it in Finder: **Go → Go to Folder…** (⇧⌘G), paste `~/Library/Application Support/Clippy`, and press Enter.

Copy the whole folder to the same place on the new Mac, while Clippy isn't running there. Or copy just these:

| Copy this | It holds |
|---|---|
| `chats.sqlite` (with `chats.sqlite-wal` and `chats.sqlite-shm` if they're there) | Chats, tasks, usage, saved queries, imports' history |
| `settings.json` | Settings (its encrypted API key won't work on the new Mac; that's fine) |
| `memory.md` | Memory |
| `skills/` | Skills |
| `agent-config/` | The agent's own history of each chat, so it remembers what was said when you continue a chat |
| `agent-tools/` | Packages the agent installed (it can reinstall them) |
| `connectors.json` | Your connectors (without their keys) |
| `imports/` | Imported tables |
| `voice-models/` | The speech model (about 210 MB; or download it again in Settings → Voice) |
| `backups/` | Backups of the chat database |
| `suggestions.json`, `proactive-state.json` | Proactive help's suggestions and state |

**Leave these out:**
- **The encrypted files:** `session.json`, `connector-secrets.json`, `mail-account.json` and `import-secrets.json`. They're unreadable on the new Mac. Copying them does no harm, but nothing is gained.
- **Chromium's files:** `Cache`, `GPUCache`, `Code Cache` and the like. The app recreates them.

**Your working folders:** copy them too.
- **Same path:** put them at the **same paths** as on the old Mac, ideally with the same macOS user name, so `/Users/you/Work/…` stays the same. Chats are filed under their folder's full path, and the agent's memory of each chat is tied to it.
- **If a path changes:** that folder's old chats stay filed under the old path, and the agent's memory of them is tied to it. Choose the folder at its new path for new chats.

## 4. On the new Mac: set up

1. **Install the tools and packages:** follow [SETUP-FROM-SCRATCH.md](SETUP-FROM-SCRATCH.md) parts 1–3.
   - Install the command line tools and Node 26.11.1.
   - Run `npm ci` in the project folder.
   - Check that `npm test` passes.
   - Your `.env` is already there, so skip part 5's Supabase steps: your project is unchanged.
2. **Install the app:** run `npm run dist` to build the `.dmg`, and install it as [INSTALL.md](../INSTALL.md) describes. Or use a `.dmg` you already have.
3. **Open Clippy.** Choose **Always Allow** for the Keychain prompt.

## 5. Check everything, and re-enter what it asks for

1. **API key:** the app asks for it (or go to Settings → **Anthropic API key**). Paste your `sk-ant-…` key. You can copy it from [console.anthropic.com](https://console.anthropic.com/settings/keys), or make a new one there and delete the old one.
2. **Working folder and chats:** your chat list is there. Open an old chat and ask a follow-up: it should remember.
3. **Sign in:** Settings → **Account** → sign in as before (email link or Google). Your teams, projects and shared chats come back from Supabase.
4. **Connectors:** each connector is listed, but its key or sign-in is missing.
   - **API keys:** **Edit** and paste the key.
   - **Service sign-ins:** **Sign in…** again.
   - **Local programs:** their command needs your OK again.
   - Press **Test** on each.
5. **Email and calendars:** Connectors → **Email and calendars** → **Connect…** and sign in again.
6. **Data imports with a key:** **Change** each one and enter the key again. Imports from a file elsewhere on your Mac need that file at the same path.
7. **Permissions:** allow these again when asked, or in System Settings → Privacy & Security:
   - **Screen Recording** (for capture and computer use);
   - **Accessibility** (computer use);
   - **Microphone** (voice);
   - **Notifications**.
8. **Shortcuts and Open at login:** your shortcuts are in the copied settings. If one doesn't work, set it again in Settings. Turn **Open at login** off and on to register it on this Mac.
9. **Scheduled tasks:** check the Tasks window. Each task's folder must exist at the same path.

## 6. On the old Mac: tidy up (when you're happy)

1. **Sign out:** Settings → Account → **Sign out**.
2. **Remove email:** if you connected email, **Disconnect** it in Connectors. For Google, this also revokes its access.
3. **Remove the app and its data:** drag Clippy to the Bin, and delete `~/Library/Application Support/Clippy/`.
4. **Remove the Keychain item:** in **Keychain Access**, delete **Clippy Safe Storage**.
5. **Delete the project folder and `.env`.**
