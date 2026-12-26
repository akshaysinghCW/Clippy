# Installing Clippy

Clippy runs an AI agent (Claude) on your Mac, inside one folder you choose.

## What you need

- **A Mac with Apple Silicon** (M1 or later) and macOS 13 or later. This build doesn't run on Intel Macs.
- **Your own Anthropic API key.** Create one at [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys). Usage is billed to your Anthropic account, and you can set a spending limit there.
- **The installer:** a file named like `Clippy-0.11.0-arm64.dmg`, which you get from the app's owner.

## Install

1. Open the `.dmg` and drag **Clippy** onto **Applications**.
2. Open **Clippy** from Applications. macOS says it can't check the app for malicious software, and won't open it. That's expected: the app isn't signed with an Apple Developer ID yet. Press **Done** (or **OK**).
3. Open **System Settings → Privacy & Security**. Scroll down to **Security**, where it says Clippy was blocked, and press **Open Anyway**. Confirm with your password or Touch ID, then press **Open** in the dialog that follows.

   On macOS 14 and earlier, you can instead right-click Clippy in Applications, choose **Open**, then **Open** again.

**Or, using Terminal** (one command, and no settings to click through):

```sh
xattr -dr com.apple.quarantine "/Applications/Clippy.app"
```

This only removes the "downloaded from the internet" mark from this one app. After it, Clippy opens normally.

## First run

Clippy asks for two things:

1. **Your API key.** Paste the key that starts with `sk-ant-`. It stays on this Mac, encrypted using your Keychain, and is never sent anywhere except to Anthropic.
2. **A working folder.** The agent can only work inside this folder. A new, empty folder is a good start.

## Joining your team

1. Press **Sign in** (the person icon) in the toolbar at the top (or go to Settings → Account). Sign in with Google, or with an emailed link, whichever the owner told you to use. Open the emailed link **on this Mac**; it brings you back to Clippy.
2. Open the invite link the owner sent you (`clippy://join?code=…`). Clippy asks whether to join the team; press **Join**. If the link doesn't open the app, copy it, then go to the team button in the top bar → **Check invite** and paste it there.
3. The person icon in the toolbar is now your team's (point at it to see the team's name). Click it to see who's in the team.

Your chats, files and API key stay on your Mac. Signing in only shares your name and email with the team.

## Permission prompts to expect

| When | macOS asks | What to do |
|---|---|---|
| After each update (and, on the owner's Mac, the first time) | "Clippy wants to use your confidential information stored in 'Clippy Safe Storage' in your keychain" | Enter your Mac password and press **Always Allow**. |
| The first time you press **Capture** (or the capture shortcut) | Screen Recording access | Turn on **Clippy** in System Settings → Privacy & Security → **Screen & System Audio Recording**, then quit Clippy (⌘Q) and open it again. |
| After an update, if capture stops working | Nothing: captures just show your desktop background | In the same Screen Recording list, turn Clippy **off and on again**, then reopen the app. |
| The first time a run finishes while you're in another app | Notifications | Allow them if you'd like to hear when the agent needs you. |

Some prompts come back after updates because each unsigned build looks like a new app to macOS. Once the app is signed, they won't.

## Updating

There are no automatic updates yet. When you get a new `.dmg`:

1. Quit Clippy: ⌘Q, or **Quit Clippy** from the ring icon in the menu bar. Closing the window isn't enough, because the app keeps running in the menu bar.
2. Open the new `.dmg`, drag **Clippy** onto **Applications**, and choose **Replace**.
3. Open it. Do the **Open Anyway** step (or the Terminal command) again, because it's a new unsigned build. Then expect the Keychain prompt once more.

Your chats, settings, memory and skills are kept. They live outside the app, in `~/Library/Application Support/Clippy/`.

## Uninstalling

1. Quit Clippy, then drag it from Applications to the Bin.
2. To remove your data too, delete `~/Library/Application Support/Clippy/`. Your working folders aren't touched.
3. Optionally, in **Keychain Access**, delete the item **Clippy Safe Storage**.

## If something goes wrong

- **"Clippy is damaged and can't be opened":** run the Terminal command above. This message is what macOS shows for unsigned apps on some versions; the app isn't damaged.
- **Nothing happens when you open it:** look for the ring icon in the menu bar. The app may already be running there. Choose **Show Clippy**.
- **The chat says your API key was rejected:** the key has probably expired or been deleted (Console keys can have an end date). Make a new key in the [Claude Console](https://console.anthropic.com/settings/keys) (choose **Somewhere else**, and give it a long expiry), then click **Change key** in the chat, or open **Settings** (⌘,), where **Anthropic API key** is the first row, and click **Change…**.
- **Anything else:** tell the app's owner what you did and what you saw. A screenshot helps.

## What the app can and can't do on your Mac

- The agent reads and writes files only inside your working folder. Changes wait for your approval unless you turn approvals off.
- Shell commands run in macOS's sandbox: they can't write outside the working folder. They have no network access unless you allow it, and they never see your API key.
- Screen capture only happens when you press **Capture** or the shortcut. The app's own window is hidden from the picture.
