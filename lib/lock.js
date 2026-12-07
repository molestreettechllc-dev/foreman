// One coordinator per repository, however many servers are watching it.
//
// The lock is a file in the repository's shared git folder, so it is never committed and every worktree
// and every server on this machine sees the same one. It records the process doing the work. While that
// process lives, nobody else starts a coordinator there. When it is gone the lock is stale and can be taken.
//
// It covers coordinators that Foreman UI starts on this machine. It does not know about a session you
// open by hand, or about another computer working on the same repository.
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const NAME = 'foreman-coordinator.lock';
const STEAL_STALE_MS = 30_000;

function lockPath(repo) {
  try {
    const dir = execFileSync('git', ['-C', repo, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (dir) return path.join(path.resolve(repo, dir), NAME);
  } catch {}
  return path.join(repo, 'docs', 'plan', '.' + NAME);   // not a git repository
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
function commandOf(pid) {
  try { return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

// A holder is live while its coordinator runs. Before the coordinator exists, the starting server holds it.
// Process ids get reused, so a coordinator id must still look like a claude process.
function isLive(h) {
  if (!h) return false;
  if (h.host && h.host !== os.hostname()) return true;          // another machine: cannot check, so do not take it
  if (h.pid) { if (!alive(h.pid)) return false; const cmd = commandOf(h.pid); return !cmd || /claude/i.test(cmd); }
  return !!h.server && alive(h.server);
}

const readFile = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

function create(file, data) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data) + '\n', { flag: 'wx' }); return true; }
  catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}

// The current live holder, or null.
function holder(repo) {
  const h = readFile(lockPath(repo));
  return isLive(h) ? h : null;
}

// Returns a handle if the lock is now ours, otherwise null.
function acquire(repo) {
  const file = lockPath(repo);
  const token = crypto.randomBytes(8).toString('hex');
  const data = { token, server: process.pid, pid: null, host: os.hostname(), startedAt: new Date().toISOString() };
  const handle = { file, token };
  if (create(file, data)) return handle;

  const current = readFile(file);
  if (isLive(current)) return null;
  // A half-written lock reads as nothing. Treat it as taken unless it has been like that for a while.
  if (!current) { try { if (Date.now() - fs.statSync(file).mtimeMs < 5000) return null; } catch { return create(file, data) ? handle : null; } }

  // Taking over a stale lock: only one process may do it at a time, and it must look again once it may.
  const gate = file + '.takeover';
  try { fs.mkdirSync(gate); }
  catch {
    try { if (Date.now() - fs.statSync(gate).mtimeMs > STEAL_STALE_MS) fs.rmdirSync(gate); } catch {}
    return null;                                                  // someone else is taking it; try again later
  }
  try {
    if (isLive(readFile(file))) return null;
    fs.rmSync(file, { force: true });
    return create(file, data) ? handle : null;
  } finally { try { fs.rmdirSync(gate); } catch {} }
}

const mine = handle => { const h = readFile(handle.file); return h && h.token === handle.token ? h : null; };

// Record the coordinator's process id once it has started.
function setPid(handle, pid) {
  const h = mine(handle);
  if (!h) return;
  const tmp = `${handle.file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...h, pid }) + '\n');
  fs.renameSync(tmp, handle.file);
}

function release(handle) {
  if (handle && mine(handle)) fs.rmSync(handle.file, { force: true });
}

// Stop whichever coordinator holds the lock, including one a previous server left running.
function stopHolder(repo) {
  const h = holder(repo);
  if (!h || !h.pid || (h.host && h.host !== os.hostname())) return false;
  if (!/claude/i.test(commandOf(h.pid))) return false;           // never signal a process we cannot identify
  try { process.kill(h.pid, 'SIGTERM'); return true; } catch { return false; }
}

module.exports = { acquire, setPid, release, holder, stopHolder, lockPath };
