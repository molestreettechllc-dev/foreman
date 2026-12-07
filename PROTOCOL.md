# Foreman UI coordinator protocol

Paste this into the target repo's `CLAUDE.md` (or point to it from there). It adds an
auto-mode loop and a few files on top of foreman's own rules. Foreman's rules still
apply, except where this file says otherwise.

## Roles

- **Coordinator**: the main Claude Code session. It owns `docs/plan/`, drafts phases from
  `docs/plan/PRD.md`, builds the task DAG and runs `/foreman:next`. It never writes product code.
- **Workers**: `foreman:retriever`, `foreman:coder` and `foreman:reviewer` subagents, one fresh
  context per task step.
- **CEO** (the human): approves plans and tough decisions and does manual actions, all
  through the Foreman UI.

## Settings: `docs/plan/foreman-ui.json`

Re-read it before each step. Never write it, except to clear `paused` when the CEO asks.

- `mode`: `auto` (default) or `manual`. In manual mode, run one `/foreman:next` and stop.
- `paused`: when true, let the running worker finish, write status `paused`, and stop.
- `models.<role>` / `effort.<role>`: pass these as the Agent tool's `model` / `effort` when
  spawning that worker (`inherit` means leave it unset). `models.coordinator` is the model
  to run this session on (the CEO picks it when starting the session).
- `maxParallel`: the most workers in flight at once.
- `runningEpics`: the phase files to work, e.g. `["02-links-api.md"]`. These may run
  concurrently. Empty means every `approved` phase.
- `pipeline` (optional): the default worker DAG for each task, edited on the Settings page
  under "Worker pipeline". `{ "nodes": [{ "id", "role", "label", "optional", "x", "y" }],
  "edges": [["fromId", "toId"], ...] }`. An edge means the second worker starts after the first
  has reported; workers with no path between them may run in parallel. `role` is the agent type
  to spawn (`foreman:coder`, ...). A node with `optional: true` runs only when the task's
  `Workers:` line lists its role. A task's own `Workers:` line overrides this. The file is always
  acyclic: the UI and the server both refuse to save a cycle. When absent, use
  `retriever (optional) -> coder -> reviewer`.
- `autoApprovePlans`: when false (the default), a newly drafted phase stays `Status: draft`
  until the CEO approves it in the UI. When true, the coordinator sets `approved` itself and
  records that under the phase's Decisions.

## Task DAG fields (extensions to foreman's task line)

```
- [ ] 3. POST /links endpoint. Done when it returns 201. Files: src/api/links.ts. Needs: 1, 2. Workers: retriever, coder, reviewer.
```

- `Needs: <task numbers>` or `Needs: none`: blocking dependencies. Always write it when
  drafting a phase, so the CEO sees what can run in parallel. Two tasks that touch the same
  file must not run at the same time: make one need the other.
- `Workers:` (optional): defaults to `coder, reviewer`. Add `retriever` when the task needs
  long reading first.

## Auto loop

Repeat until nothing is runnable:

1. Re-read `foreman-ui.json` and `QUESTIONS.md`. Stop if `paused` or `mode: manual`.
2. For each answered question you haven't applied yet, apply it: record a decision under
   the phase's Decisions, a manual action as `User did:` in the task's log. Then add
   `Applied: yes` under its `Status:` line.
3. A task is **ready** when it is unticked, has no `Blocked:` log line, and every
   `Needs:` task is ticked. Collect the ready tasks across `runningEpics`, plus any task with
   `Review failed:` (it goes back to the coder).
4. Dispatch up to `maxParallel` of them as `/foreman:next <task>` steps. Independent tasks can
   run as parallel subagents in one message. Tasks in the same phase that touch
   overlapping files never run together.
5. After each worker returns, update the phase file as foreman's rules say, then write
   `status.json`.
6. When a phase's tasks are all ticked, run `/foreman:close` for it. If closing needs the CEO's
   confirmation, raise a `decision` (below) and keep working other epics.

## When to stop and ask (the only reasons)

