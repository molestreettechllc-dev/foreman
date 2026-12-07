// Merging a finished epic's branch into the default branch. Only ever done on the CEO's click.
//
// Reading is cheap and local (git refs only). The merge itself goes through GitHub: push the branch if it is
// not there, find or open a pull request, merge it. That respects branch protection and never touches the
// working tree a coordinator may be using.
const { execFile, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const run = promisify(execFile);

const ENV = { ...process.env, PATH: `${process.env.PATH || ''}:/opt/homebrew/bin:/usr/local/bin`, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' };
const DIR = require('./paths').DATA_DIR;
const MERGES = path.join(DIR, 'merges.json');
const SAFE_REF = /^[\w][\w./-]*$/;

const git = (repo, args, timeout = 8000) => {
  try { return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout, env: ENV, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return null; }
};
const gitOk = (repo, args) => { try { execFileSync('git', ['-C', repo, ...args], { timeout: 8000, env: ENV, stdio: 'ignore' }); return 0; } catch (e) { return e.status == null ? -1 : e.status; } };

function ghRepo(repo) {
  const url = git(repo, ['remote', 'get-url', 'origin']) || '';
  const m = url.match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

// You merge to main. Prefer main or master when they exist; origin/HEAD can point at a stale branch,
// so it is only the last resort.
function baseBranch(repo) {
  const has = b => gitOk(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${b}`]) === 0 || gitOk(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`]) === 0;
  for (const b of ['main', 'master']) if (has(b)) return b;
  const head = git(repo, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  return head ? head.replace(/^origin\//, '') : null;
}

function branches(repo, base) {
  const out = git(repo, ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads', 'refs/remotes/origin']) || '';
  const seen = new Set();
  return out.split('\n').map(s => s.replace(/^origin\//, '')).filter(b => b && b !== 'HEAD' && b !== 'origin' && b !== base && !seen.has(b) && seen.add(b)).slice(0, 40);
}

function recorded() { try { return JSON.parse(fs.readFileSync(MERGES, 'utf8')); } catch { return {}; } }
function record(key, v) { const all = recorded(); all[key] = v; fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(MERGES, JSON.stringify(all, null, 2) + '\n'); }

// Which branch carries this epic: an explicit "Branch:" line in the phase file, else a branch named after it.
function resolveBranch(all, phaseFile, phaseMd) {
  const explicit = ((phaseMd || '').match(/^Branch:\s*(\S+)/m) || [])[1];
  if (explicit) return { name: explicit, source: 'phase file' };
  const slug = phaseFile.replace(/\.md$/, '');
  const num = slug.slice(0, 2);
  const hit = all.find(b => b.includes(slug)) || all.find(b => new RegExp(`^(phase|epic|feature)[-/]0?${Number(num)}(?:[-/]|$)`, 'i').test(b));
  return hit ? { name: hit, source: 'matched by name' } : { name: null, source: null };
}

const cache = new Map();   // repo|phase -> { at, value }
function mergeInfo(repo, phaseFile, phaseMd) {
  const key = `${repo}|${phaseFile}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 20_000) return hit.value;
  const base = baseBranch(repo);
  const all = base ? branches(repo, base) : [];
  const { name, source } = resolveBranch(all, phaseFile, phaseMd);
  const rec = recorded()[key];
  let state = 'unknown', pushed = 'unknown';
  if (rec) state = 'merged';
  else if (name && base) {
    const hasLocal = gitOk(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]) === 0;
    const hasRemote = gitOk(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${name}`]) === 0;
    const ref = hasLocal ? name : hasRemote ? `origin/${name}` : null;
    const baseRef = gitOk(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${base}`]) === 0 ? `origin/${base}` : base;
    if (ref) {
      const r = gitOk(repo, ['merge-base', '--is-ancestor', ref, baseRef]);
      state = r === 0 ? 'merged' : r === 1 ? 'unmerged' : 'unknown';
      pushed = !hasRemote ? 'no' : !hasLocal ? 'yes' : git(repo, ['rev-parse', name]) === git(repo, ['rev-parse', `origin/${name}`]) ? 'yes' : 'ahead';
    }
  }
  const value = { base, branch: name, source, state, pushed, branches: all, github: ghRepo(repo), pr: rec ? rec.pr : null };
  cache.set(key, { at: Date.now(), value });
  return value;
}
const bust = repo => { for (const k of cache.keys()) if (k.startsWith(repo + '|')) cache.delete(k); };

async function gh(repo, args, timeout = 60_000) {
  try { const { stdout } = await run('gh', args, { cwd: repo, timeout, env: ENV, maxBuffer: 4e6 }); return stdout.trim(); }
  catch (e) { throw new Error(String(e.stderr || e.message).trim().split('\n').slice(-3).join(' ')); }
}

// Push if needed, find or open the pull request, merge it. Never --admin, never --auto, never force.
async function mergeEpic({ repo, phaseFile, phaseMd, title, goal, branch, method = 'merge', deleteBranch = false }) {
  if (!SAFE_REF.test(branch || '')) throw new Error('Choose a branch to merge');
  const base = baseBranch(repo);
  if (!base) throw new Error('Could not tell which branch is the default one');
  if (branch === base) throw new Error('That is the default branch already');
  const slug = ghRepo(repo);
  if (!slug) throw new Error('This repo has no GitHub remote called origin, so there is nothing to merge through');
  if (!['merge', 'squash', 'rebase'].includes(method)) method = 'merge';
  const key = `${repo}|${phaseFile}`;

  const hasLocal = gitOk(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]) === 0;
  if (hasLocal) {
    try { await run('git', ['-C', repo, 'push', 'origin', `refs/heads/${branch}:refs/heads/${branch}`], { timeout: 90_000, env: ENV }); }
    catch (e) { throw new Error('Could not push the branch: ' + String(e.stderr || e.message).trim().split('\n').slice(-2).join(' ')); }
  }
  const found = JSON.parse((await gh(repo, ['pr', 'list', '--repo', slug, '--head', branch, '--state', 'all', '--json', 'number,state,url,mergedAt', '--limit', '1'])) || '[]')[0];
  let pr = found;
  if (found && found.state === 'MERGED') { record(key, { branch, pr: found.url, at: new Date().toISOString(), method: 'already merged' }); bust(repo); return { pr: found.url, already: true }; }
  if (!found || found.state === 'CLOSED') {
    const url = await gh(repo, ['pr', 'create', '--repo', slug, '--base', base, '--head', branch, '--title', `Epic ${phaseFile.slice(0, 2)}: ${title}`, '--body', `${goal || title}\n\nMerged from Foreman UI by the CEO.`]);
    pr = { url: url.split('\n').pop(), number: url.split('/').pop() };
  }
  const flags = ['pr', 'merge', String(pr.number), '--repo', slug, `--${method}`];
  if (deleteBranch) flags.push('--delete-branch');
  await gh(repo, flags);
  record(key, { branch, pr: pr.url, at: new Date().toISOString(), method });
  try { await run('git', ['-C', repo, 'fetch', '--quiet', '--prune', 'origin'], { timeout: 60_000, env: ENV }); } catch {}
  bust(repo);
  return { pr: pr.url };
}

// A plain fetch keeps the remote refs fresh. It never touches the working tree.
async function fetchRemote(repo) {
  if (!ghRepo(repo)) return;
  try { await run('git', ['-C', repo, 'fetch', '--quiet', '--prune', 'origin'], { timeout: 45_000, env: ENV }); bust(repo); } catch {}
}

module.exports = { mergeInfo, mergeEpic, fetchRemote, bust, ghRepo };
