// The hub's side of working from several computers: who is online, and who holds which repository.
//
// A lease covers a repository, or one branch of it, for one machine. Leases expire unless renewed, so a
// machine that crashes or drops off the network does not block the others for good. Only the hub process
// writes this file, so claiming is atomic without any file locking.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ALL = '*';                       // the whole repository
const RUN_TTL_MS = 10 * 60_000;        // a coordinator's lease, renewed with every heartbeat
const MANUAL_HOURS = 8;                // a lease someone took by hand
const MAX_HOURS = 72;
const ONLINE_MS = 45_000;
const KINDS = ['coordinator', 'manual'];

// The same repository must get the same name on every computer: its origin address, else its folder name.
function repoKey(repo) {
  let url = '';
  try { url = execFileSync('git', ['-C', repo, 'config', '--get', 'remote.origin.url'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
  return normalizeKey(url || repo.split(/[\\/]/).filter(Boolean).pop() || '');
}
function normalizeKey(s) {
  return String(s || '').trim()
    .replace(/^[a-z+]+:\/\//i, '').replace(/^[^@/]+@/, '')        // scheme and user (and any password in it)
    .replace(/^([^/:]+):(?!\d+\/)/, '$1/')                          // host:owner/repo
    .replace(/\.git\/?$/i, '').replace(/\/+$/, '').toLowerCase().slice(0, 200);
}

const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const webUrl = v => { try { const u = new URL(String(v)); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; } };

function createFleet({ file, now = Date.now, onChange = () => {} }) {
  let data = { machines: {}, leases: [] };
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); data = { machines: d.machines || {}, leases: d.leases || [] }; } catch {}

  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  const live = () => (data.leases = data.leases.filter(l => l.expiresAt > now()));
  const overlaps = (a, b) => a === ALL || b === ALL || a === b;

  function clean({ repo, branch, machine, kind }) {
    const c = { repo: normalizeKey(repo), branch: text(branch, 200) || ALL, machine: text(machine, 60), kind: KINDS.includes(kind) ? kind : 'coordinator' };
    if (!c.repo || !c.machine) throw new Error('A lease needs a repository and a machine name');
    return c;
  }

  // Taking a lease you already hold renews it. A coordinator and a hand-held lease conflict even on one
  // machine, because two sessions in one checkout can corrupt it just as two computers can.
  function claim(req) {
    const c = clean(req);
    const holder = live().find(l => l.repo === c.repo && overlaps(l.branch, c.branch) && !(l.machine === c.machine && l.kind === c.kind));
    if (holder) return { ok: false, holder };
    const hours = Math.min(MAX_HOURS, Math.max(0.1, Number(req.hours) || MANUAL_HOURS));
    const ttl = c.kind === 'manual' ? hours * 3600_000 : RUN_TTL_MS;
    let lease = data.leases.find(l => l.repo === c.repo && l.branch === c.branch && l.machine === c.machine && l.kind === c.kind);
    const fresh = !lease;
    if (fresh) data.leases.push(lease = { id: crypto.randomBytes(8).toString('hex'), ...c, note: text(req.note, 200), since: now() });
    lease.expiresAt = now() + ttl;
    save();
    if (fresh) onChange();
    return { ok: true, lease };
  }

  function release({ id, ...req }) {
    const before = live().length;
    if (id) data.leases = data.leases.filter(l => l.id !== id);
    else {
      const c = clean(req);
      data.leases = data.leases.filter(l => !(l.repo === c.repo && l.machine === c.machine && l.kind === c.kind && (c.branch === ALL || l.branch === c.branch)));
    }
    const removed = before - data.leases.length;
    if (removed) { save(); onChange(); }
    return removed;
  }

  // A machine says it is here, what it is doing, and which coordinator leases it still needs.
  function heartbeat(b) {
    const name = text(b.machine, 60);
    if (!name) throw new Error('Name the machine');
    const projects = (Array.isArray(b.projects) ? b.projects : []).slice(0, 200).map(p => ({
      name: text(p.name, 80), repo: normalizeKey(p.repo), branch: text(p.branch, 200), run: text(p.run, 20),
      note: text(p.note, 200), waiting: Number(p.waiting) || 0, localOnly: !!p.localOnly,
    }));
    const next = { name, platform: text(b.platform, 20), url: webUrl(b.url), projects };
    const prev = data.machines[name];
    const changed = !prev || now() - prev.seenAt > ONLINE_MS || JSON.stringify({ ...prev, seenAt: 0 }) !== JSON.stringify({ ...next, seenAt: 0 });
    data.machines[name] = { ...next, seenAt: now() };
    const lost = [];
    for (const h of Array.isArray(b.holding) ? b.holding.slice(0, 50) : []) {
      const r = claim({ ...h, machine: name, kind: 'coordinator' });
      if (!r.ok) lost.push({ repo: normalizeKey(h.repo), holder: r.holder });
    }
    save();
    if (changed) onChange();
    return { ok: true, lost, leases: live() };
  }

  function forget(name) {
    if (!data.machines[name]) return false;
    delete data.machines[name];
    data.leases = data.leases.filter(l => l.machine !== name);
    save(); onChange();
    return true;
  }

  function snapshot() {
    return {
      machines: Object.values(data.machines).map(m => ({ ...m, online: now() - m.seenAt <= ONLINE_MS })).sort((a, b) => a.name.localeCompare(b.name)),
      leases: live().slice(),
    };
  }

  return { claim, release, heartbeat, forget, snapshot };
}

module.exports = { createFleet, repoKey, normalizeKey, webUrl, ALL, RUN_TTL_MS, ONLINE_MS };
