// Parsers for foreman's docs/plan/ markdown files, plus the UI's extensions
// (PRD.md, QUESTIONS.md, task "Needs:" / "Workers:" suffixes).
const { inferDeps } = require('./deps');

function sections(md) {
  // Split on "## " headings -> { heading: body }
  const out = {};
  let cur = '_head';
  out[cur] = [];
  for (const line of md.split('\n')) {
    const m = line.match(/^## (.+?)\s*$/);
    if (m) { cur = m[1].trim(); out[cur] = []; continue; }
    out[cur].push(line);
  }
  for (const k of Object.keys(out)) out[k] = out[k].join('\n').trim();
  return out;
}

function parsePlan(md) {
  const lines = md.split('\n');
  const title = (lines.find(l => l.startsWith('# ')) || '# Plan').slice(2).trim();
  const commitsM = md.match(/^Commits:\s*(me|foreman)/m);
  const phases = [];
  const goalLines = [];
  for (const l of lines) {
    const m = l.match(/^- \[( |x|X)\] \[(\d+)\s+([^\]]+)\]\(([^)]+)\):?\s*(.*)$/);
    if (m) {
      phases.push({ n: m[2], title: m[3].trim(), file: m[4].split('/').pop(), goal: m[5].trim(), closed: m[1] !== ' ' });
    } else if (!l.startsWith('#') && !/^Commits:/.test(l) && !l.startsWith('- ') && l.trim()) {
      goalLines.push(l.trim());
    }
  }
  return { title, goal: goalLines.join(' '), commits: commitsM ? commitsM[1] : 'me', phases };
}

const LOG_KEYS = ['Done', 'Next needs', 'Assumed', 'Unverified', 'Failed', 'Review failed', 'Amended', 'User did', 'Blocked'];

function parseLog(body) {
  const logs = {};
  const parts = body.split(/^### Task (\d+)\s*$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const entry = {};
    for (const line of parts[i + 1].split('\n')) {
      const m = line.match(/^([A-Z][a-z ]+?)(?: \([^)]*\))?:\s*(.+)$/);
      if (m && LOG_KEYS.includes(m[1])) entry[m[1]] = m[2].trim();
    }
    logs[parts[i]] = entry;
  }
  return logs;
}

