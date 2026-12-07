# Running Foreman UI away from your desk

## What works today

| Setup | What you get | What it needs |
|---|---|---|
| **Local** (default) | UI and coordinators on your machine, listening on `127.0.0.1` only | Node 20+, Claude Code |
| **Remote access** | Answer the Inbox and start epics from your phone or another computer | A login (`node server.js set-password`) plus a private network such as Tailscale, or Cloudflare Access. Your machine must be on. |
| **SSH box check** | Register a server, such as a cloud droplet, and see what it is missing | SSH key access |

## Remote access, step by step

1. Set a password (10 characters or more):

   ```bash
   node server.js set-password
   ```

2. Start the server as usual. It stays bound to `127.0.0.1`.
3. Publish it to your private network only. With Tailscale installed and signed in:

   ```bash
   tailscale serve --bg 4317
   ```

4. Open the address Tailscale prints, from any of your devices, and sign in.

Do **not** expose the server to the public internet with only the password in front of it. It can start paid
model runs and merge branches. Keep a private network or an identity proxy in front. If a proxy changes the
`Host` header, allow its address with `--allow-origin https://your.address`.

## Not built yet

These are the planned next steps. Nothing below works today.

- **Hub and agents.** One hosted UI; each machine runs an agent that connects out to it, so there are no open
  inbound ports and projects on a sleeping machine show as offline.
- **Move to cloud.** Per project: check that everything is pushed, list the secrets and data that git does not
  hold, define how the project builds on a clean box, then hand over a lease so only one machine runs its
  coordinators.
- **Sync job.** Fast-forward local branches from GitHub when they are only behind and clean. Never merge,
  rebase or force.
- **Anthropic cloud sessions** as a compute option, instead of a box you run yourself.

## Design rules for when it is built

- One machine owns a project's coordinators at a time.
- Coordinators never merge or push the default branch, and never force-push.
- The box gets repository access limited to the chosen repos, with branch protection on `main`.
- Secrets are entered once, never shown again and never written to a repository.
