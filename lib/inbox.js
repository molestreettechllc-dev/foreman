// Derives everything the pipeline is waiting on a human for, from the plan files alone, and
// everything the human has already answered that the coordinator has not processed yet.
//
// inbox[]      things held up until you act.  needsYou:true counts toward badges.
// processing[] your replies, sent and not yet applied. No controls: there is nothing left for you to do.
//
//   type      what it is                                   how you act
//   question  coordinator asked (QUESTIONS.md)             answer / pick an option / "I did it"
//   approval  a drafted phase plan                         approve, or request changes
//   blocked   a task is blocked and no question covers it  type an instruction
//   close     every task done, phase not closed            confirm closing
//   waiting   coordinator says it's waiting, nothing else  read its note, reply or confirm
//   paused    you paused the pipeline                      resume
//   manual    manual mode, tasks are ready                 run the command, or switch to auto
//   offline   work left and no coordinator can run it      start a session with the prompt
//   runner    the automatic coordinator failed             read the log tail, run it again

const FRESH_MIN = 15;
const STALE_REPLY_DAYS = 7;

function deriveInbox({ phases, questions, settings, coordinator, runner }) {
  const items = [];
  const c = coordinator;
  const fresh = !!c && (Date.now() - Date.parse(c.updated)) / 60000 < FRESH_MIN;
  const recent = q => !q.at || Date.now() - Date.parse(q.at) < STALE_REPLY_DAYS * 864e5;

  // Replies the coordinator has not processed yet. A reply targets an item by its key (`Re:`).
  const youOpen = questions.filter(q => q.from === 'you' && q.status === 'open' && recent(q));
  const answeredPending = questions.filter(q => q.from !== 'you' && q.status === 'answered' && !q.applied && recent(q));
  const targeted = new Set(youOpen.map(q => q.re).filter(Boolean));
  const lastReplyAt = Math.max(0, ...questions.filter(q => q.from === 'you').map(q => Date.parse(q.at) || 0));

  // 1. Questions the coordinator asked and you have not answered.
  for (const q of questions.filter(x => x.status === 'open' && x.from !== 'you')) {
    items.push({ key: 'q:' + q.id, type: 'question', needsYou: true, qid: q.id, kind: q.kind, title: q.question });
  }
  const openQs = questions.filter(q => q.status === 'open' && q.from !== 'you');

  // 2. Drafted plans. When the coordinator approves its own plans there is nothing to do.
  for (const p of phases.filter(x => x.status === 'draft')) {
    if (settings.autoApprovePlans && (fresh || (runner && runner.enabled))) continue;
    items.push({ key: 'approval:' + p.file, type: 'approval', needsYou: true, phase: p.file, title: `Approve the plan for phase ${p.n}: ${p.title}` });
  }

  // 3. Blocked tasks that no open question already explains.
  const covered = new Set(openQs.map(q => { const m = (q.from || '').match(/phase\s*(\d+)\D+task\s*(\d+)/i); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; }));
  for (const p of phases) for (const t of p.tasks || []) {
    if (t.done || !t.log || !t.log.Blocked) continue;
    if (covered.has(`${p.n}:${t.n}`)) continue;
    items.push({ key: `blocked:${p.file}:${t.n}`, type: 'blocked', needsYou: true, phase: p.file, task: t.n, title: `Task ${t.n} in phase ${p.n} is blocked`, detail: t.log.Blocked });
  }

  // 4. Finished phases that still need closing. Quiet while the coordinator is doing it.
  const working = (fresh && c.state === 'running') || (runner && runner.running);
  for (const p of phases) {
    if (p.closed || p.status !== 'approved' || !p.tasks.length || !p.tasks.every(t => t.done)) continue;
    if (working) continue;
    if (settings.autoApprovePlans && runner && runner.enabled) continue; // the coordinator closes it
    items.push({ key: 'close:' + p.file, type: 'close', needsYou: true, phase: p.file, title: `Phase ${p.n} is finished and ready to close`, detail: p.milestone ? `Milestone: ${p.milestone}` : '' });
  }

  // 5. The coordinator says it's waiting but nothing above explains it, and you haven't answered
  //    since it said so.
  const explained = items.some(i => i.needsYou);
  if (c && c.state === 'waiting' && !explained && lastReplyAt <= (Date.parse(c.updated) || 0)) {
    const age = Math.round((Date.now() - Date.parse(c.updated)) / 60000);
    const when = fresh ? '' : age < 120 ? ` (said ${age} min ago)` : age < 2880 ? ` (said ${Math.round(age / 60)} h ago)` : ` (said ${Math.round(age / 1440)} d ago)`;
    items.push({ key: 'waiting', type: 'waiting', needsYou: true, title: 'The coordinator is waiting on you' + when, detail: c.note || 'It did not say what for. Reply and it will continue.' });
  }

  // Anything you already replied to moves to "processing".
  const processing = [];
  const live = items.filter(i => {
    if (i.needsYou && targeted.has(i.key)) {
      const q = youOpen.find(x => x.re === i.key);
      processing.push({ key: 'sent:' + i.key, title: i.title, reply: q ? (q.context || q.question) : '', at: q ? q.at : '' });
      return false;
    }
    return true;
  });
  for (const q of answeredPending) processing.push({ key: 'applied:' + q.id, title: q.question, reply: q.answer, at: q.answeredAt || q.at });
  for (const q of youOpen.filter(x => !x.re || !items.some(i => i.key === x.re) )) {
    if (!processing.some(p => p.key === 'sent:' + q.re)) processing.push({ key: 'note:' + q.id, title: q.question, reply: q.context, at: q.at });
  }

  // 6. Pipeline state.
  const open = phases.filter(p => !p.closed && p.status !== 'not drafted');
  const workLeft = open.some(p => p.tasks.some(t => !t.done));
  if (settings.paused && open.length) {
    live.push({ key: 'paused', type: 'paused', needsYou: false, title: 'The pipeline is paused', detail: 'The coordinator finishes the worker it is running, then stops.' });
  } else if (settings.mode === 'manual' && workLeft) {
    const next = open.flatMap(p => p.tasks.filter(t => t.state === 'ready' || t.state === 'review_failed').map(t => ({ p, t })))[0];
    live.push({ key: 'manual', type: 'manual', needsYou: false, title: 'Manual mode: nothing runs until you run it',
      detail: next ? `Next task: ${next.p.n} · ${next.t.n}. ${next.t.short || next.t.title}` : 'No task is ready.', command: next ? `/foreman:next ${next.t.n}` : '/foreman:next' });
  } else if (runner && runner.enabled && runner.authError && !runner.running) {
    live.push({ key: 'runner', type: 'runner', needsYou: true, title: 'Log in to Claude Code so coordinators can run', detail: runner.lastError, command: 'claude auth login' });
  } else if (runner && runner.enabled && runner.lastError && !runner.running) {
    live.push({ key: 'runner', type: 'runner', needsYou: false, title: 'The automatic coordinator stopped with an error', detail: runner.lastError });
  } else if (workLeft && !fresh && !(runner && runner.enabled)) {
    live.push({ key: 'offline', type: 'offline', needsYou: false, title: 'No coordinator is running for this project',
      detail: c ? `Last heartbeat ${c.updated}.` : 'It has never reported in.' });
  }
  return { inbox: live, processing };
}

// After-deploying checks only a person can run. They don't block the pipeline, so they are listed apart.
function openChecks(phases) {
  return phases.flatMap(p => (p.afterDeploy || []).map((c, i) => ({ phase: p.file, n: p.n, title: p.title, index: i, text: c.text, done: c.done })).filter(c => !c.done));
}

module.exports = { deriveInbox, openChecks };