function parseTasks(body) {
  const tasks = [];
  for (const line of body.split('\n')) {
    const m = line.match(/^- \[( |x|X)\] (\d+)\.\s+(.*)$/);
    if (!m) continue;
    let text = m[3];
    const grab = (re) => { const g = text.match(re); if (g) text = text.replace(g[0], '').trim(); return g; };
    const needs = grab(/\s*Needs:\s*([\d,\s]+|none)\.?/i);
    const workers = grab(/\s*Workers:\s*([\w,\s-]+)\.?/i);
    const files = grab(/\s*Files:\s*([^]*?)\.?$/);
    const doneWhen = text.match(/Done when (.+?)\.?$/);
    tasks.push({
      n: Number(m[2]),
      done: m[1] !== ' ',
      title: text.replace(/\s*Done when .+$/, '').replace(/\.$/, ''),
      short: (text.split(/\.\s/)[0] || text).replace(/\.$/, '').slice(0, 90),
      doneWhen: doneWhen ? doneWhen[1] : '',
      files: files ? files[1].split(',').map(s => s.trim().replace(/`/g, '')).filter(Boolean) : [],
      needs: needs ? (needs[1].trim().toLowerCase() === 'none' ? [] : needs[1].split(',').map(s => Number(s.trim())).filter(Boolean)) : null,
      workers: workers ? workers[1].split(',').map(s => s.trim().toLowerCase()).filter(Boolean) : ['coder', 'reviewer'],
    });
  }
  return tasks;
}

function taskState(t, log, byN) {
  if (t.done) return 'done';
  if (log.Blocked) return 'blocked';
  if (log['Review failed']) return 'review_failed';
  if (log.Done) return 'in_review';
  const ready = t.deps.every(d => byN[d] && byN[d].done);
  return ready ? 'ready' : 'waiting';
}

function workerStates(t, log) {
  // One node per worker in the task's own mini-DAG.
  const s = t.state;
  return t.workers.map(w => {
    let state = 'pending';
    if (w === 'retriever') state = (log.Done || t.done) ? 'done' : (s === 'ready' ? 'ready' : 'pending');
    else if (w === 'coder') state = t.done || log.Done ? 'done' : s === 'blocked' ? 'blocked' : s === 'ready' ? 'ready' : 'pending';
    else if (w === 'reviewer') state = t.done ? 'done' : s === 'review_failed' ? 'failed' : s === 'in_review' ? 'active' : 'pending';
    else state = t.done ? 'done' : 'pending';
    return { role: w, state };
  });
}

function parsePhase(md, file) {
  const sec = sections(md);
  const head = sec._head;
  const tm = head.match(/^# Phase (\d+):\s*(.+)$/m);
  const status = (md.match(/^Status:\s*(\w+)/m) || [, 'draft'])[1];
  const milestone = sec.Milestone || '';
  const cmd = (milestone.match(/`([^`]+)`/) || [, ''])[1];
  const afterDeploy = [...milestone.matchAll(/^- \[( |x|X)\] (.+)$/gm)].map(m => ({ done: m[1] !== ' ', text: m[2] }));
  const logs = parseLog(sec.Log || '');
  const tasks = parseTasks(sec.Tasks || '');
  const deps = inferDeps(tasks);
  const byN = Object.fromEntries(tasks.map(t => [t.n, t]));
  for (const t of tasks) {
    t.deps = deps[t.n] || [];
    t.explicitDeps = t.needs !== null;
    t.log = logs[t.n] || {};
    t.state = taskState(t, t.log, byN);
    t.workerNodes = workerStates(t, t.log);
  }
  const decisions = (sec.Decisions || '').split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2));
  return {
    file,
    n: tm ? tm[1] : file.slice(0, 2),
    title: tm ? tm[2].trim() : file,
    status,
    goal: sec.Goal || '',
    milestone: cmd,
    afterDeploy,
    tasks,
    decisions,
    recap: sec.Recap || '',
    raw: md,
  };
}

// QUESTIONS.md: "## Q<n>: <question>" blocks with Status/From/Asked lines,
// free-text context, and an optional "### Answer" sub-block.
function parseQuestions(md) {
  const qs = [];
  const parts = md.split(/^## (Q\d+):\s*(.+)$/m);
  for (let i = 1; i < parts.length; i += 3) {
    const body = parts[i + 2] || '';
    const [pre, answer] = body.split(/^### Answer\s*$/m);
    const meta = k => (pre.match(new RegExp('^' + k + ':\\s*(.+)$', 'm')) || [, ''])[1].trim();
    const context = pre.split('\n').filter(l => !/^(Status|From|Asked|Kind|Options|At|Re|Applied|Answered):/.test(l)).join('\n').trim();
    qs.push({
      id: parts[i],
      question: parts[i + 1].trim(),
      status: meta('Status') || 'open',
      kind: meta('Kind') || 'question',
      from: meta('From'),
      asked: meta('Asked'),
      at: meta('At'),
      re: meta('Re'),
      applied: /^yes/i.test(meta('Applied')),
      answeredAt: meta('Answered'),
      options: meta('Options') ? meta('Options').split('|').map(s => s.trim()).filter(Boolean) : [],
      context,
      answer: answer ? answer.trim() : '',
    });
  }
  return qs;
}

function parseBacklog(md) {
  return md.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2));
}

// docs/plan/requests/*.md: a new epic asked for in the UI, as a prompt or a PRD.
// "# Title", then Status / Kind / At (and Phase / Reason once the coordinator has handled it), then the body.
function parseRequest(md, file) {
  const lines = md.split('\n');
  const title = (lines.find(l => l.startsWith('# ')) || '# Untitled').slice(2).trim();
  const meta = k => (md.match(new RegExp('^' + k + ':\\s*(.+)$', 'm')) || [, ''])[1].trim();
  const bodyStart = lines.findIndex((l, i) => i > 0 && l.trim() === '' && lines.slice(1, i).some(x => /^Status:/.test(x)));
  const body = lines.slice(bodyStart < 0 ? 1 : bodyStart + 1).filter(l => !/^(Status|Kind|At|Phase|Reason):/.test(l)).join('\n').trim();
  return { id: file.replace(/\.md$/, ''), file, title, status: meta('Status') || 'new', kind: meta('Kind') || 'prompt', at: meta('At'), phase: meta('Phase'), reason: meta('Reason'), body };
}

module.exports = { parsePlan, parsePhase, parseQuestions, parseBacklog, parseRequest };
