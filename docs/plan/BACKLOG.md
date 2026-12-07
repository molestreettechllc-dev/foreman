# Backlog

Gaps from the end-to-end audit (docs/end-to-end-audit.md), highest priority first.

- Epic: Setup and health page. Check Claude Code, the foreman plugin, git and the GitHub CLI and their sign-ins on this machine, with guided fixes, so a new user never has to guess why nothing runs.
- Epic: Live run view. Stream each coordinator run's output into the UI, keep a run history, and show which task and worker is active.
- Epic: Permission requests in the Inbox. When an unattended run is denied a tool, file an Inbox item naming the command, with Allow for this project or Deny, instead of failing silently.
- Epic: Notifications. Tell me when something enters the Inbox, a run fails or an epic finishes, by browser push and one outbound channel such as a webhook or email.
- Epic: New project from scratch. Create the folder, git repo and GitHub repo, add the coordinator protocol and first PRD, all from All projects.
- Epic: Review before merge. Show the diff per task and per epic, the pull request, and test, milestone and CI results next to the Merge button.
- Epic: Keep it running. Install the server as a launchd or systemd service, and reattach to or safely stop coordinator runs after a restart.
- Bug: after a server restart the runner forgets running coordinators, so Stop cannot reach them and a second run can start once the heartbeat is three minutes old, lib/runner.js
- Epic: Edit the plan in the UI. Edit, reorder, add and remove tasks, reprioritise and delete backlog items, and pause, abandon or reopen an epic.
- Epic: Secrets for a project. Enter secrets once, hand them to runs without writing them to the repository, and clear the matching manual Inbox items.
- Epic: Phone layout. Collapse the sidebar on narrow screens, make dialogs and the task graph usable by touch, and add sign out and change password.
- Epic: Spend and usage. Record cost and tokens per run, total them per epic, project and day, and allow a daily cap.
- Epic: Commit and push from the UI. For projects set to commit by hand, show the pending change and commit it, and allow switching who commits.
- Epic: Deploy step. Define a deploy command per project, run it from the UI after merging, show the result, and link the after-deploy checks to it.
- Epic: Run projects on a remote box. Move a project to an SSH box with the lease, sync and secrets rules in docs/cloud.md.
- Idea: show the coordinator's answer to a message you send it, as a thread, not only as a status note
- Idea: attach screenshots and files to epics and Inbox replies
- Idea: make the worker pipeline from Settings take effect for every project, including ones with their own protocol copy
- Idea: infer task dependencies from shared files when Needs is missing, lib/deps.js
- Bug: the All projects button says "Scan ~/development" even when another scan folder is configured, web/src/views/Projects.tsx
- Bug: the native folder and file pickers exist only on macOS; offer an in-browser folder browser elsewhere
- Idea: add automated tests for the parsers, the Inbox rules, the runner and the merge flow
- Check: merge one real finished epic through the Merge button and confirm the pull request and branch protection behave
- Check: try an OpenRouter and a DeepSeek key on a small epic