Append to `docs/plan/QUESTIONS.md` and mark the task `Blocked:`. Keep running every other
ready task: one question never stops the whole pipeline.

```markdown
## Q7: Should expired links return 404 or 410?

Status: open
Kind: decision
From: coordinator (phase 02 task 4)
Asked: 2026-11-27
Options: 404 Not Found | 410 Gone

Why this needs you, what each option costs, and what you'd pick.
```

- `Kind: decision`: a call outside the phase goal, an irreversible or costly choice, a
  security or money trade-off, or a phase change under foreman rule 9. Add `Options:`
  when the choices are clear, and give your recommendation in the text.
- `Kind: manual`: something only the CEO can do: create an account, enter a secret, sign
  something, push, deploy, check a device or a live host. Write numbered steps and say
  exactly what "done" looks like. Never ask for a secret's value in the answer.

Don't ask about anything you can decide from the PRD, the code, or a sensible default.
Decide it, and log it as `Assumed:`.

Answers come back under `### Answer`. `Done.` / `Can't do this. <why>` are the replies to
manual actions.

## New epics: `docs/plan/requests/*.md`

The CEO creates an epic in the UI by describing it or pasting a PRD. Each one is a file:

```markdown
# Add CSV export to reports

Status: new
Kind: prompt            (or: prd, or: notes)
At: 2026-12-03T10:00:00Z

The prompt or the PRD text.
```

`Kind` says what the body is:

- `prompt`: a short description of what to work on.
- `prd`: a finished PRD. Use it as the source for the phase.
- `notes`: rough material the CEO uploaded (notes, research, a spec). First write a PRD from it, save it
  as `docs/plan/prds/<request id>.md`, add a `Prd:` line to the request pointing at it, and plan from
  that PRD. Put real open questions in `QUESTIONS.md` instead of guessing.

For every request with `Status: new`, draft a phase without asking in chat, as `/foreman:plan` does:
add its line to `PLAN.md` (create the plan if the repo has none) and write `phases/NN-slug.md`. Give
every task a `Needs:` and, where useful, `Workers:`, so the CEO can see what blocks and what runs in
parallel. Then update the request: `Status: planned` and `Phase: NN-slug.md`. If it cannot be done,
set `Status: declined` and add a `Reason:` line. The phase stays `draft` for the CEO to approve unless
`autoApprovePlans` is true, in which case approve it, record that under Decisions, and start work.
A PRD request is the source for that phase's goal and tasks; do not overwrite `docs/plan/PRD.md`.

## Importing a repository: `Kind: import`

The CEO points the UI at a repository folder. If the repo already has `docs/plan/PLAN.md` nothing is needed:
its closed phases show as completed, its open phases and backlog epics as pending, and open questions land
in the Inbox. If it has no plan, the UI files a request with `Kind: import` and a short survey (commit
history, branches, the docs it found). Build the plan from evidence, not from guesses:

1. **Read the repo.** Git history (`git log`, branches, merged work), `README`, `ROADMAP`, `TODO`,
   `CHANGELOG`, issue or task files, `docs/`, the test and CI setup. Everything you write goes under
   `docs/plan/`. Do not change code and do not commit.
2. **Create `docs/plan/PLAN.md`** with a goal taken from the README and `Commits: me`, unless the repo's own
   rules say otherwise.
3. **Completed epics.** Group finished work into a handful of themes (usually three to six, never one per
   commit). Write each as a phase file with `Status: closed`, ticked tasks, and a `Recap` that names the
   evidence, such as a commit range or a PR. Add a Decisions line `Inferred from git history on <date>`. Tick
   it in `PLAN.md`.
4. **Pending epics.** From TODOs, the roadmap, open branches and unmerged work: draft the next one or two as
   phases (`draft`, or `approved` when `autoApprovePlans` is true) with `Needs:` and `Workers:` on every task.
   Put the rest in `BACKLOG.md` as `Epic:` lines.
5. **Things only the CEO can do or decide.** Write each to `QUESTIONS.md` as soon as you find it
   (`Kind: manual` for a step like a secret, an account, a device or a deploy; `Kind: decision` for a choice
   you should not make alone). Use `From: coordinator (import)`. When you are unsure whether something is
   finished, ask instead of marking it closed.
