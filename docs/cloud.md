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

## Several computers

One server is the **hub**. Run shared projects there and open its address from any device: every browser sees the
same state and updates live. Any other computer can run its own server and **join** the hub, for work that has to
happen on that machine.

On the hub:

```bash
node bin/foreman-ui.js token create laptop --scope write
```

On the other computer, then restart its server:

```bash
node bin/foreman-ui.js fleet join https://hub.example.ts.net --token <token> --name laptop
```

- Before a joined machine starts a coordinator it asks the hub for a lock on the repository. The hub refuses if
  another machine holds it. Repositories are matched by their `origin` address, or by folder name without one.
- If the hub cannot be reached, shared projects do not start. A project with **Only on this machine** switched on
  (Settings) never asks.
- A running coordinator renews its lock. If the machine disappears, the lock expires after 10 minutes.
- Before working in a repository by hand, claim it, and release it when done. `--branch` locks one branch.
  Coordinators lock the whole repository.

  ```bash
  node bin/foreman-ui.js claim ~/code/shop --hours 4
  ```

  ```bash
  node bin/foreman-ui.js unclaim ~/code/shop
  ```

- The **Machines** page shows who is online, what each is running and every lock. On the hub you can release a
  lock left behind.
- Add shortcuts to other tools on your private network (they show on the Machines page):

  ```bash
  node bin/foreman-ui.js link add "Image queue" https://gpu.example.ts.net:8188
  ```

What the lock does not do: it cannot stop a session that never claimed, and it does not move or sync files. A
joined machine's token has `write` scope, so give one only to computers you control. Joined machines running on
Windows have not been tested.

## Not built yet

These are the planned next steps. Nothing below works today.

- **Move to cloud.** Per project: check that everything is pushed, list the secrets and data that git does not
  hold, define how the project builds on a clean box, then move its coordinators there.
- **Sync job.** Fast-forward local branches from GitHub when they are only behind and clean. Never merge,
  rebase or force.
- **Anthropic cloud sessions** as a compute option, instead of a box you run yourself.

## Design rules for when it is built

- One machine owns a project's coordinators at a time.
- Coordinators never merge or push the default branch, and never force-push.
- The box gets repository access limited to the chosen repos, with branch protection on `main`.
- Secrets are entered once, never shown again and never written to a repository.
