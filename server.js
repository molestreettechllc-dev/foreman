#!/usr/bin/env node
// Foreman UI — local, zero-dependency server.
// Usage: node server.js [--repo /path/to/repo] [--port 4317]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { DATA_DIR, SCAN_ROOT } = require('./lib/paths');
const { parsePlan, parsePhase, parseQuestions, parseBacklog, parseRequest } = require('./lib/parse');
const { deriveInbox, openChecks } = require('./lib/inbox');
const { createRunner, DEFAULTS: RUNNER_DEFAULTS } = require('./lib/runner');
const { parseBacklogEpics, epicQueue, formatEpicLine } = require('./lib/queue');
const { mergeInfo, mergeEpic, fetchRemote } = require('./lib/merge');
const credentials = require('./lib/credentials');
const hosts = require('./lib/hosts');
const tokens = require('./lib/tokens');
const { createLink } = require('./lib/fleet-link');
const links = require('./lib/links');
const repoLock = require('./lib/lock');

const os = require('os');
const { execFile } = require('child_process');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(arg('--port', process.env.PORT || 4317));
const PUBLIC = path.join(__dirname, 'public');
const HOME = os.homedir();
const REGISTRY = path.join(DATA_DIR, 'projects.json');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');

const { DEFAULT_PIPELINE, validatePipeline } = require('./lib/dag');
const DEFAULT_SETTINGS = {
  pipeline: DEFAULT_PIPELINE, // default worker DAG per task, edited on the Settings page
  models: { coordinator: 'opus', coder: 'sonnet', reviewer: 'sonnet', retriever: 'haiku' },
  effort: { coordinator: 'high', coder: 'medium', reviewer: 'high', retriever: 'low' },
  maxParallel: 3,
  mode: 'auto',            // auto: coordinator loops /foreman:next itself; manual: waits for you
  localOnly: false,        // this project only ever runs on this machine, so it never asks the hub
  paused: false,           // CEO kill-switch: coordinator finishes the running worker, then stops
  autoApprovePlans: false, // when true the coordinator approves its own phase drafts
  mergeMethod: 'merge',    // how the CEO's Merge to main click merges: merge | squash | rebase
  deleteBranchOnMerge: false,
  maxParallelEpics: 1,     // backlog epics are planned only while fewer than this many epics are open
  runningEpics: [],
  ...RUNNER_DEFAULTS,      // autoRun, permissionMode, maxRunUsd, maxRunsPerHour
};

const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
function write(f, s) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, s);
  fs.renameSync(tmp, f); // atomic: foreman never sees a half-written file
}
const today = () => new Date().toISOString().slice(0, 10);

let runnerInfo = () => null;   // set once the runner exists (it needs makeProject, state() needs it)