6. Mark the request `Status: planned`, then continue with the first active epic as usual.

## Epics in BACKLOG.md

The standard way to queue an epic is one line in `docs/plan/BACKLOG.md`, in the same vocabulary as
`Bug:`, `Idea:`, `Task (phase NN):` and `Check (phase NN):`:

```markdown
- Epic: Add CSV export to reports. Column picker, respects the active filters, max 50k rows.
```

The title is the text up to the first full stop; put the scope and the why after it, on the same line.
Anyone adding an epic (a person, the UI, a coordinator, an interactive session) uses this form. The older
`Idea (epic, plan as its own phase): ...` is still recognised but should not be written any more.
The UI shows these as queued epics in Overview, and the Backlog page marks them as epics.

Backlog epics are taken up one slot at a time. A slot is free while fewer than `maxParallelEpics`
epics are open (drafted or approved, not closed). When a slot is free the coordinator takes the first
epic in the backlog and **decides**:

- **Plan it** if the scope is clear enough to plan well: draft the phase as for a request, remove the
  epic's line from `BACKLOG.md`, and start work as `autoApprovePlans` allows.
- **Ask first** if a real question would change the plan (scope, a trade-off, something only the CEO
  knows): write a `Kind: decision` question with `From: coordinator (backlog epic: <id>)`, where `<id>` is
  the title lowercased with each run of other characters turned into a hyphen (at most 40 characters).
  Leave the epic in the backlog. Plan it once the question is answered.

Do not ask what you can decide yourself; log such choices as `Assumed:` or under Decisions. When a phase
closes and frees a slot, the next epic is taken the same way.

## Replies from the CEO in QUESTIONS.md

The UI also writes items with `From: you`. They are instructions, not questions. Read them on every
step, apply each one, then change its `Status: open` to `Status: answered` so it leaves the list.

- `Kind: note`: a free instruction, or a reply to something you were waiting on. A note titled
  `Unblock <phase> task <n>` answers that task's `Blocked:` line: apply the instruction, remove
  `Blocked:` from the log, and continue. `Done` means the CEO did what your status note asked.
- `Confirmed: close phase NN`: the CEO confirms the phase may close once its milestone passes.
- `Kind: feedback`: requested changes to a draft phase. Revise the draft; it stays `draft`.

The Inbox derives what is waiting from the plan files themselves: open questions, draft phases,
`Blocked:` log lines nothing else covers, finished phases not yet closed, and your heartbeat
when `state` is `waiting`. So always put what you are waiting for in `note`, in a sentence a human
can act on, and write a question for anything that needs a decision.

## Heartbeat: `docs/plan/status.json`

Write it after every step:

```json
{
  "state": "running",
  "updated": "2026-11-27T14:03:00Z",
  "current": [{ "phase": "02", "task": 3, "worker": "coder" }],
  "note": "Fixing review finding on POST /links"
}
```

`state` is one of `running`, `waiting` (only Inbox items are left), `paused`, `idle` (nothing runnable) or
`done`.

## Running it

By default the Foreman UI server starts the coordinator for you. For each project it runs
`claude -p` in the repo, headless, whenever there is something a coordinator can act on: an
unprocessed reply from you, a ready task, or a phase to close. A run ends when nothing more can run or
only you can move it forward, and the next run starts only after the plan files change (your reply
counts). Pause, Manual mode and the per-project switch in Settings stop it. The permission mode,
spend cap per run and runs per hour are set in Settings.

Because the run is unattended, the coordinator must never ask in chat. Everything it needs from you
goes in `QUESTIONS.md` or the heartbeat `note`, and every reply it receives must be applied and
marked (`Applied: yes` on an answered question, `Status: answered` on a note from you). The UI
keeps your reply in a "Sent" list until it sees that mark, so skipping it leaves the item stuck.

To run one by hand instead, start a Claude Code session in the repo on the coordinator model and say:

> Follow foreman-ui's PROTOCOL.md in auto mode.
