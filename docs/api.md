# Command line and HTTP API

Everything the UI does goes through this API. The `foreman-ui` command is a small client for it.

## Setup

```bash
npm link
```

The server must be running (`node server.js`). The command talks to `http://localhost:4317` unless you pass `--url`
or set `FOREMAN_URL`.

## Commands

```
foreman-ui status                                    every project and what waits on you
foreman-ui project add <folder>                      import a repository (builds a plan if it has none)
foreman-ui project add <folder> --create             start a new, empty project
foreman-ui project show <project>
foreman-ui project pause|resume|remove <project>
foreman-ui epic add <project> "<what to build>"
foreman-ui epic add <project> --prd <file>
foreman-ui epic add <project> --notes <file>         write a PRD from notes first
foreman-ui epic add <project> "<title>" --queue      put it in the backlog
foreman-ui epic list <project>
foreman-ui prd get <project>
foreman-ui prd set <project> <file | ->
foreman-ui backlog list <project>
foreman-ui backlog add <project> idea|bug|check "<text>"
foreman-ui run|stop <project>
foreman-ui inbox [<project>]
foreman-ui reply <project> <Q-id> "<answer>"
foreman-ui note <project> "<message>"
foreman-ui approve <project> <phase>
foreman-ui merge <project> <phase> --yes
foreman-ui token create <name> [--scope read|write|admin] | list | revoke <name>
```

`<project>` is the id shown by `status`. `<phase>` is its number (`03`) or file name. Add `--json` to any command.
Exit codes: `0` done, `1` the server refused or something failed, `2` the command was typed wrong.

Project folders and files are read on the machine that runs the command and the server, so point the command at a
server on the same machine when you use `project add`.

### Example: an agent adding work

```bash
export FOREMAN_TOKEN=fm_...   # a write-scope token
foreman-ui project add ~/code/shop --create
foreman-ui prd set shop ./prd.md
foreman-ui epic add shop --prd ./prd.md --title "Checkout"
foreman-ui inbox shop --json
```

## Tokens and scopes

```bash
foreman-ui token create my-agent --scope write
```

The token is shown once. Only its hash is stored. Tokens are created and revoked on the server's machine; there is no
HTTP route for that.

| Scope | May |
|---|---|
| `read` | Look at projects, epics, the Inbox and documents |
| `write` | Also add and import projects, add epics and backlog items, update the PRD, pause, resume, run, stop |
| `admin` | Also everything that speaks for you: approve plans, answer the Inbox, send notes, merge, change settings, keys and boxes, remove projects |

A request that carries a token gets exactly that token's scope. Every change made with a token is written to the audit
log in the data folder.

**Important:** until you set a password (`node server.js set-password`), anything running on your machine can call the API
with no token at all, and that includes coding agents. Tokens limit an agent only once a password is set, or when the agent
runs somewhere it can reach the server only with its token. Coordinators are told not to call the API, which is an
instruction, not a barrier.

Adding an epic can start a paid coordinator run, so a `write` token can spend money.

## HTTP

Send `Authorization: Bearer <token>`. Bodies and replies are JSON. Errors are `{"error": "..."}` with a 4xx or 5xx status.
Project routes take `?project=<id>`; an unknown id is a `404`.

| Method and path | Body | Scope |
|---|---|---|
| `GET /api/projects` | | read |
| `GET /api/state?project=` | | read |
| `GET /api/files?project=`, `GET /api/file?project=&path=` | | read |
| `POST /api/projects/import` | `{path, create?}` | write |
| `POST /api/projects/{id}/pause`, `/resume` | | write |
| `POST /api/requests?project=` | `{kind: "prompt"\|"prd"\|"notes", text, title?}` | write |
| `DELETE /api/requests/{id}?project=` | | write |
| `POST /api/backlog?project=` | `{line}` or `{kind: "Epic", title, text?}` | write |
| `PUT /api/prd?project=` | `{text}` | write |
| `POST /api/runner/start?project=`, `/stop` | | write |
| `POST /api/questions/{Q}/answer?project=` | `{answer}` | admin |
| `POST /api/questions?project=` | `{question, kind, from, context}` | admin |
| `POST /api/phases/{file}/approve?project=` | | admin |
| `POST /api/phases/{file}/changes?project=` | `{notes}` | admin |
| `POST /api/phases/{file}/merge?project=` | `{branch?, method?, deleteBranch?}` | admin |
| `PUT /api/settings?project=` | partial settings | admin |
| `DELETE /api/projects/{id}` | | admin |
| `GET /api/fleet` | | read |
| `POST /api/fleet/heartbeat` (hub) | `{machine, platform?, url?, projects, holding}` | write |
| `POST /api/fleet/lease` (hub) | `{repo, machine, branch?, kind?: "coordinator"\|"manual", hours?, note?}`, answers `{ok, lease}` or `{ok: false, holder}` | write |
| `DELETE /api/fleet/lease` (hub) | `{repo, machine, kind?, branch?}` | write |
| `DELETE /api/fleet/leases/{id}`, `/api/fleet/machines/{name}` (hub) | | admin |

Any route that changes something and is not listed as `write` needs `admin`.
