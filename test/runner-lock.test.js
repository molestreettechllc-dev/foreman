// Two servers, one repository: only one coordinator may start, and a restarted server can still see and stop it.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-run-'));
process.env.FOREMAN_UI_DATA = path.join(tmp, 'data');
const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
// A stand-in coordinator that just stays alive, under the name "claude".
fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho "$$" >> "' + tmp + '/started"\nwhile true; do sleep 1; done\n', { mode: 0o755 });
process.env.PATH = `${bin}:${process.env.PATH}`;

const { createRunner } = require('../lib/runner');
const lock = require('../lib/lock');

const repo = path.join(tmp, 'repo');
fs.mkdirSync(path.join(repo, 'docs', 'plan'), { recursive: true });
execFileSync('git', ['-C', repo, 'init', '-q']);

const state = {
  hasPlan: true, requests: [], questions: [], coordinator: null,
  queue: { items: [], nextId: null },
  phases: [{ file: '01-a.md', status: 'approved', closed: false, tasks: [{ n: 1, state: 'ready', done: false }] }],
  settings: { mode: 'auto', paused: false, autoRun: true, runningEpics: [], models: {}, effort: {} },
};
const server = () => createRunner({ entries: () => [{ id: 'repo', path: repo }], getProject: () => ({ state: () => state }), protocolFile: 'PROTOCOL.md' });
const started = () => { try { return fs.readFileSync(path.join(tmp, 'started'), 'utf8').trim().split('\n').length; } catch { return 0; } };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (!fn() && Date.now() < end) await wait(100); return fn(); };

test('a second server does not start a coordinator, and can stop the one that is running', async () => {
  const a = server(), b = server();
  try {
    a.tick();
    assert.ok(await until(() => started() === 1), 'first server started one run');
    b.tick();
    await wait(600);
    assert.strictEqual(started(), 1, 'second server must not start another');
    const seen = b.info(repo, state);
    assert.ok(seen.running && seen.elsewhere, 'second server sees it as running elsewhere');
    assert.throws(() => b.runNow({ id: 'repo', path: repo }), /already working/);

    b.stop({ id: 'repo', path: repo });            // what Stop does after a restart
    assert.ok(await until(() => !lock.holder(repo)), 'the run was stopped and the lock freed');
  } finally { a.stopAll(); b.stopAll(); lock.stopHolder(repo); }
});
