// Remote boxes you can reach over SSH, for example a DigitalOcean droplet. This records them and checks they are
// ready to host a coordinator. Running a project on a box is the next step: for now the box is verified, not used.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const FILE = path.join(require('./paths').DATA_DIR, 'hosts.json');
const TARGET = /^(?:[A-Za-z_][\w.-]*@)?[A-Za-z0-9][A-Za-z0-9.-]*$/;   // user@host, host, or an alias from ~/.ssh/config. Never starts with "-".
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'box';

const list = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).hosts || []; } catch { return []; } };
const save = hosts => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ hosts }, null, 2) + '\n'); };

function add({ name, target }) {
  name = String(name || '').trim().slice(0, 40); target = String(target || '').trim();
  if (!name) throw new Error('Give the box a name');
  if (!TARGET.test(target)) throw new Error('Use user@host, a host name, or an alias from your SSH config');
  const hosts = list(); let id = slug(name), n = 2;
  while (hosts.some(h => h.id === id)) id = slug(name) + '-' + n++;
  hosts.push({ id, name, target }); save(hosts); return hosts;
}
const remove = id => save(list().filter(h => h.id !== id));

// Fixed script, no user input. Non-login SSH shells miss the usual tool folders, so add them.
const PROBE = `export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/.nvm/versions/node/$(ls $HOME/.nvm/versions/node 2>/dev/null | tail -1)/bin"
echo "os=$(uname -s) $(uname -m)"
for c in node git gh claude; do
  if command -v $c >/dev/null 2>&1; then echo "$c=$($c --version 2>/dev/null | head -1)"; else echo "$c=missing"; fi
done
if command -v claude >/dev/null 2>&1; then echo "claudelogin=$(claude auth status 2>/dev/null | grep -o '"loggedIn": *[a-z]*' | head -1 | grep -o '[a-z]*$')"; fi
if command -v gh >/dev/null 2>&1; then if gh auth status >/dev/null 2>&1; then echo "ghlogin=true"; else echo "ghlogin=false"; fi; fi
echo "disk=$(df -h "$HOME" | tail -1 | awk '{print $4}') free"`;

function sshError(stderr) {
  const s = String(stderr);
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION/i.test(s)) return 'The box\'s host key is not trusted yet. Run "ssh <target>" once in a terminal, accept it, then test again.';
  if (/Permission denied/i.test(s)) return 'The box did not accept your SSH key. Add your public key to ~/.ssh/authorized_keys on the box (or load it into ssh-agent).';
  if (/timed out|Connection refused|No route|Could not resolve/i.test(s)) return 'Could not reach the box. Check the address, that it is running, and that port 22 is open.';
  return s.trim().split('\n').slice(-2).join(' ') || 'SSH failed';
}

function test(id) {
  const h = list().find(x => x.id === id);
  if (!h) return Promise.reject(new Error('No such box'));
  return new Promise(resolve => {
    execFile('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', h.target, PROBE], { timeout: 30_000, maxBuffer: 1e6 }, (err, stdout, stderr) => {
      if (err && !stdout) return resolve({ ok: false, reachable: false, error: sshError(stderr || err.message), checks: [] });
      const v = Object.fromEntries(String(stdout).split('\n').map(l => l.split(/=(.*)/s)).filter(p => p[1] !== undefined).map(p => [p[0], p[1].trim()]));
      const has = k => v[k] && v[k] !== 'missing';
      const checks = [
        { key: 'os', label: 'System', ok: true, detail: v.os || 'unknown' },
        { key: 'node', label: 'Node.js', ok: has('node'), detail: has('node') ? v.node : 'not installed', fix: 'Install Node 20 or newer.' },
        { key: 'git', label: 'git', ok: has('git'), detail: has('git') ? v.git : 'not installed', fix: 'Install git.' },
        { key: 'gh', label: 'GitHub CLI', ok: has('gh'), detail: has('gh') ? v.gh : 'not installed', fix: 'Install the GitHub CLI (gh), used to open and merge pull requests.' },
        { key: 'ghlogin', label: 'GitHub sign-in', ok: v.ghlogin === 'true', detail: v.ghlogin === 'true' ? 'signed in' : 'not signed in', fix: 'Run "gh auth login" on the box. Prefer a token limited to the repos you want, with branch protection on main.' },
        { key: 'claude', label: 'Claude Code', ok: has('claude'), detail: has('claude') ? v.claude : 'not installed', fix: 'Install it: npm install -g @anthropic-ai/claude-code' },
        { key: 'claudelogin', label: 'Claude sign-in', ok: v.claudelogin === 'true', detail: v.claudelogin === 'true' ? 'signed in' : 'not signed in', fix: 'Run "claude auth login" on the box, or add an API key under Settings → Claude access.' },
        { key: 'disk', label: 'Disk space', ok: true, detail: v.disk || 'unknown' },
      ];
      resolve({ ok: checks.every(c => c.ok), reachable: true, checks });
    });
  });
}

module.exports = { list, add, remove, test };
