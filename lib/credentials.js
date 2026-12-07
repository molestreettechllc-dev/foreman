// How a coordinator signs in to a model. Login (your Claude account) is the default and comes first.
// OpenRouter, DeepSeek or a plain Anthropic API key can be the primary, or the fallback used when the login
// fails or hits a usage limit. Keys live in ~/.foreman-ui/credentials.json (mode 600) and are never sent
// back to the browser.
//
// The endpoint addresses follow each provider's published Claude Code setup. They are not tested here:
// try a key before relying on it, and expect tool use to vary on models that are not Claude.
const fs = require('fs');
const path = require('path');

const DIR = require('./paths').DATA_DIR;
const FILE = path.join(DIR, 'credentials.json');

const PROVIDERS = {
  login: { label: 'Claude login' },
  openrouter: { label: 'OpenRouter', base: 'https://openrouter.ai/api' },
  deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com/anthropic', defaultModel: 'deepseek-chat' },
  anthropic: { label: 'Anthropic API key' },
};

const DEFAULT = { provider: 'login', fallback: 'none', keys: {}, models: {} };

function read() {
  try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return { ...DEFAULT, ...j, keys: { ...j.keys }, models: { ...j.models } }; }
  catch { return { ...DEFAULT, keys: {}, models: {} }; }
}
function write(c) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 }); }

// What the UI may see: which keys exist, never their values.
function publicView() {
  const c = read();
  return {
    provider: c.provider, fallback: c.fallback, models: c.models,
    configured: Object.fromEntries(Object.keys(PROVIDERS).filter(k => k !== 'login').map(k => [k, !!c.keys[k]])),
    providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, v.label])),
  };
}

function save(patch) {
  const c = read();
  const valid = k => k === 'login' || k === 'none' || PROVIDERS[k];
  if (patch.provider !== undefined) { if (!valid(patch.provider) || patch.provider === 'none') throw new Error('Unknown provider'); c.provider = patch.provider; }
  if (patch.fallback !== undefined) { if (!valid(patch.fallback)) throw new Error('Unknown provider'); c.fallback = patch.fallback; }
  if (patch.models) for (const [p, m] of Object.entries(patch.models)) if (PROVIDERS[p]) c.models[p] = Object.fromEntries(Object.entries(m || {}).filter(([k, v]) => ['opus', 'sonnet', 'haiku'].includes(k) && typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.trim()]));
  if (patch.key) {
    const { name, value } = patch.key;
    if (!PROVIDERS[name] || name === 'login') throw new Error('Unknown provider');
    if (typeof value !== 'string' || value.trim().length < 8) throw new Error('That does not look like an API key');
    c.keys[name] = value.trim();
  }
  if (patch.removeKey) { delete c.keys[patch.removeKey]; if (c.provider === patch.removeKey) c.provider = 'login'; if (c.fallback === patch.removeKey) c.fallback = 'none'; }
  if (c.provider !== 'login' && !c.keys[c.provider]) throw new Error(`Add the ${PROVIDERS[c.provider].label} key first`);
  if (c.fallback !== 'none' && c.fallback !== 'login' && !c.keys[c.fallback]) throw new Error(`Add the ${PROVIDERS[c.fallback].label} key first`);
  write(c);
}

// Environment for one run. Login adds nothing.
function envFor(name) {
  const c = read();
  if (!name || name === 'login' || !c.keys[name]) return {};
  const key = c.keys[name], p = PROVIDERS[name], m = c.models[name] || {};
  if (name === 'anthropic') return { ANTHROPIC_API_KEY: key };
  const env = { ANTHROPIC_BASE_URL: p.base, ANTHROPIC_AUTH_TOKEN: key, ANTHROPIC_API_KEY: '' };
  const dm = p.defaultModel;
  const pick = k => m[k] || dm;
  if (pick('opus')) env.ANTHROPIC_DEFAULT_OPUS_MODEL = pick('opus');
  if (pick('sonnet')) env.ANTHROPIC_DEFAULT_SONNET_MODEL = pick('sonnet');
  if (pick('haiku')) env.ANTHROPIC_DEFAULT_HAIKU_MODEL = pick('haiku');
  if (dm) env.ANTHROPIC_MODEL = dm;
  return env;
}

const settings = () => { const c = read(); return { provider: c.provider, fallback: c.fallback, hasFallback: c.fallback !== 'none' && c.fallback !== 'login' && !!c.keys[c.fallback] }; };

module.exports = { publicView, save, envFor, settings, PROVIDERS };
