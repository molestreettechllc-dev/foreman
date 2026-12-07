// Epics waiting in BACKLOG.md, and whether one may be planned now.
//
// An epic in the backlog is a line such as
//   - Idea (epic, plan as its own phase): UX pass on the writing form ...
//   - Epic: Add CSV export
// Epics are planned one slot at a time: a new one is taken up only when fewer than `maxParallelEpics`
// epics are still open (drafted or approved, not closed). Epics the user typed into the New epic dialog
// are requests, not backlog lines, and are planned right away.

const EPIC_LINE = /^(?:epic\b|[A-Za-z]+\s*\([^)]*\bepic\b[^)]*\))/i;

function parseBacklogEpics(lines) {
  return lines.filter(l => EPIC_LINE.test(l)).map(line => {
    const after = line.replace(/^[^:]*:\s*/, '');
    const title = (after.split(/\.\s/)[0] || after).replace(/\.$/, '').slice(0, 100);
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    return { id: slug || 'epic', title, text: after, line };
  });
}

const tokens = s => new Set(String(s).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3));

// A phase already exists for this epic when most of its title's words appear in a phase's title and goal.
// Guards against planning an epic twice if its backlog line was left in place.
function alreadyPlanned(epic, phases) {
  const t = tokens(epic.title);
  if (t.size < 3) return false;
  return phases.some(p => {
    const hay = tokens(`${p.title} ${p.goal || ''}`);
    let hit = 0;
    for (const w of t) if (hay.has(w)) hit++;
    return hit / t.size >= 0.6;
  });
}

function epicQueue({ phases, backlogEpics, settings }) {
  const max = Math.max(1, Number(settings.maxParallelEpics) || 1);
  const open = phases.filter(p => !p.closed && p.status !== 'not drafted').length;
  const items = backlogEpics.filter(e => !alreadyPlanned(e, phases));
  const slotFree = open < max;
  return { max, open, slotFree, items, next: slotFree && items.length ? items[0] : null };
}

// The standard way to put an epic in a backlog: one line, `Epic: <title>. <details>`.
function formatEpicLine(title, details = '') {
  const clean = s => String(s).replace(/\s+/g, ' ').trim();
  const t = clean(title).replace(/\.+$/, '');
  const d = clean(details);
  if (!t) throw new Error('An epic needs a title');
  return d ? `Epic: ${t}. ${d}` : `Epic: ${t}.`;
}

module.exports = { parseBacklogEpics, epicQueue, alreadyPlanned, formatEpicLine, EPIC_LINE };
