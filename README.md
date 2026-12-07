<div align="center">

# ◆ Foreman UI

**A control room for AI coding pipelines. You make the calls, the coordinator does the work.**

Epics, task graphs, one inbox for everything that needs you, and a merge button that only you can press.

[![Node 20+](https://img.shields.io/badge/node-%E2%89%A520-2f5d50)](https://nodejs.org)
[![Server dependencies: 0](https://img.shields.io/badge/server%20dependencies-0-2f5d50)](server.js)
[![License: Apache 2.0 + Commons Clause](https://img.shields.io/badge/license-Apache%202.0%20%2B%20Commons%20Clause-555)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png">
  <img alt="Project overview: what needs you, what runs next, and every epic" src="docs/screenshots/overview-light.png" width="900">
</picture>

</div>

Foreman UI is an independent companion to the [Foreman plugin](https://github.com/myrheimb/foreman) for Claude Code.
It reads and writes the plain Markdown files in a repository's `docs/plan/`, runs a coordinator for each of your
projects, and puts every decision in front of you. All screenshots show the made-up demo projects.

## Try it in a minute

```bash
git clone https://github.com/molestreettechllc-dev/foreman.git
```

```bash
cd foreman
```

```bash
npm run demo
```

Open <http://localhost:4400>. The demo copies three sample projects into a throwaway folder with its own settings.
Coordinators are switched off, so nothing runs and nothing is spent. No install step is needed: the built UI ships in `public/`.

## What you get

### See what blocks what

Every epic is a graph of tasks in waves. Tasks in the same wave run in parallel. Open a task to see its workers, files and log.

<img alt="Task graph with parallel waves, a failed review and a blocked task" src="docs/screenshots/task-graph.png" width="900">

### Never guess what it is waiting for

Decisions, manual steps, plan approvals, blocked tasks and finished phases land in one **Inbox**, each with the button or text box it needs. Reply, and it moves to "Sent" until the coordinator has applied it.

<img alt="Inbox with a decision and a manual action" src="docs/screenshots/inbox.png" width="900">

### Start work from a sentence, a PRD or your notes

<img alt="New epic dialog" src="docs/screenshots/new-epic.png" width="900">

Describe an epic, paste or upload a PRD, or upload rough notes and have a PRD written first. Queue epics in the backlog with one line, and they start as slots free up.

### Every project in one place

<img alt="All projects with pause and resume" src="docs/screenshots/all-projects.png" width="900">

Import a repository folder. If it has a Foreman plan it loads at once. If not, the coordinator reads the code and its history and builds one.

### You merge. Nothing else does

<img alt="Merge to main confirmation" src="docs/screenshots/merge.png" width="900">

A finished epic offers **Merge to main**. It opens or reuses a pull request and merges it through GitHub, so branch protection still applies. Coordinators are told never to merge or push the default branch.

### Choose how it thinks and where it signs in

<img alt="Claude access and remote box settings" src="docs/screenshots/settings.png" width="900">

Pick a model and effort for the coordinator, coder, reviewer and retriever. Your Claude login is used first, with OpenRouter, DeepSeek or an Anthropic API key as an option.

## How it works

```mermaid
flowchart LR
    you([You]) -->|replies, new epics, approvals| ui[Foreman UI]
    ui <-->|Markdown in docs/plan| repo[(Your repository)]
    server[Server loop<br/>every 10 s] -->|work to do?| coord[Coordinator<br/>claude -p]
    coord --> workers[retriever → coder → reviewer]
    coord <--> repo
    coord -->|questions, manual steps| ui
    you -->|Merge to main| gh[(GitHub)]
```

The plan files are the only state. The server starts a headless coordinator when there is something to do (a reply,
a ready task, a new epic, a free slot) and does not start it again until something changes.

## Set up your own

### Requirements

- Node 20 or newer, and git
- [Claude Code](https://claude.com/claude-code), signed in from a terminal: `claude auth login`
- The [Foreman plugin](https://github.com/myrheimb/foreman), installed in Claude Code
- For merging: the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`

### Local

```bash
node server.js
```

Open <http://localhost:4317>. The first run looks for projects in `~/development`. Add others from **All projects**.
The folder and file pickers use native dialogs on macOS; elsewhere, paste a path.

Then add the coordinator rules to each project: paste [PROTOCOL.md](PROTOCOL.md) into the repository's `CLAUDE.md`, or point to it from there.

### From your phone or another computer

```bash
node server.js set-password
```

Put a private network in front of it, for example Tailscale:

```bash
tailscale serve --bg 4317
```

Details and warnings: [docs/cloud.md](docs/cloud.md).

### A remote box

**Settings → Remote box (SSH)** registers a server and tells you what it is missing. Running projects on that box is
[not built yet](docs/cloud.md#not-built-yet).

### Model access

**Settings → Claude access.** The Claude login is the default. Keys for OpenRouter, DeepSeek or Anthropic are stored in
a file only your user can read and are never sent back to the browser. A fallback is used when the login fails or hits a
limit. The third-party endpoints follow each provider's published setup and have not been tested by this project.

## Command line and API

Scripts and agents can drive a running server:

```bash
npm link
```

```bash
foreman-ui status
```

```bash
foreman-ui project add ~/code/my-app
```

```bash
foreman-ui epic add my-app "Add CSV export to the reports page"
```

```bash
foreman-ui prd set my-app docs/prd.md
```

Without `npm link`, use `node bin/foreman-ui.js` in its place. Add `--json` for machine-readable output. For an agent,
give it a token that cannot approve or merge: `foreman-ui token create my-agent --scope write`, then set `FOREMAN_TOKEN`.
All commands, scopes and HTTP routes: [docs/api.md](docs/api.md).

## Files it reads and writes

| File in `docs/plan/` | Purpose |
|---|---|
| `PLAN.md`, `phases/*.md` | Foreman's plan: one file per epic |
| `BACKLOG.md` | Ideas and bugs. `- Epic: <title>. <details>` queues an epic |
| `QUESTIONS.md` | What the coordinator asks you, and your replies |
| `requests/*.md` | Epics you created in the UI |
| `foreman-ui.json` | This project's settings |
| `status.json` | The coordinator's heartbeat. Add it to `.gitignore` |

Task lines can end with `Needs: 1, 2.` and `Workers: retriever, coder, reviewer.` to shape the graph.

## Configuration

| Setting | Default | |
|---|---|---|
| `--port` | `4317` | |
| `--host` | `127.0.0.1` | Change only with a password set and a private network in front |
| `--allow-origin <url>` | none | For a proxy that rewrites the host name |
| `--repo <path>` | none | Open this repository first |
| `FOREMAN_UI_DATA` | `~/.foreman-ui` | Project list, keys, logs, audit trail |
| `FOREMAN_UI_SCAN_ROOT` | `~/development` | Where to look for projects |

Per project, in **Settings**: auto or manual mode, whether the coordinator approves its own plans, workers and epics at once,
permission mode, spend cap per run, runs per hour, and merge method.

## Where it falls short today

Starting a project from nothing and deploying it still need a terminal. The full walkthrough is in
[docs/end-to-end-audit.md](docs/end-to-end-audit.md), and the to-do list in [docs/plan/BACKLOG.md](docs/plan/BACKLOG.md).

## Safety

Coordinators run unattended and spend money. Defaults are conservative: permission mode `auto` (never bypass unless you
choose it), a spend cap per run, a runs-per-hour limit, plan approval required, and no merging without your click.
The server listens on `127.0.0.1` only. Without a password, anyone who can reach it can control it. These are
safeguards, not a sandbox: only point it at repositories you trust.

Only one coordinator runs on a repository at a time, even with several servers or after a restart. The lock covers
runs that Foreman UI starts on one machine, not a session you open by hand or another computer.

## Develop

```bash
cd web && npm install && npm run dev
```

The server has no dependencies. The front end is React, Tailwind and [shadcn/ui](https://ui.shadcn.com), built into `public/` with `npm run build`.

## License

[Apache 2.0 with the Commons Clause](LICENSE). You may use, change and share it, including at work. You may **not sell** it,
or a hosted or support service whose value comes mainly from it. If you redistribute it, keep the [NOTICE](NOTICE) and
credit *Foreman UI by Mole Street Tech LLC*. Because of the Commons Clause this is source-available, not an OSI-approved
open-source license.
