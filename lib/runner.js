// Keeps a coordinator running for every project that has work for one.
//
// A coordinator here is a headless `claude -p` run in the project folder. It follows the project's
// protocol file, works until nothing is runnable or it needs you, and exits. The runner starts the
// next run only when something changed that a coordinator could act on, so a project that is
// waiting on you costs nothing until you reply.
const { spawn } = require('child_process');
const creds = require('./credentials');
const lock = require('./lock');
const fs = require('fs');
const path = require('path');

const FRESH_RUNNING_MIN = 3;       // another session is already working if its heartbeat is this fresh
const COOLDOWN_MS = 5_000;
const MAX_RUN_MS = 90 * 60_000;
const DEFAULTS = { autoRun: true, permissionMode: 'auto', maxRunUsd: 5, maxRunsPerHour: 12 };

const LOG_DIR = path.join(require('./paths').DATA_DIR, 'logs');

function prompt({ protocolFile, wired, epic }) {
  return [
    'You are the Foreman coordinator for this repository, running unattended in auto mode. Nobody is watching this terminal, so never ask questions in chat.',
    `Read CLAUDE.md, then ${wired ? 'docs/plan/FOREMAN-UI.md' : protocolFile}, then docs/plan/foreman-ui.json, and follow them.`,
    'Order of work:',
    '1. Process every reply in docs/plan/QUESTIONS.md. Apply each answered question that lacks "Applied: yes" and add that line. Apply each open item with "From: you" (a note, a confirmation, or requested changes), then set its Status to answered.',
    '2. Turn every file in docs/plan/requests/ with "Status: new" into a phase. Its Kind says what the body is: "prd" is a finished PRD, "prompt" is a short description of what to work on, "import" asks you to bring an existing repository into Foreman (see the Import section of the protocol: reconstruct completed epics as closed phases, pending epics as phases or Epic: backlog lines, and put everything only the CEO can do or decide into QUESTIONS.md, then carry on with the first active epic), and "notes" is rough material (notes, research, a spec) that you first turn into a PRD, saved as docs/plan/prds/<request id>.md, and then plan from; add a "Prd:" line to the request pointing at it. Draft the phase the way /foreman:plan does, without asking in chat: add its line to PLAN.md and write phases/NN-slug.md with a Needs: and Workers: on every task so the task graph shows what blocks and what runs in parallel. Then set the request to "Status: planned" and add "Phase: NN-slug.md". If it cannot be done, set "Status: declined" and a "Reason:" line. If this repo has no PLAN.md yet, create it. Approve the phase yourself only if autoApprovePlans is true, otherwise leave it as a draft for the CEO.',
    '3. Run /foreman:next for the ready tasks, up to maxParallel at a time, and run phase gates as CEO.md describes if it exists. Keep going until nothing is runnable.',
    epic
      ? `3b. A backlog epic can be taken up now: id "${epic.id}", ${JSON.stringify(epic.title)} (the first line in docs/plan/BACKLOG.md that starts with "Epic:" or is an Idea marked as an epic). You decide. If its scope is clear enough to plan well, draft it as a phase as in step 2 and remove its line from BACKLOG.md. If a real question would change the plan (scope, a trade-off, something only the CEO knows), write a "Kind: decision" question with "From: coordinator (backlog epic: ${epic.id})" and leave the epic in the backlog; plan it once it is answered. Do not ask what you can decide yourself. Log those choices as Assumed or under Decisions.`
      : '',
    '4. When you need the human, write a question to QUESTIONS.md (Kind: decision or manual), mark the task Blocked, keep working anything else, and say in the status note what you wait for.',
    'Never merge into, or push to, the default branch (main or master), and never force-push. Work stays on the epic branch; the CEO merges each finished epic from the UI. Put a "Branch: <name>" line under Status in each phase file so the UI knows which branch carries it.',
    'Never call the Foreman UI server, its API or the foreman-ui command: approvals and replies come only from the human.',
    'Update docs/plan/status.json after every step. Exit when nothing more can run, or you are only waiting on the human.',
  ].filter(Boolean).join('\n');
}

