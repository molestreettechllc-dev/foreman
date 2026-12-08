// Shortcuts to other tools on your private network, such as an image generation server, shown on the Machines page.
// Added from this machine's command line only, like tokens.
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./paths');
const { webUrl } = require('./fleet');

const FILE = path.join(DATA_DIR, 'links.json');
const list = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).links || []; } catch { return []; } };
const save = links => { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ links }, null, 2) + '\n'); };

function add(name, url) {
  name = String(name || '').trim().slice(0, 40);
  const href = webUrl(url);
  if (!name) throw new Error('Name the link');
  if (!href) throw new Error('Use an http or https address without a password in it');
  if (new URL(href).hostname.endsWith('.proxy.runpod.net')) throw new Error('RunPod proxy addresses are public to anyone who has them. Put the pod on your private network and link that address.');
  save([...list().filter(l => l.name !== name), { name, url: href }]);
}
function remove(name) {
  const next = list().filter(l => l.name !== name);
  if (next.length === list().length) throw new Error(`No link called "${name}"`);
  save(next);
}

module.exports = { list, add, remove };