function makeProject(REPO) {
  const PLAN = path.join(REPO, 'docs', 'plan');
  const p = (...xs) => path.join(PLAN, ...xs);
  const safePhaseFile = f => /^\d{2}-[\w.-]+\.md$/.test(f) && fs.existsSync(p('phases', f));

  function readSettings() {
    const s = read(p('foreman-ui.json'));
    if (!s) return DEFAULT_SETTINGS;
    try {
      const j = JSON.parse(s);
      return { ...DEFAULT_SETTINGS, ...j, models: { ...DEFAULT_SETTINGS.models, ...j.models }, effort: { ...DEFAULT_SETTINGS.effort, ...j.effort } };
    } catch { return DEFAULT_SETTINGS; }
  }

  function state() {
    const planMd = read(p('PLAN.md'));
    const plan = planMd ? parsePlan(planMd) : null;
    let phaseFiles = [];
    try { phaseFiles = fs.readdirSync(p('phases')).filter(f => f.endsWith('.md')).sort(); } catch {}
    const phases = phaseFiles.map(f => {
      const ph = parsePhase(read(p('phases', f)), f);
      const entry = plan && plan.phases.find(x => x.file === f);
      ph.closed = entry ? entry.closed : ph.status === 'closed';
      if (ph.closed) ph.merge = mergeInfo(REPO, f, ph.raw);   // read-only, from local git refs
      return ph;
    });
    // Phases listed in PLAN.md whose file isn't written yet still count as epics.
    if (plan) for (const e of plan.phases) if (!phases.some(x => x.file === e.file))
      phases.push({ file: e.file, n: e.n, title: e.title, status: 'not drafted', goal: e.goal, tasks: [], decisions: [], afterDeploy: [], closed: e.closed });
    phases.sort((a, b) => a.n.localeCompare(b.n));
    const questions = parseQuestions(read(p('QUESTIONS.md')) || '');
    // Replies written before they carried a timestamp: use when the file last changed.
    let qMtime = ''; try { qMtime = fs.statSync(p('QUESTIONS.md')).mtime.toISOString(); } catch {}
    for (const q of questions) if (!q.at && q.from === 'you') q.at = qMtime;
    const settings = readSettings();
    const coordinator = readStatus();
    let requests = [];
    try { requests = fs.readdirSync(p('requests')).filter(f => f.endsWith('.md')).sort().map(f => parseRequest(read(p('requests', f)) || '', f)); } catch {}
    const backlog = parseBacklog(read(p('BACKLOG.md')) || '');
    const backlogEpics = parseBacklogEpics(backlog);
    const queue = epicQueue({ phases, backlogEpics, settings });
    // An epic the coordinator already asked about waits for the answer; the next one in line may go ahead.
    const qItems = queue.items.map(e => ({ id: e.id, title: e.title, text: e.text, asked: (questions.find(q => q.status === 'open' && q.from !== 'you' && `${q.from} ${q.question}`.toLowerCase().includes(`epic: ${e.id}`)) || {}).id || null }));
    const queueView = { max: queue.max, open: queue.open, slotFree: queue.slotFree, nextId: queue.slotFree ? (qItems.find(e => !e.asked) || {}).id || null : null, items: qItems };
    const runner = runnerInfo(REPO, settings);
    const { inbox, processing } = deriveInbox({ phases, questions, settings, coordinator, runner });
    return {
      inbox, processing, runner, requests, queue: queueView,
      checks: openChecks(phases),
      protocol: path.join(__dirname, 'PROTOCOL.md'),
      repo: REPO,
      hasPlan: !!planMd,
      plan,
      phases,
      prd: read(p('PRD.md')) || '',
      questions,
      backlog,
      settings,
      coordinator,
    };
  }

  // ---- sidebar: project docs + artifacts ---------------------------------

  const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'archive']);
  function walk(dir, filter, out = [], depth = 0) {
    if (depth > 5 || out.length > 500) return out;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name.includes('.tmp-')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(full, filter, out, depth + 1); }
      else if (filter(full)) {
        const st = fs.statSync(full);
        out.push({ path: path.relative(REPO, full), name: e.name, size: st.size, mtime: st.mtimeMs });
      }
    }
    return out;
  }

  function listFiles() {
    const artifactDirs = [path.join(REPO, 'docs', 'artifacts'), p('artifacts')];
    const inArtifacts = f => artifactDirs.some(d => f.startsWith(d + path.sep));
    const docs = [
      ...walk(REPO, f => path.dirname(f) === REPO && /\.(md|txt)$/i.test(f) && !/CMakeLists\.txt$/i.test(f), [], 5), // root-level only
      ...walk(path.join(REPO, 'docs'), f => /\.(md|txt)$/i.test(f) && !inArtifacts(f)),
    ];
    const artifacts = artifactDirs.flatMap(d => walk(d, () => true)).sort((a, b) => b.mtime - a.mtime);
    return { docs, artifacts };
  }

  // Heartbeat the coordinator writes after every step (see PROTOCOL.md).
  function readStatus() {
    const s = read(p('status.json'));
    if (!s) return null;
    try { return JSON.parse(s); } catch { return null; }
  }

  // ---- mutations ---------------------------------------------------------

  // Mark the nth after-deploying check of a phase as passed (foreman rule 4: the user reports it).
  function passCheck(file, index) {
    const f = p('phases', file);
    const md = read(f);
    const start = md.search(/^## Milestone\s*$/m);
    if (start < 0) throw new Error('No Milestone section');
    const rest = md.slice(start + 1);
    const end = rest.search(/^## /m);
    const section = end < 0 ? md.slice(start) : md.slice(start, start + 1 + end);
    let n = -1;
    const next = section.replace(/^- \[( |x|X)\] /gm, m => (++n === index ? '- [x] ' : m));
    if (n < index) throw new Error('No such check');
    write(f, md.slice(0, start) + next + md.slice(start + section.length));
  }

  function approvePhase(file) {
    const f = p('phases', file);
    const md = read(f);
    if (!/^Status:\s*draft/m.test(md)) throw new Error('Phase is not in draft');
    write(f, md.replace(/^Status:\s*draft/m, 'Status: approved'));
  }

  function nextQId(md) {
    const ids = [...md.matchAll(/^## Q(\d+):/gm)].map(m => Number(m[1]));
    return 'Q' + ((ids.length ? Math.max(...ids) : 0) + 1);
  }

  function addQuestion({ question, kind = 'question', from = 'you', context = '', status = 'open', re = '' }) {
    const f = p('QUESTIONS.md');
    let md = read(f) || '# Questions and decisions\n';
    const id = nextQId(md);
    md = md.replace(/\s*$/, '\n\n') + `## ${id}: ${question.replace(/\n/g, ' ')}\n\nStatus: ${status}\nKind: ${kind}\nFrom: ${from}\nAsked: ${today()}\nAt: ${new Date().toISOString()}\n${re ? `Re: ${re}\n` : ''}\n${context.trim()}\n`;
    write(f, md);
    return id;
  }

  function answerQuestion(id, answer) {
    const f = p('QUESTIONS.md');
    const md = read(f) || '';
    const re = new RegExp(`(^## ${id}:[^\\n]*\\n)([\\s\\S]*?)(?=^## Q\\d+:|(?![\\s\\S]))`, 'm');
    const m = md.match(re);
    if (!m) throw new Error('No such question ' + id);
    let body = m[2].split(/^### Answer\s*$/m)[0].replace(/^Status:\s*\w+/m, `Status: answered\nAnswered: ${new Date().toISOString()}`).trimEnd();
    body += `\n\n### Answer\n\n${answer.trim()}\n\n`;
    write(f, md.replace(m[0], m[1] + body));
  }

  // A new epic from the UI: a prompt or a PRD. The coordinator turns it into a phase.
  function addRequest({ title = '', kind = 'prompt', text = '' }) {
    text = String(text).trim();
    if (!text) throw new Error('Describe what to work on first');
    if (!['prompt', 'prd', 'notes', 'import'].includes(kind)) kind = 'prompt';
    const first = text.replace(/^#+\s*/, '').split('\n').find(l => l.trim()) || 'New epic';
    title = (String(title).trim() || first).replace(/\s+/g, ' ').slice(0, 80);
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'epic';
    const file = `${stamp}-${slug}.md`;
    write(p('requests', file), `# ${title}\n\nStatus: new\nKind: ${kind}\nAt: ${new Date().toISOString()}\n\n${text}\n`);
    return file.replace(/\.md$/, '');
  }
  function cancelRequest(id) {
    if (!/^[\w.-]+$/.test(id)) throw new Error('Bad id');
    const f = p('requests', id + '.md');
    const md = read(f);
    if (md == null) throw new Error('No such request');
    if (!/^Status:\s*(new|declined)/m.test(md)) throw new Error('The coordinator has already started on it');
    fs.unlinkSync(f);
  }

  function addBacklog(line) {
    const f = p('BACKLOG.md');
    const md = read(f) || '# Backlog\n';
    write(f, md.replace(/\s*$/, '\n') + `- ${line.replace(/\n/g, ' ').trim()}\n`);
  }


  // Merge the patch into what is on disk (not into the defaults), so a project's file only
  // ever holds what someone chose.
  function saveSettings(patch) {
    if (patch.pipeline !== undefined && patch.pipeline !== null) validatePipeline(patch.pipeline);
    let disk = {};
    try { disk = JSON.parse(read(p('foreman-ui.json')) || '{}'); } catch {}
    for (const [k, v] of Object.entries(patch)) {
      disk[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(disk[k] || {}), ...v } : v;
    }
    write(p('foreman-ui.json'), JSON.stringify(disk, null, 2) + '\n');
    return readSettings();
  }

  return { REPO, PLAN, p, state, listFiles, readSettings, readStatus, approvePhase, passCheck, phaseMd: f => read(p('phases', f)), addRequest, cancelRequest, addQuestion, answerQuestion, addBacklog, safePhaseFile, saveSettings };
}

// ---- project registry ----------------------------------------------------

const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
let registry = [];            // persisted: [{ id, path }]
const session = [];           // --repo entries: listed this run only, never written to the registry
const cache = new Map();      // path -> makeProject()

function loadRegistry() {
  try { registry = JSON.parse(read(REGISTRY) || '{}').projects || []; } catch { registry = []; }
  return registry;
}
let registryMtime = 0;
function saveRegistry() { write(REGISTRY, JSON.stringify({ projects: registry }, null, 2) + '\n'); try { registryMtime = fs.statSync(REGISTRY).mtimeMs; } catch {} }
const hasPlanDir = repo => fs.existsSync(path.join(repo, 'docs', 'plan', 'PLAN.md'));
function uniqueId(repo, taken) {
  let id = slug(path.basename(repo)), n = 2;
  while (taken.some(x => x.id === id && x.path !== repo)) id = slug(path.basename(repo)) + '-' + n++;
  return id;
}
let defaultPath = null;   // --repo makes that project the default one
function allEntries() {
  const out = [...session, ...registry.filter(r => !session.some(x => x.path === r.path))];
  const i = out.findIndex(x => x.path === defaultPath);
  if (i > 0) out.unshift(...out.splice(i, 1));
  return out;
}
function project(id) {
  const all = allEntries();
  const e = (id && all.find(x => x.id === id)) || all[0];
  if (!e) return null;
  if (!cache.has(e.path)) cache.set(e.path, makeProject(e.path));
  return Object.assign(cache.get(e.path), { id: e.id });
}
function addProject(repoPath, { persist = true, allowNoPlan = false } = {}) {
  const repo = path.resolve(repoPath.replace(/^~(?=\/|$)/, HOME));
  if (!fs.existsSync(repo) || !fs.statSync(repo).isDirectory()) throw new Error('Not a folder: ' + repo);
  if (!allowNoPlan && !hasPlanDir(repo)) throw new Error('No docs/plan/PLAN.md in ' + repo + '. Run /foreman:plan there first.');
  const existing = allEntries().find(x => x.path === repo);
  if (existing) return existing;
  const entry = { id: uniqueId(repo, allEntries()), path: repo };
  (persist ? registry : session).push(entry);
  if (persist) saveRegistry();
  watchProject(entry);
  return entry;
}
// From whatever the user picked (PLAN.md, a phase file, docs/plan, the repo, a subfolder) to the repo root.
function resolveRepo(picked) {
  let dir = fs.statSync(picked).isDirectory() ? picked : path.dirname(picked);
  const start = dir;
  for (let i = 0; i < 6; i++) {
    if (hasPlanDir(dir)) return dir;
    if (path.basename(dir) === 'plan' && path.basename(path.dirname(dir)) === 'docs' && fs.existsSync(path.join(dir, 'PLAN.md'))) return path.dirname(path.dirname(dir));
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  throw new Error(`No docs/plan/PLAN.md at or above ${start}. Run /foreman:plan in that repo first.`);
}

// The server runs on the user's own machine, so it can show the native dialog (a browser cannot hand us a real path).
const picks = new Map();   // token -> { file, exp }: only files the native dialog just returned may be read
const isMarkdown = f => /\.(md|markdown|txt)$/i.test(f);
function gitRoot(start) {
  let dir = start;
  for (let i = 0; i < 8; i++) { if (fs.existsSync(path.join(dir, '.git'))) return dir; const up = path.dirname(dir); if (up === dir) break; dir = up; }
  return start;
}

function pickPath(kind) {
  if (process.platform !== 'darwin') return Promise.reject(Object.assign(new Error('The native picker is only available on macOS here. Paste a path instead.'), { code: 'unsupported' }));
  const what = kind === 'folder' ? 'choose folder with prompt "Choose the repository folder"' : 'choose file with prompt "Choose a Markdown file (a PLAN.md, a PRD, or notes)"';
  const script = `tell application "System Events"\nactivate\nset p to POSIX path of (${what})\nend tell\nreturn p`;
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', script], { timeout: 10 * 60_000 }, (err, stdout, stderr) => {
      if (err) return reject(/-128|User canceled/i.test(String(stderr) + err.message) ? Object.assign(new Error('cancelled'), { code: 'cancelled' }) : new Error(String(stderr || err.message).trim()));
      resolve(String(stdout).trim().replace(/\/$/, ''));
    });
  });
}

// A short factual survey of a repo, written into the import request so the coordinator starts from evidence.
function surveyRepo(repo) {
  const git = (...a) => { try { return require('child_process').execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
  const lines = [`Repository: ${path.basename(repo)}`, `Path: ${repo}`];
  if (git('rev-parse', '--is-inside-work-tree') === 'true') {
    lines.push(`Git: ${git('rev-list', '--count', 'HEAD') || '?'} commits on ${git('branch', '--show-current') || 'a detached HEAD'}, last commit ${git('log', '-1', '--format=%cs') || '?'}`);
    const branches = git('branch', '--format=%(refname:short)').split('\n').filter(Boolean).slice(0, 15);
    if (branches.length) lines.push(`Branches: ${branches.join(', ')}`);
    const recent = git('log', '-30', '--format=%cs %s');
    if (recent) lines.push('', 'Recent commits:', ...recent.split('\n').map(l => '- ' + l));
  } else lines.push('Git: not a git repository');
  const docs = [];
  try { for (const n of fs.readdirSync(repo)) if (/^(README|ROADMAP|TODO|CHANGELOG|PRD|CLAUDE|CONTRIBUTING|ARCHITECTURE)/i.test(n) && fs.statSync(path.join(repo, n)).isFile()) docs.push(n); } catch {}
  const listDocs = (dir, depth) => {
    let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || docs.length > 40) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 3) listDocs(full, depth + 1); }
      else if (/\.(md|txt)$/i.test(e.name)) docs.push(path.relative(repo, full));
    }
  };
  listDocs(path.join(repo, 'docs'), 0);
  if (docs.length) lines.push('', 'Docs that may describe the work:', ...docs.map(d => '- ' + d));
  return lines.join('\n');
}

