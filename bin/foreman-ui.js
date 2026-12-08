#!/usr/bin/env node
// Command-line client for a running Foreman UI server. For people, scripts and agents.
// No dependencies. Add --json to any command for machine-readable output.
const fs = require('fs');
const path = require('path');

const HELP = `foreman-ui <command> [options]

Projects
  status                                    every project, its state and what waits on you
  project add <folder>                      import a repository (builds a plan if it has none)
  project add <folder> --create             start a new, empty project there
  project show <project>                    epics, Inbox and queue of one project
  project pause <project> | resume <project>
  project remove <project>                  take it off the list; files stay      (admin)

Work
  epic add <project> "<what to build>"      start an epic from a description
  epic add <project> --prd <file>           ... from a PRD
  epic add <project> --notes <file>         ... write a PRD from notes first
  epic add <project> "<title>" --queue      put it in the backlog for later
  epic list <project>
  prd get <project>
  prd set <project> <file | ->              replace the PRD ("-" reads standard input)
  backlog list <project>
  backlog add <project> <idea|bug|check> "<text>"
  run <project> | stop <project>            start or stop the coordinator

Your decisions (these need an admin token when tokens are used)
  inbox [<project>]                         what is waiting on you
  reply <project> <Q-id> "<answer>"
  note <project> "<message to the coordinator>"
  approve <project> <phase>                 approve a drafted plan
  merge <project> <phase> --yes             merge a finished epic into main

Several computers
  fleet                                     machines, what they hold, and links
  fleet join <hub-url> --token <t> [--name <machine>] [--public-url <url>]
  fleet leave                               stop reporting to the hub
  claim [folder] [--branch <b>] [--hours <n>] [--note <text>]
                                            hold a repository while you work in it by hand
  unclaim [folder] [--branch <b>]
  link add <name> <url> | link remove <name> | link list     (run on the hub)

Tokens (run on the server's machine)
  token create <name> [--scope read|write|admin]
  token list | token revoke <name>

Options
  --url <url>      server address        (env FOREMAN_URL, default http://localhost:4317)
  --token <token>  API token             (env FOREMAN_TOKEN)
  --title <text>   name for a new epic
  --json           print JSON
`;

const argv = process.argv.slice(2);
const FLAGS_WITH_VALUE = new Set(['url', 'token', 'title', 'prd', 'notes', 'scope', 'method', 'name', 'public-url', 'branch', 'hours', 'note']);
const opts = {}, args = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--') { args.push(...argv.slice(i + 1)); break; }
  if (!a.startsWith('--')) { args.push(a); continue; }
  const [k, inline] = a.slice(2).split(/=(.*)/s);
  if (FLAGS_WITH_VALUE.has(k)) {
    opts[k] = inline !== undefined ? inline : argv[++i];
    if (opts[k] === undefined) usage(`--${k} needs a value`);
  } else opts[k] = true;
}
let BASE = String(opts.url || process.env.FOREMAN_URL || 'http://localhost:4317').replace(/\/+$/, '');
let TOKEN = opts.token || process.env.FOREMAN_TOKEN;

function usage(msg) { if (msg) console.error(msg + '\n'); console.error(HELP); process.exit(2); }
function fail(msg) { console.error('error: ' + msg); process.exit(1); }
const need = (v, what) => (v === undefined || v === '' ? usage(`Missing ${what}.`) : v);
const out = (data, human) => console.log(opts.json ? JSON.stringify(data, null, 2) : human);

