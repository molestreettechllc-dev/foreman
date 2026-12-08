const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFleet, normalizeKey, RUN_TTL_MS, ONLINE_MS } = require('../lib/fleet');

function setup() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-')), 'fleet.json');
  const clock = { t: 1_000_000 };
  const changes = { n: 0 };
  const open = () => createFleet({ file, now: () => clock.t, onChange: () => changes.n++ });
  return { fleet: open(), open, clock, changes };
}

test('the same repository has one name however it was cloned', () => {
  const want = 'github.com/acme/shop';
  for (const url of ['git@github.com:Acme/Shop.git', 'https://github.com/acme/shop', 'https://user:secret@github.com/acme/shop.git', 'ssh://git@github.com/acme/shop.git/']) assert.equal(normalizeKey(url), want, url);
});

test('one machine at a time, and a branch lease only blocks that branch', () => {
  const { fleet } = setup();
  assert.ok(fleet.claim({ repo: 'a/b', branch: 'epic-1', machine: 'one' }).ok);
  assert.equal(fleet.claim({ repo: 'a/b', branch: 'epic-1', machine: 'two' }).holder.machine, 'one');
  assert.ok(fleet.claim({ repo: 'a/b', branch: 'epic-2', machine: 'two' }).ok);
  assert.equal(fleet.claim({ repo: 'a/b', machine: 'three' }).ok, false, 'the whole repository overlaps any branch');
  assert.ok(fleet.claim({ repo: 'a/b', branch: 'epic-1', machine: 'one' }).ok, 'claiming again renews');
});

test('a hand-held lease also blocks a coordinator on the same machine', () => {
  const { fleet } = setup();
  assert.ok(fleet.claim({ repo: 'a/b', machine: 'one', kind: 'manual' }).ok);
  assert.equal(fleet.claim({ repo: 'a/b', machine: 'one' }).ok, false);
  assert.equal(fleet.release({ repo: 'a/b', machine: 'one', kind: 'manual' }), 1);
  assert.ok(fleet.claim({ repo: 'a/b', machine: 'one' }).ok);
});

test('leases expire, heartbeats renew them and report the ones that were lost', () => {
  const { fleet, clock } = setup();
  fleet.claim({ repo: 'a/b', machine: 'one' });
  clock.t += RUN_TTL_MS - 1000;
  assert.deepEqual(fleet.heartbeat({ machine: 'one', holding: [{ repo: 'a/b' }] }).lost, []);
  clock.t += RUN_TTL_MS - 1000;
  assert.equal(fleet.claim({ repo: 'a/b', machine: 'two' }).ok, false);
  clock.t += RUN_TTL_MS;
  assert.ok(fleet.claim({ repo: 'a/b', machine: 'two' }).ok);
  assert.equal(fleet.heartbeat({ machine: 'one', holding: [{ repo: 'a/b' }] }).lost[0].holder.machine, 'two');
});

test('presence survives a restart, goes offline, and only real changes are announced', () => {
  const { fleet, open, clock, changes } = setup();
  const beat = { machine: 'one', url: 'javascript:alert(1)', projects: [{ name: 'shop', repo: 'a/b', run: 'idle' }] };
  fleet.heartbeat(beat);
  fleet.heartbeat(beat);
  assert.equal(changes.n, 1);
  assert.equal(fleet.snapshot().machines[0].url, '', 'only web addresses become links');
  clock.t += ONLINE_MS + 1;
  assert.equal(open().snapshot().machines[0].online, false);
  assert.ok(fleet.forget('one'));
  assert.equal(fleet.snapshot().machines.length, 0);
});