// Importing a repo folder: with a plan, its epics and Inbox fill in from the plan files. Without one, the
// coordinator is asked to build the plan from what the repo shows.
function importRepo(picked) {
  const repo = hasPlanDir(picked) ? picked : (() => { try { return resolveRepo(picked); } catch { return gitRoot(picked); } })();
  const entry = addProject(repo, { allowNoPlan: true });
  if (hasPlanDir(repo)) return { ...entry, imported: 'plan' };
  const P = project(entry.id);
  const open = (P.state().requests || []).some(r => r.kind === 'import' && r.status !== 'declined');
  if (!open) P.addRequest({ kind: 'import', title: `Import ${path.basename(repo)}`, text: surveyRepo(repo) });
  watchProject(entry); pokeRunner();
  return { ...entry, imported: 'bootstrap' };
}

function scan(root = SCAN_ROOT) {
  const found = [];
  let ents = [];
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return found; }
  for (const e of ents) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
    const repo = path.join(root, e.name);
    if (hasPlanDir(repo)) found.push(repo);
  }
  return found;
}

// A one-line picture of a project for the switcher and the All projects view.
const FRESH_MIN = 15;
function summary(entry) {
  const pr = project(entry.id);
  const st = pr.state();
  const tasks = st.phases.flatMap(x => x.tasks || []);
  const c = st.coordinator;
  const fresh = c && (Date.now() - Date.parse(c.updated)) / 60000 < FRESH_MIN;
  const epicsClosed = st.phases.filter(x => x.closed).length;
  const openQ = st.inbox.filter(i => i.needsYou).length;
  const wired = fs.existsSync(pr.p('FOREMAN-UI.md')) || /FOREMAN-UI|foreman-ui/.test(read(path.join(entry.path, 'CLAUDE.md')) || '');
  let run;
  if (!st.hasPlan && !(st.requests || []).some(r => r.status === 'new')) run = 'no-plan';
  else if (st.phases.length && epicsClosed === st.phases.length && !(st.requests || []).some(r => r.status === 'new') && !st.queue.items.length) run = 'complete';
  else if (st.settings.paused) run = 'paused';
  else if (st.settings.mode === 'manual') run = 'manual';
  else if (openQ && !(fresh && c.state === 'running') && !(st.runner && st.runner.running)) run = 'waiting';
  else if (st.runner && st.runner.running) run = 'running';
  else if (fresh) run = c.state;
  else run = 'idle';
  return {
    id: entry.id, name: path.basename(entry.path), path: entry.path, persisted: registry.some(x => x.id === entry.id),
    title: st.plan ? st.plan.title : '', run, wired, mode: st.settings.mode, paused: !!st.settings.paused,
    tasksDone: tasks.filter(t => t.done).length, tasksTotal: tasks.length,
    epicsClosed, epicsTotal: st.phases.length, epicsRunning: (st.settings.runningEpics || []).length,
    waiting: openQ, drafts: st.phases.filter(x => x.status === 'draft').length,
    queued: st.queue.items.length, queueNext: st.queue.items[0] ? st.queue.items[0].title : '', checkedAt: checkedAt.get(entry.path) ? new Date(checkedAt.get(entry.path)).toISOString() : null,
    localOnly: !!st.settings.localOnly, heldBy: link.holderOf(entry.path),
    current: fresh ? (c.current || []) : [], note: fresh && c.note ? c.note : '', updated: c ? c.updated : null,
  };
}