// link (optional) is this server's place among several computers: see fleet-link.js.
function createRunner({ entries, getProject, protocolFile, link }) {
  const rec = new Map(); // repo path -> record

  const R = p => {
    if (!rec.has(p)) rec.set(p, { proc: null, baseline: undefined, nextAllowed: 0, fails: 0, runs: [], lastExit: null, lastEnd: null, lastError: '', startedAt: 0, tail: '', started: false });
    return rec.get(p);
  };

  // What a coordinator could act on right now, and a signature of it.
  function analyze(st) {
    const s = st.settings;
    const running = s.runningEpics && s.runningEpics.length ? st.phases.filter(p => s.runningEpics.includes(p.file)) : st.phases.filter(p => p.status === 'approved');
    const ready = running.filter(p => !p.closed).flatMap(p => p.tasks.filter(t => t.state === 'ready' || t.state === 'review_failed').map(t => `${p.file}:${t.n}`));
    const replies = st.questions.filter(q => (q.from === 'you' && q.status === 'open') || (q.from !== 'you' && q.status === 'answered' && !q.applied)).map(q => q.id + ':' + q.status);
    const closable = running.filter(p => !p.closed && p.tasks.length && p.tasks.every(t => t.done)).map(p => p.file);
    const drafts = s.autoApprovePlans ? st.phases.filter(p => p.status === 'draft').map(p => p.file) : [];
    const requests = (st.requests || []).filter(r => r.status === 'new').map(r => r.id);
    const nextItem = st.queue && st.queue.items.find(e => e.id === st.queue.nextId);
    const nextEpic = nextItem && !nextItem.asked ? nextItem.id : null;   // a question already open about it means: wait for the answer
    const sig = JSON.stringify({ ready, replies, closable, drafts, requests, nextEpic, cfg: [s.paused, s.mode, s.autoRun !== false, [...(s.runningEpics || [])].sort()] });
    return { sig, hasReplies: replies.length > 0 || requests.length > 0, actionable: replies.length > 0 || requests.length > 0 || !!nextEpic || ready.length > 0 || (closable.length > 0 && s.autoApprovePlans) || drafts.length > 0 };
  }

  const cfgOf = st => ({ ...DEFAULTS, ...Object.fromEntries(['autoRun', 'permissionMode', 'maxRunUsd', 'maxRunsPerHour'].filter(k => st.settings[k] != null).map(k => [k, st.settings[k]])) });

  function info(repo, st) {
    const r = R(repo);
    const cfg = st ? cfgOf(st) : DEFAULTS;
    r.runs = r.runs.filter(t => Date.now() - t < 3600_000);
    const other = r.proc ? null : lock.holder(repo);   // started by another server, or left by one that restarted
    return {
      heldBy: link ? link.holderOf(repo) : null, blocked: link ? link.refusal(repo) : '',
      enabled: cfg.autoRun !== false, running: !!r.proc || !!other, elsewhere: !!other,
      pid: r.proc ? r.proc.pid : other ? other.pid : null, since: r.proc ? new Date(r.startedAt).toISOString() : other ? other.startedAt : null,
      authError: !!r.authError, lastExit: r.lastExit, lastEnd: r.lastEnd ? new Date(r.lastEnd).toISOString() : null, lastError: r.lastError, tail: r.tail,
      provider: r.provider || 'login', usingFallback: !!(r.fallbackUntil > Date.now()), runsLastHour: r.runs.length, nextAllowed: r.nextAllowed > Date.now() ? new Date(r.nextAllowed).toISOString() : null,
    };
  }

  // False when another machine or coordinator holds this repository. A promise when a hub has to be asked.
  function start(entry, st, why) {
    if (!link) return startHere(entry, st, why);
    const repo = entry.path, r = R(repo);
    if (r.claiming) return false;
    const go = ok => {
      if (!ok || r.proc) return false;
      let started = false;
      try { started = startHere(entry, st, why); }
      finally { if (!started) link.release(repo); }
      return started;
    };
    const claimed = link.claim(repo, { localOnly: !!st.settings.localOnly });
    if (typeof claimed === 'boolean') return go(claimed);
    r.claiming = true;
    return claimed.then(go).finally(() => { r.claiming = false; });
  }

  function startHere(entry, st, why) {
    const repo = entry.path, r = R(repo), cfg = cfgOf(st);
    const held = lock.acquire(repo);
    if (!held) return false;
    try { launch(entry, st, why, repo, r, cfg, held); }
    catch (e) { lock.release(held); throw e; }
    return true;
  }

  function launch(entry, st, why, repo, r, cfg, held) {
    const done = () => { lock.release(held); link?.release(repo); };
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const logFile = path.join(LOG_DIR, entry.id + '.log');
    const out = fs.openSync(logFile, 'a');
    const wired = fs.existsSync(path.join(repo, 'docs', 'plan', 'FOREMAN-UI.md'));
    const next = st.queue && st.queue.items.find(e => e.id === st.queue.nextId && !e.asked);
    const args = ['-p', prompt({ protocolFile, wired, epic: next }), '--permission-mode', cfg.permissionMode, '--max-budget-usd', String(cfg.maxRunUsd)];
    const model = st.settings.models && st.settings.models.coordinator;
    if (model && model !== 'inherit') args.push('--model', model);
    const effort = st.settings.effort && st.settings.effort.coordinator;
    if (effort) args.push('--effort', effort);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDECODE$|^CLAUDE_CODE_/.test(k)));
    if (process.platform !== 'win32') env.PATH = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(':');
    // Login first. If it failed or hit a limit recently and a fallback is set, use the fallback for a while.
    const cs = creds.settings();
    const provider = r.fallbackUntil > Date.now() && cs.hasFallback ? cs.fallback : cs.provider;
    Object.assign(env, creds.envFor(provider));
    r.provider = provider;
    fs.writeSync(out, `\n=== ${new Date().toISOString()} start (${why}) permission=${cfg.permissionMode} model=${model || 'inherit'} via=${provider} ===\n`);
    let proc;
    try { proc = spawn('claude', args, { cwd: repo, env, stdio: ['ignore', out, out] }); }
    catch (e) { fs.closeSync(out); done(); r.lastError = `Could not start claude: ${e.message}`; r.fails++; r.nextAllowed = Date.now() + 5 * 60_000; return; }
    if (proc.pid) lock.setPid(held, proc.pid);
    r.proc = proc; r.startedAt = Date.now(); r.started = true; r.runs.push(Date.now()); r.lastError = '';
    const killer = setTimeout(() => proc.kill('SIGTERM'), MAX_RUN_MS);
    proc.on('error', e => {
      r.lastError = `Could not start claude: ${e.message}`;
      if (!proc.pid) { clearTimeout(killer); try { fs.closeSync(out); } catch {} r.proc = null; r.fails++; r.nextAllowed = Date.now() + 5 * 60_000; done(); }   // never started, so no exit event follows
    });
    proc.on('exit', (code, sig) => {
      clearTimeout(killer); try { fs.closeSync(out); } catch {}
      done();
      r.proc = null; r.lastExit = code == null ? sig : code; r.lastEnd = Date.now();
      let tail = ''; try { const b = fs.readFileSync(logFile, 'utf8'); tail = b.slice(-1500); } catch {}
      r.tail = tail;
      if (code === 0) { r.fails = 0; r.lastError = ''; r.authError = false; r.nextAllowed = Date.now() + COOLDOWN_MS; }
      else if (r.stopped) { r.stopped = false; r.nextAllowed = Date.now() + COOLDOWN_MS; }
      else if (/not logged in|please run \/login|invalid api key|usage limit|rate limit|limit reached/i.test(tail.slice(-600)) && creds.settings().hasFallback && r.provider === creds.settings().provider) {
        // The login failed or ran out. Retry on the fallback now, and keep using it for an hour before trying the login again.
        r.fallbackUntil = Date.now() + 3600_000; r.fails = 0; r.lastError = ''; r.nextAllowed = Date.now() + 2000;
      }
      else if (/not logged in|please run \/login|invalid api key/i.test(tail.slice(-600))) {
        r.authError = true; r.fails++; r.nextAllowed = Date.now() + 30 * 60_000;
        r.lastError = 'Claude Code is not logged in on this Mac, so an unattended coordinator cannot start.';
      }
      else { r.fails++; r.nextAllowed = Date.now() + Math.min(30 * 60_000, 30_000 * 2 ** r.fails); r.lastError = `The run ended with ${code == null ? sig : 'exit ' + code}. Last output:\n${tail.trim().split('\n').slice(-6).join('\n')}`; }
    });
  }

  function consider(entry) {
    const repo = entry.path, r = R(repo);
    if (r.proc || r.claiming) return;
    const st = getProject(entry.id).state();
    const nq = st.queue && st.queue.items.find(e => e.id === st.queue.nextId);
    const newReq = (st.requests || []).some(r => r.status === 'new') || !!(nq && !nq.asked);
    if (!st.hasPlan && !newReq) return;
    const cfg = cfgOf(st);
    if (cfg.autoRun === false || st.settings.paused || st.settings.mode === 'manual') return;
    if (st.phases.length && st.phases.every(p => p.closed) && !newReq) return;
    const { sig, actionable, hasReplies } = analyze(st);
    const c = st.coordinator;
    // First look at this project since the server started: if it is parked (waiting, idle, done) leave it alone
    // until something changes. A heartbeat that says "running" but went quiet means a run died, so go.
    if (r.baseline === undefined) {
      const parked = c && ['waiting', 'idle', 'done', 'paused'].includes(c.state);
      r.baseline = parked && !hasReplies ? sig : null;   // a reply nobody processed always wakes it
    }
    if (!actionable || sig === r.baseline) return;
    if (Date.now() < r.nextAllowed) return;
    if (r.runs.filter(t => Date.now() - t < 3600_000).length >= cfg.maxRunsPerHour) return;
    if (c && c.state === 'running' && (Date.now() - Date.parse(c.updated)) / 60000 < FRESH_RUNNING_MIN) return; // someone else is on it
    const took = ok => { if (ok) r.baseline = sig; };            // if another run holds the repo, look again later
    const res = start(entry, st, 'work available');
    if (typeof res === 'boolean') took(res); else res.then(took, err => { r.lastError = String(err.message || err); });
  }

  function tick() { for (const e of entries()) { try { consider(e); } catch (err) { R(e.path).lastError = String(err.message || err); } } }

  return {
    tick, info,
    // "Run now": ignore the signature, honour pause and manual mode.
    runNow(entry) {
      const st = getProject(entry.id).state(), r = R(entry.path);
      if (r.proc) throw new Error('A coordinator is already running for this project');
      if (st.settings.paused) throw new Error('The project is paused. Resume it first.');
      r.nextAllowed = 0; r.fails = 0; r.authError = false;
      const finish = ok => {
        if (!ok) throw new Error((link && link.refusal(entry.path)) || 'Another coordinator is already working on this repository. Stop it first, or wait for it to finish.');
        r.baseline = analyze(st).sig;
      };
      const res = start(entry, st, 'started by you');
      return typeof res === 'boolean' ? finish(res) : res.then(finish);
    },
    stop(entry) { const r = R(entry.path); if (r.proc) { r.stopped = true; r.proc.kill('SIGTERM'); } else lock.stopHolder(entry.path); },
    stopAll() { for (const r of rec.values()) if (r.proc) { r.stopped = true; r.proc.kill('SIGTERM'); } },
  };
}

module.exports = { createRunner, DEFAULTS };
