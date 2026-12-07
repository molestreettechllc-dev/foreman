// Builds the blocking-vs-parallel structure of a phase's task DAG.
//
// Each task may carry explicit deps from its "Needs: 1, 3." suffix
// (task.needs is an array, or [] for "Needs: none"). When the coordinator
// left them out (task.needs === null), we have to infer them.
//
// Returns { [taskNumber]: number[] }  -- the task numbers each task waits on.

function inferDeps(tasks) {
  const deps = {};
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    if (t.needs !== null) {
      // Explicit wins. Drop references to tasks that don't exist or point forward
      // to themselves, so a typo can't create a cycle.
      deps[t.n] = t.needs.filter(n => n !== t.n && tasks.some(o => o.n === n));
      continue;
    }

    // TODO(you): infer deps for tasks with no "Needs:" line.
    //
    // Available on each task: t.n, t.files (paths from "Files:"), t.title, t.doneWhen.
    // `tasks.slice(0, i)` are the earlier tasks.
    //
    // Fallback below = foreman's native behaviour: strictly sequential.
    deps[t.n] = i > 0 ? [tasks[i - 1].n] : [];
  }
  return deps;
}

module.exports = { inferDeps };
