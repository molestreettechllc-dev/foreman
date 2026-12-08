// API tokens for scripts and agents. Only a hash of each token is stored, in the data folder (mode 600).
// Creating and revoking them needs access to this machine: there is no HTTP route for it.
//
// Scopes:
//   read   look at projects, epics, the Inbox and documents
//   write  also: join a machine and claim repositories, add or import projects, add epics and backlog items, update the PRD, pause, resume, run, stop
//   admin  also: everything that speaks for you: approve plans, answer the Inbox, merge, change settings
//          and keys. Give this one out only to something you would let make your decisions.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./paths');

const FILE = path.join(DATA_DIR, 'tokens.json');
const SCOPES = ['read', 'write', 'admin'];
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');

const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).tokens || []; } catch { return []; } };
const save = tokens => { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ tokens }, null, 2) + '\n', { mode: 0o600 }); };

function create(name, scope = 'write') {
  name = String(name || '').trim();
  if (!/^[\w.-]{1,40}$/.test(name)) throw new Error('Name the token with letters, numbers, dot, dash or underscore');
  if (!SCOPES.includes(scope)) throw new Error('Scope must be read, write or admin');
  const tokens = load();
  if (tokens.some(t => t.name === name)) throw new Error(`A token called "${name}" already exists. Revoke it first.`);
  const token = 'fm_' + crypto.randomBytes(24).toString('hex');
  save([...tokens, { name, scope, hash: hash(token), createdAt: new Date().toISOString() }]);
  return token;                       // shown once; it cannot be read back
}
const list = () => load().map(({ name, scope, createdAt }) => ({ name, scope, createdAt }));
function revoke(name) {
  const tokens = load(), next = tokens.filter(t => t.name !== name);
  if (next.length === tokens.length) throw new Error(`No token called "${name}"`);
  save(next);
}
const find = token => load().find(t => t.hash === hash(token)) || null;

// The scope a request needs. Anything not listed needs admin, so a new route is locked down by default.
const WRITE = [
  /^POST \/api\/projects$/, /^POST \/api\/projects\/(import|scan)$/, /^POST \/api\/projects\/[\w-]+\/(pause|resume)$/,
  /^POST \/api\/requests$/, /^DELETE \/api\/requests\/[\w.-]+$/, /^POST \/api\/backlog$/, /^PUT \/api\/prd$/,
  /^POST \/api\/runner\/(start|stop)$/,
  /^POST \/api\/fleet\/(heartbeat|lease)$/, /^DELETE \/api\/fleet\/lease$/,
];
function needs(method, pathname) {
  if (method === 'GET') return 'read';
  return WRITE.some(re => re.test(`${method} ${pathname}`)) ? 'write' : 'admin';
}
const allows = (have, need) => SCOPES.indexOf(have) >= SCOPES.indexOf(need);

module.exports = { create, list, revoke, find, needs, allows, SCOPES };
