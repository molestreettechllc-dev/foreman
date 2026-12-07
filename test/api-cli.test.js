// The command-line tool against a real server: projects, epics, PRD, backlog, tokens and their limits.
const test = require('node:test');
const assert = require('node:assert');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const run = promisify(execFile);

const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-cli-'));
const PORT = 4500 + Math.floor(Math.random() * 400);
const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });   // no real coordinator
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FOREMAN_UI_DATA: path.join(tmp, 'data'), FOREMAN_UI_SCAN_ROOT: path.join(tmp, 'none'), FOREMAN_URL: `http://127.0.0.1:${PORT}`, FOREMAN_TOKEN: '' };

const cli = async (args, extra = {}) => {
  try { const r = await run(process.execPath, [path.join(ROOT, 'bin', 'foreman-ui.js'), ...args], { env: { ...env, ...extra } }); return { code: 0, out: r.stdout, err: r.stderr }; }
  catch (e) { return { code: e.code, out: e.stdout, err: e.stderr }; }
};
const proj = path.join(tmp, 'work', 'newthing');
const read = f => fs.readFileSync(path.join(proj, f), 'utf8');
let server;

test.before(async () => {
  server = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--port', String(PORT)], { env, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${PORT}/api/auth`); return; } catch { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
test.after(() => server.kill());

test('create a project, then give it a PRD, backlog items and epics', async () => {
  let r = await cli(['project', 'add', proj, '--create']);
  assert.strictEqual(r.code, 0, r.err);
  assert.ok(fs.existsSync(path.join(proj, '.git')));
  // keep the runner quiet for the rest of the test
  fs.writeFileSync(path.join(proj, 'docs', 'plan', 'foreman-ui.json'), '{"autoRun": false}');

  const prd = path.join(tmp, 'prd.md');
  fs.writeFileSync(prd, '# New thing\n\n## Problem\nIt does not exist.\n');
  r = await cli(['prd', 'set', 'newthing', prd]);
  assert.strictEqual(r.code, 0, r.err);
  assert.match(read('docs/plan/PRD.md'), /It does not exist/);
  assert.match((await cli(['prd', 'get', 'newthing'])).out, /# New thing/);

  assert.strictEqual((await cli(['backlog', 'add', 'newthing', 'bug', 'it crashes'])).code, 0);
  assert.strictEqual((await cli(['epic', 'add', 'newthing', 'Export to CSV', '--queue'])).code, 0);
  assert.match(read('docs/plan/BACKLOG.md'), /- Bug: it crashes/);
  assert.match(read('docs/plan/BACKLOG.md'), /- Epic: Export to CSV\./);

  assert.strictEqual((await cli(['epic', 'add', 'newthing', 'Add a login page'])).code, 0);
  assert.strictEqual((await cli(['epic', 'add', 'newthing', '--prd', prd])).code, 0);
  const requests = fs.readdirSync(path.join(proj, 'docs', 'plan', 'requests'));
  assert.strictEqual(requests.length, 2);

  const listed = JSON.parse((await cli(['status', '--json'])).out);
  assert.deepStrictEqual(listed.map(p => p.id), ['newthing']);
});

test('naming a project that does not exist fails instead of changing another one', async () => {
  const before = read('docs/plan/PRD.md');
  const r = await cli(['prd', 'set', 'typo', path.join(tmp, 'prd.md')]);
  assert.strictEqual(r.code, 1);
  assert.match(r.err, /no such project/);
  assert.strictEqual(read('docs/plan/PRD.md'), before);
});

test('bad input gives a clear message and a non-zero exit', async () => {
  assert.strictEqual((await cli(['epic', 'add', 'newthing'])).code, 2);
  assert.strictEqual((await cli(['nonsense'])).code, 2);
  assert.strictEqual((await cli(['project', 'add', proj, '--create'])).code, 1);          // not empty
  assert.match((await cli(['merge', 'newthing', '01'])).err, /no phase|needs --yes/);
  assert.match((await cli(['status'], { FOREMAN_URL: 'http://127.0.0.1:1' })).err, /cannot reach/);
});

test('token scopes: read cannot write, write cannot speak for you, admin can', async () => {
  const make = async (name, scope) => JSON.parse((await cli(['token', 'create', name, '--scope', scope, '--json'])).out).token;
  const reader = await make('reader', 'read'), writer = await make('writer', 'write'), boss = await make('boss', 'admin');
  assert.ok(!fs.readFileSync(path.join(env.FOREMAN_UI_DATA, 'tokens.json'), 'utf8').includes(writer), 'only hashes are stored');
  const as = t => ({ FOREMAN_TOKEN: t });

  assert.strictEqual((await cli(['status'], as(reader))).code, 0);
  assert.match((await cli(['backlog', 'add', 'newthing', 'idea', 'x'], as(reader))).err, /needs a token with write/);
  assert.strictEqual((await cli(['backlog', 'add', 'newthing', 'idea', 'from an agent'], as(writer))).code, 0);
  assert.match((await cli(['note', 'newthing', 'ship it'], as(writer))).err, /needs a token with admin/);
  assert.match((await cli(['project', 'remove', 'newthing'], as(writer))).err, /needs a token with admin/);
  assert.strictEqual((await cli(['note', 'newthing', 'ship it'], as(boss))).code, 0);
  assert.match((await cli(['status'], as('fm_wrong'))).err, /unknown or revoked/);
  await cli(['token', 'revoke', 'writer']);
  assert.match((await cli(['status'], as(writer))).err, /unknown or revoked/);
});
