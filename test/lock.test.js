// node --test: one coordinator per repository.
const test = require('node:test');
const assert = require('node:assert');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const lock = require('../lib/lock');

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-lock-'));
  execFileSync('git', ['-C', dir, 'init', '-q']);
  return dir;
}
const write = (dir, data) => fs.writeFileSync(lock.lockPath(dir), JSON.stringify(data));
const DEAD = 2 ** 22;   // above any real process id

test('the lock lives in the git folder, so it is never committed', () => {
  const dir = repo();
  assert.strictEqual(fs.realpathSync(path.dirname(lock.lockPath(dir))), fs.realpathSync(path.join(dir, '.git')));
});

test('a second acquire is refused until the first releases', () => {
  const dir = repo();
  const first = lock.acquire(dir);
  assert.ok(first);
  assert.strictEqual(lock.acquire(dir), null);
  lock.release(first);
  assert.ok(lock.acquire(dir));
});

test('a lock whose process is gone is taken over', () => {
  const dir = repo();
  write(dir, { token: 'old', server: DEAD, pid: DEAD, host: os.hostname() });
  assert.strictEqual(lock.holder(dir), null);
  assert.ok(lock.acquire(dir));
});

test('a reused process id that is not claude does not block forever', () => {
  const dir = repo();
  write(dir, { token: 'old', server: DEAD, pid: process.pid, host: os.hostname() });   // alive, but this is node
  assert.ok(lock.acquire(dir));
});

test('a lock from another machine is left alone', () => {
  const dir = repo();
  write(dir, { token: 'x', server: 1, pid: DEAD, host: 'some-other-machine' });
  assert.strictEqual(lock.acquire(dir), null);
  assert.strictEqual(lock.stopHolder(dir), false);
});

test('releasing with a stale handle does not remove the new holder', () => {
  const dir = repo();
  const old = lock.acquire(dir);
  fs.rmSync(lock.lockPath(dir));
  const current = lock.acquire(dir);
  lock.release(old);
  assert.ok(lock.holder(dir));
  lock.release(current);
});

test('many processes racing for one repository: exactly one wins, with or without a stale lock', async () => {
  for (const stale of [false, true]) {
    const dir = repo();
    if (stale) write(dir, { token: 'old', server: DEAD, pid: DEAD, host: os.hostname() });
    const code = `const l=require(${JSON.stringify(require.resolve('../lib/lock'))});
      process.stdin.once('data',()=>{const h=l.acquire(${JSON.stringify(dir)});process.stdout.write(h?'WON':'lost');setTimeout(()=>process.exit(0),1500)});`;
    const kids = Array.from({ length: 12 }, () => spawn(process.execPath, ['-e', code]));
    const out = kids.map(k => new Promise(done => { let s = ''; k.stdout.on('data', d => (s += d)); k.on('exit', () => done(s)); }));
    await new Promise(r => setTimeout(r, 400));
    kids.forEach(k => k.stdin.write('go'));
    const results = await Promise.all(out);
    assert.strictEqual(results.filter(r => r === 'WON').length, 1, `stale=${stale}: ${results.join(',')}`);
  }
});
