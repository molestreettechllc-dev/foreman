// A hub and a joined machine as two real servers: tokens, leases, presence, and what happens without the hub.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-fleet-'));
const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
// A stand-in coordinator, so nothing real ever runs.
fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 });

function repo(name) {
  const dir = path.join(tmp, name, 'shop');
  fs.mkdirSync(path.join(dir, 'docs', 'plan'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'plan', 'PLAN.md'), '# Shop\n');
  fs.writeFileSync(path.join(dir, 'docs', 'plan', 'foreman-ui.json'), '{"autoRun": false}\n');
  execFileSync('git', ['-C', dir, 'init', '-q']);
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'git@example.invalid:acme/shop.git']);
  return dir;
}
const env = (name, extra) => ({ ...process.env, PATH: `${bin}:${process.env.PATH}`, FOREMAN_UI_DATA: path.join(tmp, name, 'data'), FOREMAN_UI_SCAN_ROOT: path.join(tmp, name), FOREMAN_MACHINE: name, FOREMAN_HUB: '', FOREMAN_HUB_TOKEN: '', ...extra });
const cli = (e, ...a) => execFileSync(process.execPath, [path.join(root, 'bin', 'foreman-ui.js'), ...a], { env: e, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const wait = ms => new Promise(r => setTimeout(r, ms));

function serve(e, port) {
  const p = spawn(process.execPath, [path.join(root, 'server.js'), '--port', String(port)], { env: e, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  const call = async (method, route, body) => {
    const r = await fetch(url + route, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const ready = async () => { for (let i = 0; i < 80; i++) { try { await call('GET', '/api/auth'); return; } catch { await wait(100); } } throw new Error('server did not start'); };
  return { p, url, call, ready };
}

test('a joined machine reports in, is refused what another holds, and waits without the hub', async () => {
  repo('hubbox'); const laptopRepo = repo('laptop');
  const base = 4700 + (process.pid % 200) * 2;
  const hubEnv = env('hubbox');
  const hub = serve(hubEnv, base);
  let spoke;
  try {
    await hub.ready();
    const token = cli(hubEnv, 'token', 'create', 'laptop', '--scope', 'write').trim().split('\n').pop();
    spoke = serve(env('laptop', { FOREMAN_HUB: hub.url, FOREMAN_HUB_TOKEN: token }), base + 1);
    await spoke.ready(); await wait(700);

    let fleet = (await hub.call('GET', '/api/fleet')).body;
    assert.deepEqual(fleet.machines.map(m => m.name), ['hubbox', 'laptop']);
    assert.equal((await spoke.call('GET', '/api/fleet')).body.role, 'joined');

    // Someone works by hand on the hub box, so the laptop's coordinator must not start.
    assert.match(cli({ ...hubEnv, FOREMAN_URL: hub.url, FOREMAN_TOKEN: token }, 'claim', path.join(tmp, 'hubbox', 'shop')), /Claimed example\.invalid\/acme\/shop/);
    const refused = await spoke.call('POST', '/api/runner/start?project=shop');
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /hubbox has this repository \(claimed by hand\)/);

    cli({ ...hubEnv, FOREMAN_URL: hub.url, FOREMAN_TOKEN: token }, 'unclaim', path.join(tmp, 'hubbox', 'shop'));
    assert.equal((await spoke.call('POST', '/api/runner/start?project=shop')).status, 200);
    fleet = (await hub.call('GET', '/api/fleet')).body;
    assert.equal(fleet.leases[0].machine, 'laptop');
    assert.equal((await hub.call('GET', '/api/projects')).body.projects[0].heldBy.machine, 'laptop');
    const blocked = await hub.call('POST', '/api/runner/start?project=shop');
    assert.match(blocked.body.error, /laptop has this repository/);

    await spoke.call('POST', '/api/runner/stop?project=shop');
    for (let i = 0; i < 50 && (await hub.call('GET', '/api/fleet')).body.leases.length; i++) await wait(100);
    assert.equal((await hub.call('GET', '/api/fleet')).body.leases.length, 0, 'stopping frees the lease');

    hub.p.kill(); await wait(300);
    const offline = await spoke.call('POST', '/api/runner/start?project=shop');
    assert.equal(offline.status, 409);
    assert.match(offline.body.error, /Cannot reach the hub/);

    fs.writeFileSync(path.join(laptopRepo, 'docs', 'plan', 'foreman-ui.json'), '{"autoRun": false, "localOnly": true}\n');
    assert.equal((await spoke.call('POST', '/api/runner/start?project=shop')).status, 200, 'local-only work needs no hub');
    await spoke.call('POST', '/api/runner/stop?project=shop');
    await wait(500);
  } finally { hub.p.kill(); spoke?.p.kill(); }
});