// ---- login for remote access ---------------------------------------------
// Off by default (the server listens on 127.0.0.1 only). `node server.js set-password` turns it on. Put the
// server behind Tailscale or Cloudflare Access for the network side; this is the application's own gate.
const crypto = require('crypto');
const authCfg = () => { try { return JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')); } catch { return null; } };
const authRequired = () => !!(authCfg() && authCfg().hash) || process.env.FOREMAN_UI_REQUIRE_LOGIN === '1';
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const sessions = new Map();   // sha256(token) -> expiry ms
const SESSION_MS = 30 * 864e5;
(() => { const c = authCfg(); if (c && c.sessions) for (const [k, v] of Object.entries(c.sessions)) if (v > Date.now()) sessions.set(k, v); })();
function persistSessions() { const c = authCfg() || {}; c.sessions = Object.fromEntries(sessions); fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true }); fs.writeFileSync(AUTH_FILE, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 }); }
const cookieOf = (req, name) => ((req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(name + '=')) || '').slice(name.length + 1);
const isAuthed = req => !authRequired() || (sessions.get(sha(cookieOf(req, 'fm_session'))) || 0) > Date.now();
function setPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  fs.writeFileSync(AUTH_FILE, JSON.stringify({ salt, hash, sessions: {} }, null, 2) + '\n', { mode: 0o600 });
}
function checkPassword(pw) {
  const c = authCfg(); if (!c || !c.hash) return false;
  const h = crypto.scryptSync(String(pw), c.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(c.hash, 'hex'));
}
let failures = [];   // timestamps of failed logins; one shared limiter, because behind a proxy every client looks the same
const allowedOrigins = args.flatMap((a, i) => a === '--allow-origin' ? [args[i + 1]] : []);
const originOk = req => {
  const o = req.headers.origin; if (!o) return true;
  try { const u = new URL(o); return u.host === req.headers.host || allowedOrigins.includes(u.origin); } catch { return false; }
};

