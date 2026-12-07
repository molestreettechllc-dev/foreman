#!/usr/bin/env node
// `npm run demo`: three made-up projects, in throwaway copies with their own git repositories and their own
// data folder, so nothing touches your real projects or ~/.foreman-ui. Coordinators are switched off.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'demo', 'projects');
const WORK = path.join(ROOT, 'demo', '.workspace');
const DATA = path.join(ROOT, 'demo', '.data');
const PORT = process.env.PORT || '4400';

fs.rmSync(WORK, { recursive: true, force: true });
fs.rmSync(DATA, { recursive: true, force: true });
fs.cpSync(SRC, WORK, { recursive: true });

for (const name of fs.readdirSync(WORK)) {
  const repo = path.join(WORK, name);
  const status = path.join(repo, 'docs', 'plan', 'status.json');
  if (fs.existsSync(status)) fs.writeFileSync(status, fs.readFileSync(status, 'utf8').replace('__NOW__', new Date().toISOString()));
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.invalid', ...a], { stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('add', '-A'); git('commit', '-q', '-m', 'Demo project');
  // A branch per phase, one commit ahead of main, so finished epics can show their merge button.
  for (const f of fs.readdirSync(path.join(repo, 'docs', 'plan', 'phases'))) {
    const branch = 'phase-' + f.replace(/\.md$/, '');
    git('checkout', '-q', '-b', branch); git('commit', '-q', '--allow-empty', '-m', `Work for ${branch}`); git('checkout', '-q', 'main');
  }
  // A placeholder GitHub remote. Nothing is fetched from it or pushed to it unless you confirm a merge, which then fails.
  git('remote', 'add', 'origin', `https://github.com/example-invalid-owner/${name}-demo.git`);
  git('update-ref', 'refs/remotes/origin/main', 'main');
}

console.log(`Demo → http://localhost:${PORT}`);
spawn(process.execPath, [path.join(ROOT, 'server.js'), '--port', PORT], {
  stdio: 'inherit', env: { ...process.env, FOREMAN_UI_DATA: DATA, FOREMAN_UI_SCAN_ROOT: WORK },
});
