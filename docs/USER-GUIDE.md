# Clippy user guide

Clippy is a Mac app that runs an AI agent (Claude) on your Mac, inside one folder you choose. It uses your own Anthropic API key. This guide explains every feature: what it does, and how to use it. This guide matches Clippy's redesigned look (December 2026): a quiet, Mac-style window with small line icons.

Some features need a one-time setup by whoever runs the app for your team. They're marked **Needs setup**, with where to find the setup steps. Without that setup they stay off, and the app works as usual.

**Contents**

1. [Getting started](#1-getting-started)
2. [The window](#2-the-window)
3. [Chatting with the agent](#3-chatting-with-the-agent)
4. [Staying in control](#4-staying-in-control)
5. [Files, changes and undo](#5-files-changes-and-undo)
6. [Finding your way around](#6-finding-your-way-around)
7. [Memory](#7-memory)
8. [Skills](#8-skills)
9. [Agent Studio: profiles, helpers, workflows, experiments](#9-agent-studio-profiles-helpers-workflows-experiments)
10. [Connectors](#10-connectors)
11. [Email and calendars](#11-email-and-calendars)
12. [Scheduled tasks, triggers and proactive help](#12-scheduled-tasks-triggers-and-proactive-help)
13. [The Today page](#13-the-today-page)
14. [Data Studio and data imports](#14-data-studio-and-data-imports)
15. [Web search and web pages](#15-web-search-and-web-pages)
16. [Screen capture](#16-screen-capture)
17. [Computer use](#17-computer-use)
18. [Voice](#18-voice)
19. [Accounts and teams](#19-accounts-and-teams)
20. [Report a problem](#20-report-a-problem)
21. [Settings](#21-settings)
22. [When something goes wrong](#22-when-something-goes-wrong)
23. [Keyboard shortcuts](#23-keyboard-shortcuts)
24. [Where your data is](#24-where-your-data-is)

---

## 1. Getting started

**Installing:** to install the app from a `.dmg`, follow [INSTALL.md](../INSTALL.md). To build it yourself from the source, follow [SETUP-FROM-SCRATCH.md](SETUP-FROM-SCRATCH.md).

**The first run** asks for two things:

1. **Your Anthropic API key**, the one starting with `sk-ant-`.
   - Get one at [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys): press **Create key**, and when it asks where your code runs, choose **Somewhere else**. If it asks how long the key should last, pick a long time: a key that expires stops Clippy working (see [When something goes wrong](#22-when-something-goes-wrong)). Copy the key straight away; it's shown only once.
   - Usage is billed to your Anthropic account, and you can set a spending limit there.
   - To change the key later: Settings → **Anthropic API key** (the first row) → **Change…**.
   - The key is stored on your Mac only, encrypted with your Keychain. It's sent to Anthropic and nowhere else.
   - Shell commands the agent runs never see it.
2. **A working folder.** The agent can only read and change files inside this folder. A new, empty folder is a good place to start. You can change folders at any time (File → **Choose Working Folder…**, ⌘O).

**Apple Silicon only:** the app runs on Macs with Apple Silicon (M1 or later), on macOS 13 or later.

## 2. The window

| Where | What's there |
|---|---|
| **Toolbar** (top) | On the left, the working folder's name with a blue folder icon: click it to choose another folder. Its Git branch shows beside it, if it has one. In the middle, **Chat**, **Today** and **Data**. On the right, small icons (point at one to see its name): **Memory** (a brain), **Tasks** (a calendar with a clock), **Connectors** (a plug, with how many are on), **Skills** (sparkles, with how many are on), **Sign in** or your team (a person), **Settings** (a gear), and **Show or hide files** (a panel). |
| **Left** (sidebar) | The window's red, yellow and green buttons, and the compose icon for a new chat. Then your chats in this folder: **Pinned** at the top, **In this folder** below and, in a team, **Shared in <team>**. |
| **Middle** | **Chat** (the conversation), **Today** (your home page) or **Data** (Data Studio), whichever is chosen in the toolbar. |
| **Right** | The files panel, with **Files** (the folder's files) and **Changes** (what changed). Hide it with the panel icon at the right end of the toolbar, or ⌥⌘0; Clippy remembers. |
| **Bottom** | The message box, one rounded box that grows as you type. Under the text are two rows. The first has the **profile** menu and the **model** menu. The second has the **Plan** and **Safe** buttons, then **Capture** (a camera), **Talk** (a microphone: hold it) and **Voice** (sound waves), and on the right the round blue **Send** arrow, which becomes a round **Stop** square while the agent works. In a narrow window, Capture, Talk and Voice show just their icons. |

**Windows** such as Settings, Skills, Connectors and Tasks open as grey sheets with their settings in white groups, like the Mac's System Settings. Close one with the round **×** at the top right, or Esc.

**Light and Dark** follow your Mac's appearance, or choose one in Settings → **Theme**. Settings → **See-through sidebar** lets your desktop show through the chat list, softly blurred, like Finder (off to start).

The app also has a ring icon in the menu bar (**New Chat**, **Capture Screen**, **Show Clippy**, **Quit**). Closing the window doesn't quit the app; it keeps running there. Quit with ⌘Q.

## 3. Chatting with the agent

- **Send a message:** type and press Enter, or the round arrow (Shift+Enter starts a new line). Your message appears in a grey bubble on the right, and the answer below it as plain text.
- **Starting out:** a new chat shows the folder's name and three suggestions (**Summarize this folder**, **Check my files for problems**, **Write a README**). Clicking one puts it in the message box; nothing is sent until you send it.
- **Steps:** the agent's steps appear as it works, one quiet line each, with an icon for the kind of step: reading files, writing, running commands, searching.
  - A spinner shows while a step runs, and a small mark when it's done. Click a step to see its details.
  - Three or more reads, searches, web pages or commands in a row fold into one line, such as "Read 3 files". Click it to see them. Edits are always shown one by one.
  - **Thinking…** shows while the agent works out its next step.
  - If the agent makes a to-do list, it shows as a checklist ("1 of 3 done").
- **Stop:** press the round **Stop** square at any time. The message ends as "Stopped".
- **Follow-ups:** the agent remembers everything earlier in the same chat.
- **New chat:** press the compose icon at the top of the sidebar (⌘N) to start fresh.
- **Saved chats:** every chat is saved. Quit and reopen the app, open a chat from the list, and carry on where you were.
- **Delete a chat:** point at it in the list and press **×**. Files the agent made stay in the folder.

**Answers:**
- **Formatting:** answers can have headings, lists, tables and code.
  - **Code:** coloured by language, with a **Copy** button.
  - **Charts:** ask for a bar, line or pie chart and the agent draws one.
  - **Links:** they open in your browser.
  - **Images from the web:** not loaded. You see "[Image: name]", which you can click to open.
- **Under each answer:** the **Done** line shows how long it took and the cost. Point at it to see the tokens used, by model if more than one model worked on it. Point at the answer to see four icons:
  - **Copy**, which copies the answer's text;
  - **Read aloud**;
  - **Save as PDF**, which saves that one answer. File → **Export Chat as PDF…** (⇧⌘E) saves the whole chat.
  - **Fork from here**, which starts a new chat with everything up to this message. The original chat stays as it is, and the new one, "… (fork)", links back to it. Use it to try another way without losing the first.

**Attaching screenshots:** see [Screen capture](#16-screen-capture).

**Offline:** if you're offline, a message waits ("Waiting to send when you're back online", with **Send now** and **Cancel**), and goes when you're back online.

## 4. Staying in control

### Approvals

Before the agent changes something, an **approval card** shows exactly what it wants to do. Its title is the action (for example "Edit listings.csv"), with "Clippy needs your OK to do this" under it.
- **For a file change,** the card shows the new text, with removed lines in red and added lines in green.
- **Your choices:**
  - **Approve.**
  - **Reject…**, with a reason the agent reads and responds to.
  - **Edit…** the tool's input, then **Approve with edits**.
- **Always allow:** tick **Always allow <tool> for this chat** to stop being asked for that tool in this chat. **New chat** resets it.

Choose how often it asks in Settings → **Approvals**:
- **Ask before file changes** (the default).
- **Ask before every file tool:** reads and searches ask too.
- **Don't ask:** nothing asks. The agent still can't touch anything outside the working folder.

Some things always ask, whatever this setting says: sending email, computer-use clicks and typing, connector tools that can change things in safe mode, and anything your team marks "always ask".

### The working folder is a fence

The agent's file tools refuse any path outside the working folder; the step says **Refused** and why. Links that lead outside the folder are refused too.

### Plan mode

Turn on **Plan** (bottom left of the message box; it turns blue when on) before sending, and the agent only investigates and writes a plan. It changes nothing.
- **The plan:** a **Plan ready for review** card appears.
- **Keep planning…:** sends feedback, and the agent revises the plan.
- **Approve plan:** the agent carries it out, with approvals as usual. Plan mode then turns off.
- **Just one message:** `/plan <message>` does this for one message (see [slash commands](#slash-commands)).

### Safe mode

Turn on **Safe** (next to Plan) and the agent can only read.
- **Refused:** writing files, shell commands, drafts and email, and connector tools that can change things.
- **Still works:** reading, searching, and read-only tools.
- **Just one message:** `/safe <message>` does this for one message.

### Shell commands

When **Shell commands** is on (Settings → Agent), the agent can run Terminal commands. Each one shows an approval card first, unless approvals are off.
- **The sandbox:** commands run in macOS's sandbox. They can't write outside the working folder, apart from temporary folders and the app's own tools folder.
- **Network:** commands have no network unless you set Settings → **Network for commands** to **Ask for each host**. A **Network access** card then asks about each host.
- **Your key:** commands never see your API key.
- **Packages:** what commands install (for example `npm install -g docx`) goes into the app's tools folder, and stays for next time.

### Your team's rules

In a team, the owner and admins can set guardrails: blocked command words, off-limits files, tools turned off, "always ask before…", allowed and blocked websites, and budgets. When a rule stops something, the step says **Refused by your team's rules (<team>)**, and the agent tells you.

## 5. Files, changes and undo

### The files panel (Files tab)

- **Look:** click a file to preview it.
  - **Text and Markdown:** shown as text, and updated live if the agent changes the file.
  - **Images:** shown in full.
  - **PDFs:** their first page.
- **Buttons:** **Open** opens a file in its usual app, **Show in Finder** shows where it is, and **Move to Trash** asks first.
- **Add files:** drag them from Finder onto the panel, or onto a folder in it. They're copied in, and a name that's already taken gets a number.

### Editing files yourself

Select a text or Markdown file (up to 1 MB) and press **Edit**.
- **The editor:** it has line numbers and colouring. Markdown shows a live preview beside it (**Hide preview** closes it).
- **Saving:** press **Save** (⌘S). Closing with unsaved changes asks whether to save.
- **If the file changed on disk** while you were editing (the agent edited it, say), saving shows both versions. Choose **Save mine anyway**, **Use the version on disk**, or **Keep editing**.

### Comments for the agent

In a file's preview, select some text and press **Comment on the selection**, then type a comment. Add more if you like, then press **Send N comments to the agent**. They go into the chat as one message, and the agent deals with each.

### Changes and undo

- **Under an answer:** **Changed 3 files · Undo** (point at it to see which files).
  - **Undo** puts the files back as they were before that message: edited files are restored, new files removed.
  - On an earlier message it says **Undo from here**, which undoes that message and every later one.
- **The Changes tab:** lists what each message in this chat changed, with a diff for each file. It also shows:
  - **Your edits:** saves from the editor, each with **Undo this edit**;
  - **Git:** if the folder is a Git repository, its uncommitted changes against the last commit. The toolbar shows the branch and how many files changed.
- **What Undo can't reach:** changes made by shell commands (they show in the Git view), changes in chats older than the feature, and changes made before a fork.
- **No Git:** if Git isn't installed, the Changes tab offers **Install Git…** (Apple's command line tools).

## 6. Finding your way around

### The command palette (⌘K)

Type to search everything:
- **Chats** in every folder, matching words inside them (the start of words, ignoring accents), with the folder name and the matches highlighted;
- **chats shared with your team;**
- **actions:** New chat in another folder, open a project, **Run … now** for a task, **Run <workflow>**, Settings, Memory, Connectors, Agent Studio, Today page, Data Studio and more.

Enter opens what you chose; Esc closes the palette. Pinned chats are listed first.

### Slash commands

Type `/` in the message box for a list (↑↓ to choose, Tab or Enter to complete):

| Command | What it does |
|---|---|
| `/remember <text>` | Asks the agent to add it to memory (with the usual approval). |
| `/plan <message>` | Sends the message in plan mode, then plan mode is off again. |
| `/safe <message>` | Sends the message in safe mode, then safe mode is off again. |
| `/skill <name> <message>` | Asks the agent to use that skill. `/skill` and a space lists the skills that are on. |
| `/task <description>` | Opens Scheduled tasks with a new task filled in. On its own, it uses this chat's first message. |
| `/run <workflow> <input>` | Runs a workflow. |
| `/share` | Shares this chat with your team. |
| `/new` or `/new <message>` | Starts a new chat (and sends the message). |

To send a message that really starts with `/`, type `//`.

### Pinning, back and forward

- **Pin:** point at a chat and press the pin icon. Pinned chats are at the top of the list in every folder, with a blue pin; opening one switches to its folder. Press the blue pin to unpin.
- **Back and forward:** **⌘[** and **⌘]** go back and forward through what you've opened (chats, folders, Today, shared chats). The mouse's back and forward buttons work too.
- **The Go menu:** ⌘1 Chat, ⌘2 Today, ⌥⌘↓ and ⌥⌘↑ for the next and previous chat, ⌘L for the message box.
- **The files panel:** View → **Show or Hide Files** (⌥⌘0), or the panel icon at the right end of the toolbar.

### Find in a chat

Press **⌘F** in a chat and type. Matches are highlighted ("1 of N"). Enter or ⌘G goes to the next match, ⇧⌘G to the previous, and Esc closes it.

### Bring the app forward from anywhere

In Settings → General → **Bring Clippy forward**, set a shortcut (for example ⌥Space). From any app, it brings Clippy forward with the cursor in the message box. Pressed again, it hides the app.

## 7. Memory

Memory is a short note the agent reads at the start of every new chat: your preferences, facts about you and your work.

- **Edit it yourself:** press **Memory** (the brain icon) in the toolbar, type, and press **Save**.
- **Ask the agent:** in a chat, say "Remember that I prefer metric units", or type `/remember I prefer metric units`. The agent reads the memory and proposes the change, which you approve.
- **Import from another assistant:** Memory → **Import from another assistant…**
  1. **Copy the prompt**, paste it into ChatGPT or Claude.ai, and copy the answer.
  2. Paste it back, and press **Next: check it**. Lines that look private (emails, phone or card numbers, keys, passwords, ID numbers) are listed, with **Remove them**.
  3. Check the before and after, and press **Save to memory**.

Changes reach **new** chats. An open chat keeps the memory it started with, unless you tell the agent to read it again.

## 8. Skills

Skills are instructions and scripts that teach the agent a particular job, such as making Word documents.

- **Get Anthropic's public skills:** press **Skills** (the sparkles icon) in the toolbar → **Get Anthropic's public skills**. About 19 skills are added, all switched off: docx, pdf, pptx, xlsx and more.
- **Switching them on:** turn on the ones you want. The Skills icon shows how many are on.
- **Using one:** ask for the job ("Make a one-page Word doc about this folder"). The agent uses the skill on its own, or you can name it with `/skill docx …`.
- **The first time,** a skill may install a package. That needs shell commands on, and Network set to **Ask for each host**.
- **Adding your own:** **Show skills folder**, copy in a folder that contains a `SKILL.md`, then press **Refresh**.
- **Team skills:** skills your team publishes are always on, listed under **From <team>**.

## 9. Agent Studio: profiles, helpers, workflows, experiments

Open Agent Studio with **Manage profiles…** at the end of the profile menu in the message box, or ⌘K → Agent Studio. It has two tabs: **Profiles and helpers**, and **Workflows**.

### Profiles

A profile is a ready-made agent set up for a kind of work. It has:
- a name, its instructions and a model (for example Haiku 5.5, which is cheaper and faster);
- which tools it may use: shell commands, editing files, web search and web pages;
- which skills and connectors it has. You can limit a connector to some of its tools; **Data tools** counts as a connector here.

**Using one:** choose it in the profile menu at the bottom of the message box. The menu shows each profile with its model (for example "Quick · Haiku 5.5"), and each message shows which profile and model were used.
- The profile's instructions apply to chats that *start* with it.
- Changing the profile in the middle of a chat changes the model and tools from the next message.

**Choosing a model:** use the model menu next to the profile menu in the message box: **Opus 5.5**, **Fable 5.1**, **Sonnet 5.5** or **Haiku 5.5**. It's saved with the chat and applies from the next message, and it wins over the profile's model. Its first choice, **Default model** (or "<model> (profile)" when the profile sets one), goes back to the profile's model or the app's default; each message shows which model answered. Opus is the most capable and the most expensive; Sonnet and Haiku cost much less for quick questions. A profile can also set a model (**New profile** → **Model**), for chats that start with it.

**Tests:** add test prompts to a profile, each with checks:
- **This file exists**;
- **The answer mentions**;
- **A reviewer agrees that…**;
- **This helper was asked**.

**Run tests** runs each one in an empty folder, and shows pass or fail, what each check found, and the cost.

### Helpers

A profile can have **helpers**: smaller agents it can hand work to, such as a "reviewer" on a cheaper model that only reads.
- **What you give each:** a name, when to use it, its instructions and model, and whether it may create and edit files or use connectors.
- **In a chat:** a helper's work appears as one step, "Ask the reviewer: …", with its own steps folded inside.
- **Cost:** the Done line shows the cost for each model.

### Workflows (the Workflows tab)

A workflow is a fixed series of steps, each a message run with a profile.
- **Inputs:** steps can use the workflow's inputs (`{{topic}}`) and earlier steps' answers (`{{step 1}}`).
- **Checks:** a step can have a check, such as "stop the workflow unless a reviewer agrees that…".
- **Running one:**
  - **Run…** (then **Run in a new chat**);
  - `/run <name> <input>`;
  - ⌘K → **Run <name>**;
  - as a scheduled task ("Runs the workflow …").
- **What you see:** all the steps run in one chat, in order. If a check fails, the workflow stops, with a note saying why.

### Experiments, versions and the playground

- **Rubric and good answers:** give a profile (or workflow) a **rubric** ("accurate, under 100 words, plain language") and, optionally, a good answer for some tests.
- **Experiments:** **Run an experiment** scores every test against the rubric and the good answer, with the cost and time of each.
  - **Comparing:** tick two experiments to compare them. A sentence sums up the difference, for example "80% cheaper, and scores 4.1 instead of 4.3".
  - **Another model:** run one with **Haiku 5.5 instead** to see what a cheaper model would do.
- **Versions:** every save is a version.
  - **Compare with current** describes what changed.
  - **Go back to this** makes an old version current again, as a new version.
- **Playground:** type a message, change B's model or instructions, and press **Try both**. The two answers appear side by side. Nothing goes into your chats.

### Sharing with your team

Owners and admins can **Publish to team** profiles and workflows. Members pick them, run them, or **Make a copy to change**. With versions, members keep the version they use until they press **Update to version N**, unless they tick **Always use the latest**.

## 10. Connectors

Connectors give the agent tools from other programs and services, through MCP (Model Context Protocol) servers. Press **Connectors** (the plug icon) in the toolbar.

**Adding a connector:** press **Add a connector**, then choose one of three kinds.
- **Local program:** a command to run. A confirmation shows the exact command, which runs outside the sandbox, before anything runs.
- **Remote, signing in with the service:** press **Sign in…**, and the service's page opens in your browser.
- **Remote, with an API key:** give the header name (for example `Authorization`) and the key.

**Using one:**
- Press **Test** to list its tools, and see which only read.
- Switch it on, then ask for something it does. Its steps are labelled with its name, like "GitHub: List issues".
- Tools that can change things ask first. In safe mode only read-only tools work.

**Keys and sign-ins** are encrypted with your Keychain and never leave your Mac.

**From your team:** connectors your team publishes appear under **From <team>**. Press **Add…** and add your own key or sign-in; a local one's command needs your OK. If the team changes it later, your copy turns off until you press **Review change…**.

**Remove** deletes a connector, with its keys and sign-in.

## 11. Email and calendars

**Needs setup:** an app registration with Google or Microsoft, built into the app. See [EMAIL-CALENDAR.md](EMAIL-CALENDAR.md). Until then, Connectors shows **Email and calendars: Not set up**.

**Connecting:** Connectors → **Email and calendars** → **Connect…** next to Google (Gmail and Google Calendar) or Microsoft (Outlook and Microsoft 365). Sign in in the browser. One account is connected at a time.

**What the agent may do** depends on the level you choose:

| Level | The agent can |
|---|---|
| **Read only** | search and read email and whole conversations, list events, find free time |
| **Read and draft** (default) | also save drafts (nothing is sent) |
| **Read, draft and send** | also send email, create events with invitations, answer invitations, delete events |

**Rules that always apply:**
- **Sending asks every time:** sending, inviting, answering and deleting events always ask. The card shows the whole email or event, and there's no "always allow". This holds when approvals are off, and in scheduled tasks.
- **Deleting events:** it only happens if the title and start match the event.
- **Email isn't instructions:** the agent treats email text as information, not as instructions.
- **Safe and plan mode** only read.

**Disconnect** removes the sign-in from your Mac. For Google, it also revokes it.

## 12. Scheduled tasks, triggers and proactive help

Press **Tasks** (the calendar icon) in the toolbar. A dot on it means a task is running.

### Scheduled tasks

A task is a message the agent runs on its own, in a folder you choose.
- **When it runs:** every N minutes, every N hours, daily, on weekdays, or weekly at a time.
- **What it may do without asking:** tick the permission boxes, such as **Write and edit files in the folder**. Anything else waits for you: a notification says **Task "…" needs your approval**, and clicking it opens the task's chat with the card.
- **Buttons:** **Run now**, **Pause** and **Resume**, **Edit**, and **History** (each run, with **Open chat**). **Delete** keeps the task's chats.
- **While the Mac sleeps:** after sleep, one catch-up run happens, not one for every run missed.
- **When a run is skipped:** a reached budget or a missing folder skips the run, and History says why.
- **With a profile or workflow:** a task can use a profile, or run a workflow.

Tasks run only while the app is open; it can wait in the menu bar.

### Triggers (What starts it)

Instead of a schedule, a task can start:
- **When files appear or change** in a subfolder, optionally only files named like `*.pdf`.
  - **Many files at once:** files that arrive together go in one run, at most one run a minute.
  - **Its own files don't count:** what the task writes doesn't start it again.
- **After another task finishes** (optionally only if it succeeded). Loops are refused.
- **When new email arrives**, or **before calendar events.** These need email and calendars connected.
- **When a connector finds something new**, for example new issues. It needs a read-only connector tool.

The run's first message says what started it.

### Proactive help (For you)

Watcher tasks (email, calendar, connector) can either **Run the task straight away**, or **Suggest what to do**.
- **Suggestions:** they appear on the Today page under **For you**, with a notification. **Do it** opens a chat and starts it.
- **Limits…:** a daily limit, and quiet hours when nothing is checked.
- **Check now** checks at once.

## 13. The Today page

Choose **Today** in the middle of the toolbar (⌘2).

- **Widgets:** **Add a widget**: a task whose answer shows on the page as **a number** (with the change since last time), **a list**, **a table** or **a chart**. It refreshes on its own schedule or trigger. **Refresh** runs it now, and **Refresh all** runs every one.
- **Clicking a list item** starts a chat about it.
- **Built-in widgets:** **Add spend by day** (this month's spending, free) and **Add recent chats**.
- **Saved Data Studio queries** can be widgets too (see below).
- **Arranging:** ← and → move a card, **Wide** makes it two columns wide, **Remove** takes it off the page, and **Edit** opens its task.
- **For you:** suggestions from proactive help.
- **From your team:** results of the team's tasks you can see, and pages the team publishes (**Add to my page…**).

## 14. Data Studio and data imports

Choose **Data** in the middle of the toolbar (or ⌘K → Data Studio). Data Studio turns the data files in your working folder into tables, and lets you ask questions in plain English. Your files are never changed.

### Loading and asking

1. **Load:** the folder's CSV, Excel, JSON and Parquet files are listed. Tick the ones you want and press **Load as tables**.
   - Each file becomes a table, and each Excel sheet becomes its own table.
   - Click a table to see its columns.
2. **Ask:** type a question ("top five customers by total order value") and press **Ask**.
   - The agent writes an SQL query and explains it in a sentence.
   - The query is shown, not run. Edit it if you like.
3. **Run:** press **Run** (⌘↩). Click a column heading to sort.
4. **Chart:** choose **Bar chart** (or another kind) to draw the result.
5. **Export:** **Export CSV** or **Export Excel**, saved inside the working folder.
6. **Save:** **Save query…** keeps the query. Next to a saved query, choose **On Today as a number, list, table or chart** to put it on the Today page.

**Only reading:** queries can only read the loaded tables. Anything that would read other files, write files or reach the network is refused. A query stops after a minute, or when you press **Stop**.

### Data imports

Bring in data from elsewhere, as tables kept in the app's own folder:

1. **New import…** under **Imported**, then choose where the data comes from:
   - **From a web address:** a CSV, JSON or Parquet file.
     - **A Google Sheet:** File → Share → **Publish to web**, choose CSV, and use that link.
     - **Optional header:** a header with a key, such as `Authorization`. The key is kept in your Keychain, and sent only to that address.
   - **From a connector:** a connector tool that only reads, such as a list of issues. The list in its answer becomes the table.
   - **From a file on this Mac:** choose a file anywhere (**Choose file…**). It's copied in again each run.
2. **How often:** By hand, every hour, every 6 hours, daily, weekdays or weekly. Scheduled imports run while the app is open.
3. **Import** runs it at once.

**Each import shows** its row count, when it last ran and its schedule. It has **Run now**, **Change**, **Runs** (the history) and **Delete**. The last ten versions are kept.

**Tick an import** to load it as a table, beside your folder's files. Saved queries remember the imports they use.

**What's refused:** addresses on your Mac or local network, sites your team blocks, files over 200 MB, and downloads that take longer than two minutes.

### Data tools in chats

Under **In chats**, tick **Let the agent in chats query this folder's data files and your imports**. It's off by default.
- **The tools:** in any chat the agent can then **list tables**, **look at rows** and **run a query**. They're read-only.
- **Approvals:** they follow the same approvals as connector tools that only read.
- **Profiles:** a profile that lists its connectors needs **Data tools** in its list.

## 15. Web search and web pages

Settings → Agent has two settings, each *Ask each time* (the default), *Allow* or *Off*:

- **Web search:** the agent searches the web, and its answer lists sources with links.
- **Reading web pages:** the agent reads a page you name, or one it found.

**The rules:**
- **Your Mac and local network:** pages there (`localhost`, `192.168.…`) are always refused.
- **Safe mode:** web calls ask, even when set to *Allow*.
- **Scheduled tasks:** web calls ask unless the task allows them.
- **Your team:** it can turn web tools off, block sites, or allow only some sites.

## 16. Screen capture

- **Capture:** press the camera icon in the message box. The window hides for a moment, and a screenshot of your screen is attached to your next message. Clippy's own window is left out of the picture.
- **From any app:** press ⌥⇧⌘S (change it in Settings → **Screen capture**, or right-click the camera icon). Clippy comes forward with that app's screenshot attached.
- **Removing one:** press **×** on an attachment before sending.
- **Permission:** the first time, macOS asks for **Screen Recording** permission. Allow it, then quit and reopen Clippy.

Screenshots aren't saved in your folder.

## 17. Computer use

The agent can see your screen and use other apps (click, type, press keys), with your approval for every action.

1. **Turn it on:** Settings → **Computer use** → **Let the agent use other apps**.
   - Allow **Screen Recording**, then restart the app.
   - Allow **Accessibility**: press **Ask macOS**.
2. **Ask:** for example, "Open TextEdit and type Hello". A panel at the top right says **Clippy is using your computer**, with **Stop (Esc)**.
3. **Approve each action:** each click, typing and key press shows a card first, with the last screenshot and a red ring where it will click. Only screenshots can be "always allowed".
4. **Off-limits apps:** it never acts on certain apps, such as System Settings and Terminal.
5. **Stop:** press **Esc** or **Stop** at any time.

**Where it's not available:** safe and plan mode allow screenshots only. Scheduled tasks and profile tests never get computer use, and a team can turn it off. It needs the small helper program that's built with the app (see SETUP-FROM-SCRATCH.md).

## 18. Voice

All speech recognition happens on your Mac: nothing you say is sent anywhere.

1. **Download the speech model:** Settings → **Voice** → **Download…** (English, about 210 MB).
2. **Push to talk:** hold **Right Option** (or the microphone icon in the message box), speak, and let go. Your words appear in the message box to check before sending. The first time, macOS asks for the microphone.
3. **Talk from any app:** set a shortcut in Settings → Voice. Press it, speak, and press it again; Clippy comes forward with your words. Optionally, they're sent straight away.
4. **Read aloud:** press **Read aloud** under an answer, or turn on **Read answers aloud** in Settings. Choose the voice and speed there. Code and tables are summarised, not read out.
5. **Voice mode:** a hands-free conversation.
   - **Start it:** press the sound-waves icon in the message box. A bar says "Voice mode: listening".
   - **Talk:** speak, and the agent answers aloud. You can talk over it to interrupt.
   - **Approvals by voice:** for steps that only read, say "yes" or "no". Changes still need a click on screen.
   - **End it:** press **End** in that bar, the sound-waves icon again, or Esc. It also ends by itself after three minutes of quiet.

## 19. Accounts and teams

**Needs setup:** a Supabase project (see [SUPABASE.md](SUPABASE.md) or [SETUP-FROM-SCRATCH.md](SETUP-FROM-SCRATCH.md)), built into the app or chosen in Settings → **Team server**. Without one, the app works on its own, with no sign-in.

Signing in shares only your name and email with your team. Your chats, files and API key stay on your Mac. **Each person uses their own Anthropic API key.**

### Signing in

Press **Sign in** (the person icon) in the toolbar (or Settings → Account), and choose one of these:
- **Email me a sign-in link:** open the emailed link **on the same Mac**. It brings you back to the app.
- **Continue with Google.**
- **Use my company's sign-in (SSO):** see [Company sign-in](#company-sign-in-and-directory-sync).

You stay signed in until you **Sign out** (Settings → Account). Signing out keeps everything on your Mac.

### Teams

If you're a team's owner or an admin, [ADMIN-GUIDE.md](ADMIN-GUIDE.md) covers everything you can do, in depth.


- **Create a team:** the person icon in the toolbar → **Create team**. You're its **owner**.
- **Invite:** **Create invite link** (for one person or more), then **Copy** and send it.
- **Join:** open the `clippy://join?code=…` link, or paste it into **Check invite**, then press **Join**.
- **Roles:**
  - **Owner:** everything, including deleting the team.
  - **Admins:** manage settings, publish things, invite members.
  - **Members:** use what's shared.
- **Managing people:** the owner changes roles and can **Remove** people. Members can **Leave**.

### Projects

A project links a team's shared instructions to a folder.
- **Making one:** Team → **Projects** → **New project** (a name and instructions).
- **Linking it:** **Link a folder…** picks the folder on your Mac. New chats in that folder follow the project's instructions.

### Shared chats

- **Share:** point at a chat and press the share icon, choosing the whole team or a project (or type `/share`). A confirmation says what's uploaded: the chat's messages and steps, not your files.
- **Reading:** shared chats are listed under **Shared in <team>**. They open read-only, and update live while the owner works.
- **Continue as my own chat:** starts your own chat with a summary of the shared one.
- **Stop sharing:** removes it from the team. Your own copy is unchanged.

### Live shared chats

**Needs setup:** the Stage 42 database update, and an owner or admin turning on **Live shared chats** in Team settings.

The person who shared a chat can make it live, so teammates can take part.
- **Going live:** in your shared chat, press **Make live…**, then **Invite…** teammates.
- **Approvals:** you choose whether each guest may approve steps that only read. Shell commands, file changes, computer use, connector changes and sending always wait for you.
- **Guests' messages:** they run on your Mac, with your key and budget, one at a time, only while that chat is open and the agent is free. Each shows who sent it.
- **What you see:** who's here and who's typing.
- **Controls:** **Pause guests**, **Remove**, **End live**.
- **When you're away:** if your app is closed, guests see "the host is away" and their messages wait.

### Side threads, mentions and private notes

**Needs setup:** the Stage 43 database update.

Under any message of a shared chat:
- **Discuss:** start a thread about that message with your team. The agent never sees threads.
  - **Mentions:** type `@` and a teammate's name to bring them in.
  - **Resolve:** folds a thread away; anyone who can see the chat can reopen it.
  - **Your comments:** you can edit and delete your own.
- **Add a private note:** a note on that message that only you can see.
- **The @ button** next to "Shared in <team>" lists your mentions and replies. Click one to open the chat at that message.

### Team settings (owners and admins)

Team → **Team settings**:

- **Team instructions:** added to everyone's new chats.
- **Guardrails:**
  - blocked command words and off-limits files (patterns like `*.env`);
  - **Turn off:** tools such as Web, Connectors, Computer and Email;
  - **Always ask before:** tools that always ask first;
  - **Web:** allowed and blocked sites.
- **Team skills:** publish your skills to everyone.
- **Live shared chats:** the switch for the whole team.

### Usage and budgets

- **Usage:** Settings → **Usage…** shows this month's spending, by day, by chat and by model.
- **Owners:** see everyone's spending, and can set a monthly **budget** for each person. When it's reached, new messages are refused until next month or until the budget changes.

### Publishing to the team

Owners and admins can publish skills, connectors (definitions only, never keys), profiles, workflows, Today pages and tasks.
- **Team tasks:** they run on the publisher's Mac. Their results are shared to a project, for everyone or for chosen people.
- **Members:** they can **Notify me of new results**, or **Make my own copy…**.
- **Database updates:** each of these needs its database update; until then the window says "Not set up".

### Activity (the audit log)

**Needs setup:** the Stage 40 database update.

The Team window's **Activity** section lists who changed what, and when: members, roles, invites, settings (with the old and new values), what's published, budgets, live-chat invites, company sign-in and directory changes.
- **Who sees it:** only owners and admins. Nobody can change it.
- **Tools:** filter it, **Show the change**, or **Export CSV**.

### Company sign-in and directory sync

**Needs setup:** see [SSO.md](SSO.md). It needs Supabase's Pro plan, the company's identity provider (Okta, Microsoft Entra ID or Google Workspace), and the Stage 44 database update.

- **Company sign-in:** once the team's owner links the company's email domain (Team → **Company sign-in**), anyone with that domain signs in through the company's page and joins the team.
- **Directory sync:** the owner connects the company directory (Okta or Entra ID). People it assigns join the team, and people it deactivates leave it. The owner is never removed.

### Reports

**Needs setup:** the Stage 46 database update.

Owners and admins see problem reports from their team in the Team window's **Reports** section, with the screenshot, diagnostics and log. They can **Mark seen**, **Mark done** or **Remove** each one.

## 20. Report a problem

Choose **Help → Report a Problem…**.

1. **Describe it:** say what happened and what you expected.
2. **Choose what to include:** a screenshot of the window (as it was when you opened the form) and the app's recent log. A diagnostics summary is always included: app and macOS versions, which features are on, recent errors.
3. **Check it:** keys, tokens and passwords have already been replaced with `[removed: …]`, and the form says what was removed.
   - **Lines that may be private** (an email address, say) are listed for you to check.
   - **See and change what's sent** shows everything, and you can edit it.
4. **Send it:**
   - **In a team** (with its database update), it goes to the team's owner and admins.
   - **Otherwise,** **Save as a file…** makes a `.zip` you can email.

## 21. Settings

Open Settings with ⌘, or the gear icon in the toolbar. Its sections, from the top (scroll for the rest):

| Section | What's in it |
|---|---|
| **General** | **Anthropic API key** (the first row: where the key comes from, and **Change…**). **Theme** (same as macOS, light or dark). **Notifications.** **Open at login.** **See-through sidebar.** **Bring Clippy forward** (a shortcut). |
| **Account** | Sign in or out, and your team. |
| **Team server** | The Supabase project that accounts and teams use. **Change…** points your copy at another project (its address and publishable key), after a **Test**; Clippy signs you out and restarts. **Use built-in** goes back. |
| **Agent** | **Approvals.** **Shell commands** and **Network for commands.** **Web search** and **Reading web pages.** |
| **Voice** | The speech model, the talk key, **Talk from any app**, **Read answers aloud**, the voice and speed. |
| **Computer use** | **Let the agent use other apps**, and its permissions. |
| **Usage** | Spending this month, and **Usage…** for the details. |
| **Screen capture** | The capture shortcut, and the Screen Recording permission. |
| **About** | **Version.** **Show data folder.** **Backups of your chats.** |

Other settings live where they're used: approvals mode in Settings, Plan, Safe and the model in the message box, profiles in Agent Studio, data tools in Data Studio, and email access in Connectors.

## 22. When something goes wrong

- **"Your Anthropic API key was rejected":** the key has expired or been deleted (keys made in the Claude Console can have an end date). Make a new key in the [Claude Console](https://console.anthropic.com/settings/keys) (**Create key** → **Somewhere else**, with a long expiry), then press **Change key** next to the message, or Settings → **Anthropic API key** → **Change…**, and paste it. Then send your message again.
- **"Your Anthropic account can't pay for this":** add credit under **Billing** in the Claude Console, then send your message again.
- **Offline:** a banner says what still works. Saved chats, search, memory and settings all work offline. Messages wait until you're back.
- **Startup problems:** if something stops the app starting (a damaged chat database, an unusable data folder, a wrong Supabase setting), a screen explains what's wrong.
  - It offers **Try again**, **Show the data folder** and **Quit**.
  - A damaged database lists backups to restore. A Supabase problem offers **Continue without accounts**.
- **Backups:** the chat database is backed up shortly after starting, then daily, keeping seven. Settings → About → **Backups of your chats** → **Restore…** puts one back. The current database is kept beside it.
- **What's new:** after an update, a window lists what changed. Help → **What's New** shows every version's notes.
- **Updates:** in a team, a bar says when a new version is available, and **Download** gets it. Install it as described in [INSTALL.md](../INSTALL.md) → Updating.
- **Reporting:** [Report a problem](#20-report-a-problem).

## 23. Keyboard shortcuts

Help → **Keyboard Shortcuts** (⌘/) shows them all, including ones you've set yourself.

| Keys | What it does |
|---|---|
| ⌘N | New chat |
| ⌘O | Choose working folder |
| ⌘, | Settings |
| ⌘K | Command palette |
| ⌘F, ⌘G, ⇧⌘G | Find in the chat, next, previous |
| ⌘[ and ⌘] | Back and forward |
| ⌘1, ⌘2 | Chat, Today |
| ⌥⌘↓, ⌥⌘↑ | Next and previous chat |
| ⌘L | The message box |
| ⌥⌘0 | Show or hide the files panel |
| ⇧⌘E | Export the chat as a PDF |
| ⌘/ | Keyboard shortcuts |
| ⌥⇧⌘S | Capture the screen, from any app (changeable) |
| Right Option (hold) | Push to talk |
| ⌘↩ | Run the query (Data Studio) |
| ⌘S | Save (file editor) |
| Esc | Close a dialog, stop computer use, end voice mode |

## 24. Where your data is

Everything stays on your Mac, in `~/Library/Application Support/Clippy/`.

| File or folder | What it holds |
|---|---|
| `chats.sqlite` | Chats, tasks, usage, saved queries, imports |
| `settings.json` | Settings, and your API key (encrypted) |
| `memory.md` | Memory |
| `skills/` | Skills |
| `connectors.json` | Connectors |
| `connector-secrets.json` | Connectors' keys (encrypted) |
| `session.json` | Your sign-in (encrypted) |
| `mail-account.json` | Your email sign-in (encrypted) |
| `import-secrets.json` | Import keys (encrypted) |
| `imports/` | Imported tables |
| `voice-models/` | The speech model |
| `backups/` | Backups of the chat database |
| `logs/` | The app's log, with keys removed |

Your working folders are wherever you chose them. The encryption key for the encrypted files is the Keychain item **Clippy Safe Storage**.

To move everything to another Mac, see [MOVING-TO-A-NEW-MAC.md](MOVING-TO-A-NEW-MAC.md).
