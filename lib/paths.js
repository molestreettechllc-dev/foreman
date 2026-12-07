// Where Foreman UI keeps its own data. Override for a second instance, a server, or the demo.
const os = require('os');
const path = require('path');

const DATA_DIR = path.resolve(process.env.FOREMAN_UI_DATA || path.join(os.homedir(), '.foreman-ui'));
const SCAN_ROOT = path.resolve(process.env.FOREMAN_UI_SCAN_ROOT || path.join(os.homedir(), 'development'));

module.exports = { DATA_DIR, SCAN_ROOT };
