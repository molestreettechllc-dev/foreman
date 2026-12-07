// The default worker pipeline: the DAG of subagent steps the coordinator runs for each task.
//
// { nodes: [{ id, role, label?, optional?, x?, y? }], edges: [[fromId, toId], ...] }
//
// An edge A -> B means B starts after A has reported. Nodes with no path between them may
// run in parallel. A task's own "Workers:" line still overrides the default.

const DEFAULT_PIPELINE = {
  nodes: [
    { id: 'retriever', role: 'retriever', label: 'Retriever', optional: true, x: 24, y: 60 },
    { id: 'coder', role: 'coder', label: 'Coder', x: 264, y: 60 },
    { id: 'reviewer', role: 'reviewer', label: 'Reviewer', x: 504, y: 60 },
  ],
  edges: [['retriever', 'coder'], ['coder', 'reviewer']],
};

// Kahn's algorithm. Returns { order, cycle } where `cycle` lists the node ids that sit on or
// behind a cycle (those never reach zero in-degree); empty when the graph is a DAG.
function analyze(nodes, edges) {
  const indeg = new Map(nodes.map(n => [n.id, 0]));
  const out = new Map(nodes.map(n => [n.id, []]));
  for (const [a, b] of edges) { out.get(a).push(b); indeg.set(b, indeg.get(b) + 1); }
  const queue = nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const nx of out.get(id)) { indeg.set(nx, indeg.get(nx) - 1); if (indeg.get(nx) === 0) queue.push(nx); }
  }
  const done = new Set(order);
  return { order, cycle: nodes.map(n => n.id).filter(id => !done.has(id)) };
}

// Throws an Error with a plain message when the pipeline is not a valid DAG.
function validatePipeline(p) {
  if (!p || !Array.isArray(p.nodes) || !Array.isArray(p.edges)) throw new Error('pipeline needs nodes and edges');
  if (p.nodes.length === 0) throw new Error('The pipeline needs at least one worker');
  if (p.nodes.length > 24) throw new Error('At most 24 workers');
  const ids = new Set();
  for (const n of p.nodes) {
    if (!n || typeof n.id !== 'string' || !/^[\w-]{1,40}$/.test(n.id)) throw new Error('Each worker needs an id of letters, digits, - or _');
    if (ids.has(n.id)) throw new Error(`Duplicate worker id "${n.id}"`);
    if (typeof n.role !== 'string' || !/^[\w:.-]{1,60}$/.test(n.role)) throw new Error(`Worker "${n.id}" needs a role (an agent type such as coder)`);
    ids.add(n.id);
  }
  const seen = new Set();
  for (const e of p.edges) {
    if (!Array.isArray(e) || e.length !== 2 || !ids.has(e[0]) || !ids.has(e[1])) throw new Error('An edge points at a worker that does not exist');
    if (e[0] === e[1]) throw new Error(`"${e[0]}" cannot wait on itself`);
    const k = e.join('>');
    if (seen.has(k)) throw new Error(`Duplicate edge ${e[0]} → ${e[1]}`);
    seen.add(k);
  }
  const { cycle } = analyze(p.nodes, p.edges);
  if (cycle.length) throw new Error(`The pipeline has a cycle through: ${cycle.join(', ')}`);
  return true;
}

module.exports = { DEFAULT_PIPELINE, analyze, validatePipeline };
