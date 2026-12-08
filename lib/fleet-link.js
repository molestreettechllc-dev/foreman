// This server's place among several computers.
//
// With no hub configured this server is the hub: it keeps the registry itself. Joined to a hub, it asks the
// hub before running a coordinator and reports what it is doing. A shared project does not start while the
// hub cannot be reached, because nobody could tell whether another machine is on it. A project marked
// "localOnly" never asks.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DATA_DIR } = require('./paths');
const { createFleet, repoKey, webUrl } = require('./fleet');

const CONFIG = path.join(DATA_DIR, 'hub.json');
const BEAT_MS = 10_000;

function config() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch {}
  return {
    hub: webUrl(process.env.FOREMAN_HUB || c.hub || '').replace(/\/+$/, ''),
    token: process.env.FOREMAN_HUB_TOKEN || c.token || '',
    machine: String(process.env.FOREMAN_MACHINE || c.machine || os.hostname().replace(/\.local$/, '')).slice(0, 60),
    url: webUrl(process.env.FOREMAN_PUBLIC_URL || c.url || ''),
  };
}
function saveConfig(patch) {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch {}
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify({ ...c, ...patch }, null, 2) + '\n', { mode: 0o600 });
}

// describe(): this server's projects as [{ name, path, run, note, waiting, localOnly, active }], where active
// means a coordinator is running there now, including one a previous server process left behind.
// onLost(path): another machine took a repository we were working on.
function createLink({ describe, onChange = () => {}, onLost = () => {} }) {
  const cfg = config();
  const spoke = !!cfg.hub;
  const registry = spoke ? null : createFleet({ file: path.join(DATA_DIR, 'fleet.json'), onChange });
  const holding = new Map();   // repo path -> repository key, while a coordinator runs
  const keys = new Map();
  const keyOf = repo => { if (!keys.has(repo)) keys.set(repo, repoKey(repo)); return keys.get(repo); };
  const status = { error: '', leases: [], snapshot: null, at: 0 };
  const refused = new Map();   // repo path -> why the last claim failed

  async function hub(method, route, body) {
    const r = await fetch(cfg.hub + route, {
      method, signal: AbortSignal.timeout(8000),
      headers: { authorization: `Bearer ${cfg.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `The hub answered ${r.status}`);
    return j;
  }

  const why = h => `${h.machine} has ${h.branch === '*' ? 'this repository' : 'branch ' + h.branch}${h.kind === 'manual' ? ' (claimed by hand)' : ''}`;
  function settle(repo, r) {
    if (r.ok) { refused.delete(repo); holding.set(repo, keyOf(repo)); return true; }
    refused.set(repo, why(r.holder));
    return false;
  }

  // Returns true or false on the hub, and a promise of it on a joined machine.
  function claim(repo, { localOnly = false } = {}) {
    if (localOnly) { refused.delete(repo); return true; }
    const req = { repo: keyOf(repo), machine: cfg.machine, kind: 'coordinator' };
    if (!spoke) return settle(repo, registry.claim(req));
    return hub('POST', '/api/fleet/lease', req).then(r => settle(repo, r), e => {
      refused.set(repo, `Cannot reach the hub (${e.message}), so shared work waits.`);
      return false;
    });
  }

  function release(repo) {
    const key = holding.get(repo);
    if (!key) return;
    holding.delete(repo);
    const req = { repo: key, machine: cfg.machine, kind: 'coordinator' };
    if (!spoke) registry.release(req);
    else hub('DELETE', '/api/fleet/lease', req).catch(() => {});   // it expires on its own if this is lost
  }

  const adopted = new Set();
  // A joined machine only hears from the hub when it asks, so tell this server's browsers when the answer differs.
  let seen = '';
  function announce() {
    const v = view();
    const sig = JSON.stringify([v.error, v.leases.map(l => [l.id, l.machine]), v.machines.map(m => [m.name, m.online, m.projects])]);
    if (sig !== seen) { seen = sig; onChange(); }
  }
  async function beat() {
    const mine = describe();
    for (const p of mine) {
      if (p.active && !p.localOnly && !holding.has(p.path)) { holding.set(p.path, keyOf(p.path)); adopted.add(p.path); }
      else if (!p.active && adopted.delete(p.path)) release(p.path);
    }
    const projects = mine.map(p => ({ name: p.name, repo: keyOf(p.path), run: p.run, note: p.note, waiting: p.waiting, localOnly: p.localOnly }));
    const msg = { machine: cfg.machine, platform: process.platform, url: cfg.url, projects, holding: [...holding.values()].map(repo => ({ repo })) };
    try {
      const r = spoke ? await hub('POST', '/api/fleet/heartbeat', msg) : registry.heartbeat(msg);
      status.error = ''; status.leases = r.leases; status.at = Date.now();
      if (spoke) status.snapshot = await hub('GET', '/api/fleet');
      for (const l of r.lost) for (const [repo, key] of holding) if (key === l.repo) { holding.delete(repo); refused.set(repo, why(l.holder)); onLost(repo); }
    } catch (e) { status.error = e.message; }
    if (spoke) announce();
  }

  let timer;
  function start() { beat(); timer = setInterval(beat, BEAT_MS); timer.unref?.(); }

  // What the UI shows for one repository: who else holds it.
  function holderOf(repo) {
    const key = keyOf(repo);
    const leases = spoke ? status.leases : registry.snapshot().leases;
    const l = leases.find(x => x.repo === key && !(x.machine === cfg.machine && x.kind === 'coordinator'));
    return l ? { machine: l.machine, branch: l.branch, kind: l.kind } : null;
  }

  function view() {
    const { machines = [], leases = [], links } = spoke ? status.snapshot || {} : registry.snapshot();
    return { machine: cfg.machine, role: spoke ? 'joined' : 'hub', hub: cfg.hub || null, error: status.error, machines, leases, ...(links ? { links } : {}) };
  }

  return { cfg, spoke, registry, claim, release, start, beat, view, holderOf, keyOf, refusal: repo => refused.get(repo) || '' };
}

module.exports = { createLink, config, saveConfig, CONFIG };