async function api(method, route, body) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (TOKEN) headers.authorization = `Bearer ${TOKEN}`;
  let res;
  try { res = await fetch(BASE + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { fail(`cannot reach ${BASE}. Is the server running? (node server.js)`); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) fail(res.status === 401 ? `${data.error || 'not signed in'}. Pass --token or set FOREMAN_TOKEN.` : data.error || res.statusText);
  return data;
}
// Leases live on the hub: this machine's own server unless it has joined another.
function hubApi(method, route, body) {
  const c = require('../lib/fleet-link').config();
  if (!opts.url && c.hub) { BASE = c.hub; TOKEN = opts.token || c.token; }
  return api(method, route, body);
}
function leaseFor(folder) {
  const { repoKey } = require('../lib/fleet');
  const dir = path.resolve(folder || '.');
  if (!fs.existsSync(dir)) fail(`no such folder: ${dir}`);
  let root = dir;
  while (!fs.existsSync(path.join(root, '.git')) && path.dirname(root) !== root) root = path.dirname(root);
  return { repo: repoKey(fs.existsSync(path.join(root, '.git')) ? root : dir), branch: opts.branch, machine: require('../lib/fleet-link').config().machine, kind: 'manual' };
}
const q = (route, project) => `${route}${route.includes('?') ? '&' : '?'}project=${encodeURIComponent(project)}`;
const state = project => api('GET', q('/api/state', need(project, 'the project')));

async function phaseFile(project, ref) {
  need(ref, 'the phase (its number or file name)');
  const st = await state(project);
  const n = String(ref).padStart(2, '0');
  const p = st.phases.find(x => x.file === ref || x.file === `${ref}.md` || x.n === n);
  if (!p) fail(`no phase "${ref}" in ${project}`);
  return p.file;
}
const readInput = file => {
  const text = file === '-' ? fs.readFileSync(0, 'utf8') : fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : fail(`no such file: ${file}`);
  if (!text.trim()) fail('that input is empty');
  return text;
};
const table = rows => {
  if (!rows.length) return '(none)';
  const w = rows[0].map((_, i) => Math.max(...rows.map(r => String(r[i]).length)));
  return rows.map(r => r.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd()).join('\n');
};

const commands = {
  async status() {
    const { projects } = await api('GET', '/api/projects');
    out(projects, table(projects.map(p => [p.id, p.run, `${p.tasksDone}/${p.tasksTotal} tasks`, p.waiting ? `${p.waiting} waiting on you` : '', p.queued ? `${p.queued} queued` : ''])));
  },

  async project([action, target]) {
    if (action === 'add') {
      need(target, 'the folder');
      const r = await api('POST', '/api/projects/import', { path: path.resolve(target), create: !!opts.create });
      return out(r, `${r.imported === 'created' ? 'Created' : r.imported === 'bootstrap' ? 'Importing (the coordinator will build its plan)' : 'Imported'} ${r.id}  ${r.path}`);
    }
    if (action === 'list' || !action) return commands.status();
    need(target, 'the project');
    if (action === 'pause' || action === 'resume') { const r = await api('POST', `/api/projects/${encodeURIComponent(target)}/${action}`); return out(r, `${target} ${action === 'pause' ? 'paused' : 'resumed'}`); }
    if (action === 'remove') { const r = await api('DELETE', `/api/projects/${encodeURIComponent(target)}`); return out(r, `${target} removed from the list (files untouched)`); }
    if (action === 'show') {
      const s = await state(target);
      return out(s, [
        `${s.plan ? s.plan.title : target}  ${s.repo}`, '',
        'Epics', table(s.phases.map(p => [p.n, p.closed ? 'closed' : p.status, `${p.tasks.filter(t => t.done).length}/${p.tasks.length}`, p.title])), '',
        'Waiting on you', table(s.inbox.filter(i => i.needsYou).map(i => [i.qid || i.type, i.title])), '',
        'Queued', table(s.queue.items.map(e => [e.title])),
      ].join('\n'));
    }
    usage(`Unknown: project ${action}`);
  },

  async epic([action, project, ...rest]) {
    if (action === 'list') {
      const s = await state(project);
      const data = { phases: s.phases.map(p => ({ file: p.file, title: p.title, status: p.closed ? 'closed' : p.status })), requests: s.requests.filter(r => r.status !== 'planned'), queued: s.queue.items };
      return out(data, table([...data.phases.map(p => [p.status, p.title]), ...data.requests.map(r => [`requested (${r.status})`, r.title]), ...data.queued.map(e => ['queued', e.title])]));
    }
    if (action !== 'add') usage('Use: epic add | epic list');
    need(project, 'the project');
    const text = rest.join(' ').trim();
    if (opts.queue) {
      need(text || opts.title, 'a title');
      const r = await api('POST', q('/api/backlog', project), { kind: 'Epic', title: opts.title || text, text: opts.title ? text : '' });
      return out(r, `Queued: ${r.line}`);
    }
    const kind = opts.prd ? 'prd' : opts.notes ? 'notes' : 'prompt';
    const body = kind === 'prompt' ? need(text, 'a description') : readInput(opts.prd || opts.notes);
    const title = opts.title || (kind === 'prompt' ? undefined : path.basename(opts.prd || opts.notes).replace(/\.(md|markdown|txt)$/i, ''));
    const r = await api('POST', q('/api/requests', project), { kind, title, text: body });
    out(r, `Epic requested (${kind}): ${r.id}`);
  },

  async prd([action, project, file]) {
    if (action === 'get') { const s = await state(project); return out({ prd: s.prd }, s.prd || '(no PRD yet)'); }
    if (action !== 'set') usage('Use: prd get | prd set');
    need(project, 'the project');
    const text = readInput(need(file, 'a file, or - for standard input'));
    const r = await api('PUT', q('/api/prd', project), { text });
    out(r, `PRD updated (${text.length} characters)`);
  },

  async backlog([action, project, kind, ...rest]) {
    if (action === 'list') { const s = await state(project); return out(s.backlog, s.backlog.map(l => '- ' + l).join('\n') || '(empty)'); }
    if (action !== 'add') usage('Use: backlog list | backlog add');
    need(project, 'the project');
    const k = { idea: 'Idea', bug: 'Bug', check: 'Check' }[String(kind || '').toLowerCase()];
    if (!k) usage('Kind must be idea, bug or check. For epics use: epic add --queue');
    const r = await api('POST', q('/api/backlog', project), { line: `${k}: ${need(rest.join(' ').trim(), 'the text').replace(/\s+/g, ' ')}` });
    out(r, 'Added');
  },

  async inbox([project]) {
    const list = project ? [{ id: project }] : (await api('GET', '/api/projects')).projects;
    const all = [];
    for (const p of list) {
      const s = await state(p.id);
      for (const i of s.inbox.filter(x => x.needsYou)) {
        const question = i.qid ? s.questions.find(x => x.id === i.qid) : null;
        all.push({ project: p.id, id: i.qid || i.key, type: i.type, title: i.title, detail: question ? question.context : i.detail, options: question ? question.options : [] });
      }
    }
    out(all, all.length ? all.map(i => `[${i.project}] ${i.id}  ${i.title}${i.options.length ? `\n    options: ${i.options.join(' | ')}` : ''}`).join('\n') : 'Nothing is waiting on you.');
  },

  async reply([project, id, ...rest]) {
    need(project, 'the project'); need(id, 'the question id, like Q3');
    const r = await api('POST', q(`/api/questions/${encodeURIComponent(id.toUpperCase())}/answer`, project), { answer: need(rest.join(' ').trim(), 'your answer') });
    out(r, `Answered ${id.toUpperCase()}`);
  },
  async note([project, ...rest]) {
    need(project, 'the project');
    const message = need(rest.join(' ').trim(), 'the message');
    const r = await api('POST', q('/api/questions', project), { question: 'Note from the CEO', kind: 'note', from: 'you', context: message });
    out(r, 'Sent');
  },
  async approve([project, ref]) {
    const file = await phaseFile(project, ref);
    const r = await api('POST', q(`/api/phases/${encodeURIComponent(file)}/approve`, project));
    out(r, `Approved ${file}`);
  },
  async merge([project, ref]) {
    const file = await phaseFile(project, ref);
    if (!opts.yes) fail(`merging ${file} into the default branch needs --yes`);
    const r = await api('POST', q(`/api/phases/${encodeURIComponent(file)}/merge`, project), { method: opts.method });
    out(r, `Merged. ${r.pr}`);
  },

  async run([project]) { const r = await api('POST', q('/api/runner/start', need(project, 'the project'))); out(r, 'Coordinator started'); },
  async stop([project]) { const r = await api('POST', q('/api/runner/stop', need(project, 'the project'))); out(r, 'Stopping the coordinator'); },

  async fleet([action, target]) {
    const { saveConfig, CONFIG } = require('../lib/fleet-link');
    if (action === 'join') {
      const { webUrl } = require('../lib/fleet');
      const hub = webUrl(need(target, 'the hub address'));
      if (!hub) fail('the hub address must start with http:// or https://');
      const patch = { hub, token: need(opts.token || process.env.FOREMAN_HUB_TOKEN, '--token (create one on the hub)') };
      if (opts.name) patch.machine = opts.name;
      if (opts['public-url']) patch.url = opts['public-url'];
      saveConfig(patch);
      return out({ hub }, `Joined ${hub}. Saved in ${CONFIG}. Restart this machine's server.`);
    }
    if (action === 'leave') { saveConfig({ hub: '', token: '' }); return out({}, 'Left the hub. Restart the server.'); }
    if (action) usage(`Unknown: fleet ${action}`);
    const f = await api('GET', '/api/fleet');
    out(f, [
      `This server: ${f.machine} (${f.role}${f.hub ? ' of ' + f.hub : ''})${f.error ? '\nHub error: ' + f.error : ''}`, '',
      'Machines', table(f.machines.map(m => [m.name, m.online ? 'online' : 'offline', m.platform, m.projects.filter(p => p.run === 'running').map(p => p.name).join(', ')])), '',
      'Held', table(f.leases.map(l => [l.repo, l.branch, l.machine, l.kind])), '',
      'Links', table(f.links.map(l => [l.name, l.url])),
    ].join('\n'));
  },

  async claim([folder]) {
    const req = leaseFor(folder);
    const r = await hubApi('POST', '/api/fleet/lease', { ...req, hours: opts.hours, note: opts.note });
    if (!r.ok) fail(`${r.holder.machine} holds ${r.holder.branch === '*' ? 'this repository' : 'branch ' + r.holder.branch} (${r.holder.kind})`);
    out(r, `Claimed ${req.repo}${req.branch ? ' branch ' + req.branch : ''} for ${req.machine} until ${new Date(r.lease.expiresAt).toLocaleString()}`);
  },
  async unclaim([folder]) {
    const r = await hubApi('DELETE', '/api/fleet/lease', leaseFor(folder));
    out(r, r.released ? 'Released' : 'Nothing to release');
  },

  // Local only, like tokens: what the Machines page links to.
  async link([action, name, url]) {
    const links = require('../lib/links');
    try {
      if (action === 'add') { links.add(need(name, 'a name'), need(url, 'an address')); return out(links.list(), `Added ${name}`); }
      if (action === 'remove') { links.remove(need(name, 'the name')); return out(links.list(), `Removed ${name}`); }
      if (action === 'list' || !action) return out(links.list(), table(links.list().map(l => [l.name, l.url])));
      usage(`Unknown: link ${action}`);
    } catch (e) { fail(e.message); }
  },

  // Local only: tokens are made on the machine that runs the server, never over the network.
  async token([action, name]) {
    const tokens = require('../lib/tokens');
    try {
      if (action === 'create') {
        const scope = opts.scope || 'write';
        const token = tokens.create(need(name, 'a name'), scope);
        return out({ name, scope, token }, `Token "${name}" (${scope}). Copy it now, it is not shown again:\n${token}`);
      }
      if (action === 'revoke') { tokens.revoke(need(name, 'the name')); return out({ revoked: name }, `Revoked ${name}`); }
      if (action === 'list' || !action) { const l = tokens.list(); return out(l, table(l.map(t => [t.name, t.scope, t.createdAt]))); }
      usage(`Unknown: token ${action}`);
    } catch (e) { fail(e.message); }
  },
};

(async () => {
  const [command, ...rest] = args;
  if (!command || opts.help || command === 'help') { console.log(HELP); return; }
  if (!Object.hasOwn(commands, command)) usage(`Unknown command: ${command}`);
  await commands[command](rest);
})().catch(e => fail(e.message));