// ---- coordinator runner --------------------------------------------------

const link = createLink({
  describe: () => allEntries().map(e => ({ ...summary(e), active: !!repoLock.holder(e.path) })),
  onChange: () => broadcastChange(),
  onLost: repo => runner.stop({ path: repo }),
});
const runner = createRunner({
  link,
  entries: () => allEntries(),
  getProject: id => project(id),
  protocolFile: path.join(__dirname, 'PROTOCOL.md'),
});
runnerInfo = (repo, settings) => runner.info(repo, { settings });
let tickTimer;
const pokeRunner = () => { clearTimeout(tickTimer); tickTimer = setTimeout(() => runner.tick(), 1000); };

// ---- http --------------------------------------------------------------

const clients = new Set();
const watchers = new Map();
const timers = new Map();
function broadcastChange(id) {
  const msg = `event: change\ndata: ${JSON.stringify({ project: id })}\n\n`;
  for (const c of clients) c.write(msg);
}
function watchProject(entry) {
  if (watchers.has(entry.path)) return;
  const dir = path.join(entry.path, 'docs', 'plan');
  if (!fs.existsSync(dir)) return;
  try {
    const w = fs.watch(dir, { recursive: true }, (_e, name) => {
      if (name && name.includes('.tmp-')) return;
      clearTimeout(timers.get(entry.path));
      timers.set(entry.path, setTimeout(() => { broadcastChange(entry.id); pokeRunner(); }, 150));
    });
    watchers.set(entry.path, w);
  } catch (e) { console.warn('watch failed:', entry.path, e.message); }
}
function unwatch(entryPath) { const w = watchers.get(entryPath); if (w) { w.close(); watchers.delete(entryPath); } cache.delete(entryPath); }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function body(req) {
  return new Promise((res, rej) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 2e6) req.destroy(); });
    req.on('end', () => { try { res(s ? JSON.parse(s) : {}); } catch (e) { rej(e); } });
  });
}
// Every action that changes the outside world on the CEO's behalf is appended here.
function audit(entry) { try { fs.mkdirSync(path.dirname(REGISTRY), { recursive: true }); fs.appendFileSync(path.join(path.dirname(REGISTRY), 'audit.log'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n'); } catch {} }
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const route = `${req.method} ${url.pathname}`;
  try {
    // Mutations must come from this page, not some other site the browser has open.
    if (req.method !== 'GET' && !originOk(req)) return json(res, 403, { error: 'cross-origin' });

    if (route === 'GET /api/auth') return json(res, 200, { required: authRequired(), authed: isAuthed(req) });
    if (route === 'POST /api/login') {
      failures = failures.filter(t => Date.now() - t < 60_000);
      if (failures.length >= 8) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      const lb = await body(req);
      if (!authRequired() || !checkPassword(lb.password)) { failures.push(Date.now()); return json(res, 401, { error: 'Wrong password' }); }
      const token = crypto.randomBytes(32).toString('hex');
      sessions.set(sha(token), Date.now() + SESSION_MS); persistSessions();
      const secure = (req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted) ? '; Secure' : '';
      res.setHeader('Set-Cookie', `fm_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`);
      audit({ action: 'login' });
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/logout') { sessions.delete(sha(cookieOf(req, 'fm_session'))); persistSessions(); res.setHeader('Set-Cookie', 'fm_session=; Max-Age=0; Path=/'); return json(res, 200, { ok: true }); }
    // A script or agent sends a token and gets exactly that token's scope, with or without a login set.
    const bearer = ((req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i) || [])[1];
    if (url.pathname.startsWith('/api/')) {
      if (bearer) {
        const tk = tokens.find(bearer);
        if (!tk) return json(res, 401, { error: 'unknown or revoked token' });
        const need = tokens.needs(req.method, url.pathname);
        if (!tokens.allows(tk.scope, need)) return json(res, 403, { error: `This needs a token with ${need} scope; "${tk.name}" has ${tk.scope}.` });
        if (req.method !== 'GET' && url.pathname !== '/api/fleet/heartbeat') audit({ action: 'api', token: tk.name, route, project: url.searchParams.get('project') || undefined });
      } else if (!isAuthed(req)) return json(res, 401, { error: 'login required' });
    }

    let m;
    // ---- projects (no project context needed)
    if (route === 'GET /api/projects') {
      const entries = allEntries();
      return json(res, 200, { default: entries[0] ? entries[0].id : null, projects: entries.map(summary) });
    }
    if (route === 'POST /api/projects') {
      const b = await body(req);
      if (!b.path) return json(res, 400, { error: 'path required' });
      return json(res, 200, addProject(b.path));
    }
    if (route === 'POST /api/projects/import') {
      const ib = await body(req);
      if (!ib.path) return json(res, 400, { error: 'path required' });
      const dir = path.resolve(String(ib.path).replace(/^~(?=\/|$)/, HOME));
      try {
        if (ib.create) {
          // A brand new project: make the folder and its git repository. Nothing runs until it gets an epic.
          if (fs.existsSync(dir) && fs.readdirSync(dir).length) return json(res, 409, { error: 'That folder is not empty. Import it without create.' });
          fs.mkdirSync(dir, { recursive: true });
          require('child_process').execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
          fs.mkdirSync(path.join(dir, 'docs', 'plan'), { recursive: true });
          const entry = addProject(dir, { allowNoPlan: true }); watchProject(entry);
          return json(res, 200, { ...entry, imported: 'created' });
        }
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return json(res, 400, { error: 'Not a folder: ' + dir });
        return json(res, 200, importRepo(dir));
      } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (route === 'POST /api/projects/pick') {
      const pb = await body(req);
      let picked;
      if (pb.kind === 'folder') {
        try { picked = await pickPath('folder'); }
        catch (e) { return e.code === 'cancelled' ? json(res, 200, { cancelled: true }) : json(res, 500, { error: e.message }); }
        try { return json(res, 200, importRepo(picked)); } catch (e) { return json(res, 400, { error: e.message }); }
      }
      try { picked = await pickPath('file'); }
      catch (e) { return e.code === 'cancelled' ? json(res, 200, { cancelled: true }) : json(res, 500, { error: e.message }); }
      if (!isMarkdown(picked)) return json(res, 400, { error: 'Choose a Markdown file (.md).' });
      // A foreman plan file adds that project. Anything else is a PRD or notes to start an epic from.
      if (/(^|\/)PLAN\.md$/i.test(picked) || picked.includes('/docs/plan/')) {
        try { return json(res, 200, addProject(resolveRepo(picked))); } catch (e) { return json(res, 400, { error: e.message }); }
      }
      const repo = gitRoot(path.dirname(picked));
      const token = require('crypto').randomBytes(12).toString('hex');
      for (const [k, v] of picks) if (v.exp < Date.now()) picks.delete(k);
      picks.set(token, { file: picked, exp: Date.now() + 10 * 60_000 });
      const known = allEntries().find(x => x.path === repo);
      let text = ''; try { text = fs.readFileSync(picked, 'utf8'); } catch {}
      return json(res, 200, { file: { token, name: path.basename(picked), repo, repoName: path.basename(repo), project: known ? known.id : null, hasPlan: hasPlanDir(repo), size: text.length, preview: text.slice(0, 300) } });
    }
    if (route === 'POST /api/projects/from-file') {
      const b = await body(req);
      const pk = picks.get(b.token);
      if (!pk || pk.exp < Date.now()) return json(res, 400, { error: 'That file choice expired. Choose the file again.' });
      let text; try { text = fs.readFileSync(pk.file, 'utf8'); } catch (e) { return json(res, 400, { error: 'Could not read the file: ' + e.message }); }
      if (text.length > 1e6) return json(res, 400, { error: 'The file is larger than 1 MB.' });
      try {
        const entry = addProject(gitRoot(path.dirname(pk.file)), { allowNoPlan: true });
        project(entry.id).addRequest({ kind: b.mode === 'notes' ? 'notes' : 'prd', title: b.title || path.basename(pk.file).replace(/\.(md|markdown|txt)$/i, ''), text });
        watchProject(entry); pokeRunner(); picks.delete(b.token);
        return json(res, 200, entry);
      } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (route === 'POST /api/projects/scan') {
      const found = scan(), added = [];
      for (const repo of found) if (!allEntries().some(x => x.path === repo)) added.push(addProject(repo));
      return json(res, 200, { root: SCAN_ROOT, found: found.length, added });
    }
    if ((m = url.pathname.match(/^\/api\/projects\/([\w-]+)(?:\/(pause|resume))?$/))) {
      const entry = allEntries().find(x => x.id === m[1]);
      if (!entry) return json(res, 404, { error: 'no such project' });
      if (req.method === 'DELETE' && !m[2]) {
        registry = registry.filter(x => x.id !== entry.id); saveRegistry(); unwatch(entry.path);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && m[2]) {
        project(entry.id).saveSettings({ paused: m[2] === 'pause' });
        return json(res, 200, summary(entry));
      }
    }

    if (route === 'GET /api/credentials') return json(res, 200, credentials.publicView());
    if (route === 'PUT /api/credentials') {
      const cb = await body(req);
      try { credentials.save(cb); audit({ action: 'credentials', change: Object.keys(cb).filter(k => k !== 'key').concat(cb.key ? ['key:' + cb.key.name] : []) }); return json(res, 200, credentials.publicView()); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }

    if (route === 'GET /api/hosts') return json(res, 200, { hosts: hosts.list() });
    if (route === 'POST /api/hosts') { const hb = await body(req); try { hosts.add(hb); audit({ action: 'host-add', target: hb.target }); return json(res, 200, { hosts: hosts.list() }); } catch (e) { return json(res, 400, { error: e.message }); } }
    if ((m = url.pathname.match(/^\/api\/hosts\/([\w-]+)(\/test)?$/))) {
      if (req.method === 'DELETE' && !m[2]) { hosts.remove(m[1]); return json(res, 200, { hosts: hosts.list() }); }
      if (req.method === 'POST' && m[2]) { try { return json(res, 200, await hosts.test(m[1])); } catch (e) { return json(res, 404, { error: e.message }); } }
    }

    // ---- several computers
    if (route === 'GET /api/fleet') return json(res, 200, { links: links.list(), ...link.view() });
    if (url.pathname.startsWith('/api/fleet/')) {
      if (link.spoke) return json(res, 409, { error: `This machine is joined to a hub. Do this on ${link.cfg.hub}.` });
      try {
        if (route === 'POST /api/fleet/heartbeat') return json(res, 200, link.registry.heartbeat(await body(req)));
        if (route === 'POST /api/fleet/lease') return json(res, 200, link.registry.claim(await body(req)));
        if (route === 'DELETE /api/fleet/lease') { const b = await body(req); delete b.id; return json(res, 200, { released: link.registry.release(b) }); }
        if ((m = url.pathname.match(/^\/api\/fleet\/leases\/([a-f0-9]+)$/)) && req.method === 'DELETE') { audit({ action: 'lease-break', id: m[1] }); return json(res, 200, { released: link.registry.release({ id: m[1] }) }); }
        if ((m = url.pathname.match(/^\/api\/fleet\/machines\/([^/]+)$/)) && req.method === 'DELETE') { return json(res, 200, { ok: link.registry.forget(decodeURIComponent(m[1])) }); }
      } catch (e) { return json(res, 400, { error: e.message }); }
      return json(res, 404, { error: 'not found' });
    }

    // ---- everything else is scoped to one project
    // Never fall back to another project when one was named: a typo must not change the wrong repository.
    const wanted = url.searchParams.get('project');
    if (wanted && url.pathname.startsWith('/api/') && url.pathname !== '/api/events' && !allEntries().some(x => x.id === wanted)) return json(res, 404, { error: `no such project: ${wanted}` });
    const P = project(wanted);
    if (route === 'GET /api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method !== 'GET' || url.pathname.startsWith('/api/')) {
      if (!P) return json(res, 404, { error: 'no project selected. Add one first.' });
    }
    if (route === 'GET /api/state') return json(res, 200, { ...P.state(), project: P.id });
    if (route === 'POST /api/runner/start') { try { await runner.runNow({ id: P.id, path: P.REPO }); } catch (e) { return json(res, 409, { error: e.message }); } return json(res, 200, { ok: true }); }
    if (route === 'POST /api/runner/stop') { runner.stop({ id: P.id, path: P.REPO }); return json(res, 200, { ok: true }); }
    if (route === 'GET /api/files') return json(res, 200, P.listFiles());
    if (route === 'GET /api/file') {
      const rel = url.searchParams.get('path') || '';
      const f = path.resolve(P.REPO, rel);
      const listed = P.listFiles();
      const allowed = [...listed.docs, ...listed.artifacts].some(x => x.path === rel);
      if (!allowed || !f.startsWith(P.REPO + path.sep)) return json(res, 404, { error: 'not found' });
      const st = fs.statSync(f);
      const ext = path.extname(f).toLowerCase();
      if (['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.pdf'].includes(ext)) {
        res.writeHead(200, { 'content-type': { '.svg': 'image/svg+xml', '.pdf': 'application/pdf' }[ext] || 'image/' + ext.slice(1).replace('jpg', 'jpeg') });
        return fs.createReadStream(f).pipe(res);
      }
      if (st.size > 1e6) return json(res, 413, { error: 'file too large to preview' });
      return json(res, 200, { path: rel, ext, text: read(f) });
    }
    if (route === 'PUT /api/prd') { const b = await body(req); write(P.p('PRD.md'), b.text || ''); return json(res, 200, { ok: true }); }
    if (route === 'PUT /api/settings') { const b = await body(req); try { return json(res, 200, P.saveSettings(b)); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (route === 'POST /api/questions') {
      const b = await body(req);
      if (!b.question) return json(res, 400, { error: 'question required' });
      return json(res, 200, { id: P.addQuestion(b) });
    }
    if ((m = url.pathname.match(/^\/api\/questions\/(Q\d+)\/answer$/)) && req.method === 'POST') {
      const b = await body(req);
      if (!b.answer || !b.answer.trim()) return json(res, 400, { error: 'answer required' });
      P.answerQuestion(m[1], b.answer);
      return json(res, 200, { ok: true });
    }
    if ((m = url.pathname.match(/^\/api\/phases\/([^/]+)\/(approve|changes)$/)) && req.method === 'POST') {
      const file = decodeURIComponent(m[1]);
      if (!P.safePhaseFile(file)) return json(res, 404, { error: 'no such phase' });
      if (m[2] === 'approve') { P.approvePhase(file); return json(res, 200, { ok: true }); }
      const b = await body(req);
      if (!b.notes || !b.notes.trim()) return json(res, 400, { error: 'notes required' });
      const id = P.addQuestion({ question: `Changes requested on phase ${file.slice(0, 2)} plan`, kind: 'feedback', from: 'you', context: b.notes, re: 'approval:' + file });
      return json(res, 200, { id });
    }
    if ((m = url.pathname.match(/^\/api\/phases\/([^/]+)\/checks\/(\d+)\/pass$/)) && req.method === 'POST') {
      const file = decodeURIComponent(m[1]);
      if (!P.safePhaseFile(file)) return json(res, 404, { error: 'no such phase' });
      P.passCheck(file, Number(m[2])); return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/requests') { const b = await body(req); try { return json(res, 200, { id: P.addRequest(b) }); } catch (e) { return json(res, 400, { error: e.message }); } }
    if ((m = url.pathname.match(/^\/api\/requests\/([\w.-]+)$/)) && req.method === 'DELETE') { try { P.cancelRequest(m[1]); return json(res, 200, { ok: true }); } catch (e) { return json(res, 409, { error: e.message }); } }
    if ((m = url.pathname.match(/^\/api\/phases\/([^/]+)\/merge$/)) && req.method === 'POST') {
      const file = decodeURIComponent(m[1]);
      if (!P.safePhaseFile(file)) return json(res, 404, { error: 'no such phase' });
      const st = P.state(); const ph = st.phases.find(x => x.file === file);
      if (!ph || !ph.closed) return json(res, 409, { error: 'Only a finished (closed) epic can be merged.' });
      const b = await body(req);
      const info = ph.merge || {};
      try {
        const out = await mergeEpic({ repo: P.REPO, phaseFile: file, phaseMd: P.phaseMd(file), title: ph.title, goal: ph.goal, branch: b.branch || info.branch,
          method: b.method || st.settings.mergeMethod, deleteBranch: b.deleteBranch ?? st.settings.deleteBranchOnMerge });
        audit({ action: 'merge', project: P.id, phase: file, branch: b.branch || info.branch, base: info.base, pr: out.pr });
        return json(res, 200, out);
      } catch (e) { audit({ action: 'merge-failed', project: P.id, phase: file, error: e.message }); return json(res, 502, { error: e.message }); }
    }
    if (route === 'POST /api/backlog') {
      const b = await body(req);
      let line = b.line;
      if (b.kind === 'Epic' || b.epic) { try { line = formatEpicLine(b.title || '', b.text || ''); } catch (e) { return json(res, 400, { error: e.message }); } }
      if (!line || !line.trim()) return json(res, 400, { error: 'line required' });
      P.addBacklog(line); return json(res, 200, { ok: true, line });
    }

    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const f = path.join(PUBLIC, path.normalize(rel));
      if (!f.startsWith(PUBLIC) || !fs.existsSync(f)) return json(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
      return fs.createReadStream(f).pipe(res);
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    json(res, 500, { error: e.message });
  }
});

// ---- start ---------------------------------------------------------------

if (args[0] === 'set-password') {
  const finish = pw => { if (!pw || pw.length < 10) { console.error('Use a password of at least 10 characters.'); process.exit(1); } setPassword(pw); console.log('Login enabled. Restart the server if it is running.'); process.exit(0); };
  if (process.env.FOREMAN_UI_PASSWORD) finish(process.env.FOREMAN_UI_PASSWORD);
  else {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => { if (s.includes('Password')) process.stdout.write(s); };
    rl.question('Password (10+ characters): ', pw => { process.stdout.write('\n'); rl.close(); finish(pw); });
  }
  return;   // CommonJS allows a top-level return: this command must not start the server
}
loadRegistry();
const firstRun = !fs.existsSync(REGISTRY);
if (firstRun) { for (const repo of scan()) { try { addProject(repo); } catch {} } }
const cliRepo = arg('--repo', null);
if (cliRepo) {
  const repo = path.resolve(cliRepo);
  try { addProject(repo, { persist: false }); defaultPath = repo; } catch (err) { console.warn(err.message); }
}
for (const e of allEntries()) watchProject(e);

// ---- the project loop ------------------------------------------------------
// Every few seconds, for every imported project: pick up registry edits, notice any change to its plan
// files (file watchers can miss events), tell the open UI, and let the runner act on what is new, such as
// an epic added to a backlog or a slot freed by a closed phase.
const LOOP_MS = 10_000;
const fingerprints = new Map();
const checkedAt = new Map();
const lastFetch = new Map();
function fingerprint(repo) {
  const parts = [];
  const walkPlan = (dir, depth) => {
    let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.includes('.tmp-')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 3 && e.name !== 'archive') walkPlan(full, depth + 1); continue; }
      try { const s = fs.statSync(full); parts.push(`${path.relative(repo, full)}:${s.mtimeMs}:${s.size}`); } catch {}
    }
  };
  walkPlan(path.join(repo, 'docs', 'plan'), 0);
  return parts.sort().join('|');
}
function projectLoop() {
  try {
    const m = fs.statSync(REGISTRY).mtimeMs;
    if (m !== registryMtime) { registryMtime = m; loadRegistry(); }
  } catch {}
  for (const e of allEntries()) {
    watchProject(e);
    const fp = fingerprint(e.path);
    if (fingerprints.has(e.path) && fingerprints.get(e.path) !== fp) broadcastChange(e.id);
    fingerprints.set(e.path, fp);
    checkedAt.set(e.path, Date.now());
    if (Date.now() - (lastFetch.get(e.path) || 0) > 5 * 60_000) { lastFetch.set(e.path, Date.now()); fetchRemote(e.path).then(() => broadcastChange(e.id)); }
  }
  runner.tick();
}
setInterval(projectLoop, LOOP_MS);
setTimeout(projectLoop, 2000);
server.listen(PORT, arg('--host', '127.0.0.1'), () => {
  console.log(`Foreman UI → http://localhost:${PORT}`);
  console.log(link.spoke ? `  "${link.cfg.machine}", joined to the hub at ${link.cfg.hub}` : `  "${link.cfg.machine}", acting as the hub`);
  link.start();
  for (const e of allEntries()) console.log(`  ${e.id.padEnd(22)} ${e.path}`);
});
