# Can a project start and end in the UI?

Audit of 2026-12-07. Walkthrough: "a small web app with sign-in and payments, from an idea to live users",
checking each step against the code.

**Verdict: not yet.** For a repository that is already set up and signed in, day-to-day work can run from the UI.
Starting a project and shipping it still need a terminal or the Claude Code app.

| Stage | Step | In the UI today? |
|---|---|---|
| Set up | Install Claude Code, the foreman plugin and the GitHub CLI, and sign in to each | **No.** Terminal only. The readiness check exists only for SSH boxes. |
| Set up | Create the folder, `git init`, create the GitHub repo | **No.** You can only import something that exists. |
| Set up | Add the coordinator protocol to the repo | **No.** Copy it by hand (the runner points at it, interactive sessions do not). |
| Define | Describe the idea, upload a PRD or notes | Yes |
| Define | Answer planning questions, approve or send back the plan | Yes |
| Define | Edit a task, reorder or drop tasks, reprioritise or delete backlog items | **No.** Only add, approve, or ask for changes. |
| Build | Coordinator runs ready tasks, wakes on replies | Yes |
| Build | Watch what it is doing | **Partly.** A heartbeat line. No log or transcript viewer. |
| Build | A tool is blocked by the permission mode | **No.** The unattended run cannot prompt, and nothing turns a denial into an Inbox item. |
| Build | Provide secrets (database, payment keys) | **No.** Shown as a manual step; you do it elsewhere. |
| Build | `Commits: me` projects | **No.** You commit in a terminal, then press "I did it". |
| Build | Know that it needs you while you are away | **No notifications** of any kind. |
| Review | See the diff of a task or epic | **No.** |
| Review | See test, milestone or CI results | **No.** Only the coordinator's log lines. |
| Finish | Close a phase, merge to main | Yes (merge is untested against a real pull request) |
| Finish | Conflicts or failing checks at merge | **Partly.** The error is shown; fixing it is manual. |
| Ship | Deploy, see deploy status, roll back | **No.** |
| Ship | After-deploy checks | Yes, tick them off |
| Run | Server survives a reboot | **No.** Started by hand. |
| Run | Cost per run, per epic, per day | **No.** A cap per run exists, no totals. |
| Run | Work on a remote box | **No.** A box can only be checked. |
| Anywhere | Use it from a phone | **Partly.** Login works; the layout does not collapse on narrow screens, and there is no sign-out button. |

The to-do items are in [plan/BACKLOG.md](plan/BACKLOG.md), highest priority first.
