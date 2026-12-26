# Clippy

Clippy is a Mac app that puts an AI agent (Claude) to work inside one folder you choose. Ask it to read, write, organize, analyze or build things, and watch each step as it happens. It runs on your own Anthropic API key, and your chats, files and keys stay on your Mac.

![Clippy's main window: the agent found duplicate items on a bakery's menu, showing its steps, a table and its to-do list](docs/screenshots/chat.png)

## Features

### Chat with an agent that does the work
- Watch the agent's steps as it reads files, edits them, runs commands and searches the web.
- Answers can include tables, code with syntax highlighting, and charts.
- Copy an answer, have it read aloud, save it as a PDF, or fork the chat to try a different approach.
- Pick the model for each chat (Opus, Sonnet or Haiku) from the message box.

### Stay in control
- **Approvals:** see every file change as a before-and-after view, then approve it, edit it or reject it.
- **The folder is a fence:** the agent can't touch anything outside the folder you chose.
- **Plan mode:** the agent proposes a plan and changes nothing until you approve it.
- **Safe mode:** read-only.
- **Sandboxed commands:** shell commands run in macOS's sandbox, and each new website needs your OK.
- **Undo:** take back any message's file changes, and see uncommitted Git changes.

![An approval card: the agent asks before editing a file, and shows the change line by line](docs/screenshots/approval.png)

### Your files
- Preview text, Markdown, images and PDFs.
- Edit files in a built-in editor with a live Markdown preview.
- Leave comments on a file for the agent to act on.

### Teach it and extend it
- **Memory:** notes the agent reads in every chat. You can import them from another assistant, and it flags anything private first.
- **Skills:** add Anthropic's public skills (Word, PDF, PowerPoint, Excel and more) or your own.
- **Connectors:** connect other tools and services through MCP (Model Context Protocol) servers, either local or remote, using a sign-in or an API key.
- **Email and calendars:** Gmail and Google Calendar, or Outlook and Microsoft 365, with three access levels. Sending always asks first.

### Agent Studio
- **Profiles:** ready-made agents, each with its own instructions, model, tools, skills and connectors.
- **Helpers:** smaller agents that a profile hands work to.
- **Workflows:** a fixed series of steps, with checks along the way.
- **Testing:** test prompts, experiments scored against a rubric, version history, and a side-by-side playground.

![Agent Studio: two profiles, each with its own model, instructions and tools](docs/screenshots/agent-studio.png)

### Automate
- **Scheduled tasks:** on a schedule, or when files change, an email arrives, a calendar event is coming up, or a connector finds something new.
- **Proactive suggestions:** what to do next, shown on your Today page.
- **Today page:** live widgets showing numbers, lists, tables and charts.

![The Today page: a number, a bar chart, a list and a table, each kept up to date by a task](docs/screenshots/today.png)

### Data Studio
- Turn the folder's CSV, Excel, JSON and Parquet files into tables, and ask questions in plain English.
- It writes the SQL for you, draws charts, and exports results to CSV or Excel.
- Import data from web addresses, Google Sheets, connectors or files, on a schedule.

### Voice, screen and computer use
- Speech-to-text runs on your Mac (Whisper): hold a key to talk, or use hands-free voice mode.
- Capture your screen into a message, from any app.
- **Computer use:** the agent can operate other apps, with your approval for every click and keystroke.

### Teams (optional, with Supabase)
- Sign in with an email link, Google, or your company's sign-in (SSO), with directory sync.
- Teams with roles, shared projects and shared chats.
- **Live shared chats:** teammates join in real time. Side threads, @mentions and private notes.
- Team rules for the agent, spending budgets, an activity log, and publishing skills, profiles, workflows and pages to the whole team.

### Made for the Mac
- Light and Dark follow your Mac, and settings are grouped like System Settings.
- An optional see-through sidebar, keyboard shortcuts, and a menu bar icon.

<p>
  <img src="docs/screenshots/dark.png" alt="Clippy in Dark mode" width="49%">
  <img src="docs/screenshots/settings.png" alt="Clippy's Settings window" width="49%">
</p>

### Built to be dependable
- Works offline, checks for problems before starting, and backs up your chats every day.
- A built-in problem reporter that removes keys and passwords before anything is sent.

*The screenshots use sample data.*

## Requirements

macOS 13 or later on Apple Silicon, and an [Anthropic API key](https://console.anthropic.com/settings/keys).

## Build and run

```sh
npm install
npm run dev       # run it from the source
npm test          # unit tests, and rendering tests in tests/renderer
npm run dist      # build the .dmg (Apple Silicon) and install it in /Applications
```

Accounts and teams are optional: they need a Supabase project, set in `.env` (see `.env.example` and [docs/SUPABASE.md](docs/SUPABASE.md)) or in Settings → Team server.

## Documentation

- [User guide](docs/USER-GUIDE.md): every feature, and how to use it
- [Installing the app](INSTALL.md)
- [Setting it up from scratch](docs/SETUP-FROM-SCRATCH.md)
- [Admin guide](docs/ADMIN-GUIDE.md), for a team's owner and admins

## Built with

Electron, React, TypeScript, the Claude Agent SDK, SQLite, DuckDB, Supabase and Whisper, with about 480 automated tests.
