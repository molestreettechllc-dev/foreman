import type { Pipeline, PipelineNode } from '@/lib/api'

export const NODE_W = 168
export const NODE_H = 56

export const DEFAULT_PIPELINE: Pipeline = {
  nodes: [
    { id: 'retriever', role: 'retriever', label: 'Retriever', optional: true, x: 24, y: 60 },
    { id: 'coder', role: 'coder', label: 'Coder', x: 264, y: 60 },
    { id: 'reviewer', role: 'reviewer', label: 'Reviewer', x: 504, y: 60 },
  ],
  edges: [['retriever', 'coder'], ['coder', 'reviewer']],
}

export type Analysis = {
  order: string[]
  waves: string[][]          // ids that may run in parallel, one list per wave
  cycleNodes: Set<string>    // nodes on or behind a cycle
  cycleEdges: Set<string>    // "a>b" keys of edges between cycle nodes
  ok: boolean
}

// Kahn's algorithm. Anything left over after the sort sits on, or behind, a cycle.
export function analyze(p: Pipeline): Analysis {
  const indeg = new Map(p.nodes.map(n => [n.id, 0]))
  const out = new Map<string, string[]>(p.nodes.map(n => [n.id, []]))
  for (const [a, b] of p.edges) { out.get(a)?.push(b); indeg.set(b, (indeg.get(b) ?? 0) + 1) }
  let layer = p.nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id)
  const waves: string[][] = [], order: string[] = []
  while (layer.length) {
    waves.push(layer); order.push(...layer)
    const next: string[] = []
    for (const id of layer) for (const nx of out.get(id) ?? []) {
      indeg.set(nx, (indeg.get(nx) ?? 1) - 1)
      if (indeg.get(nx) === 0) next.push(nx)
    }
    layer = next
  }
  const done = new Set(order)
  const cycleNodes = new Set(p.nodes.map(n => n.id).filter(id => !done.has(id)))
  const cycleEdges = new Set(p.edges.filter(([a, b]) => cycleNodes.has(a) && cycleNodes.has(b)).map(([a, b]) => `${a}>${b}`))
  return { order, waves, cycleNodes, cycleEdges, ok: cycleNodes.size === 0 }
}

// Lay nodes out in columns by wave. Nodes caught in a cycle go in a last column.
export function tidy(p: Pipeline): Pipeline {
  const a = analyze(p)
  const cols = [...a.waves, ...(a.cycleNodes.size ? [[...a.cycleNodes]] : [])]
  const pos = new Map<string, { x: number; y: number }>()
  cols.forEach((col, c) => col.forEach((id, r) => pos.set(id, { x: 24 + c * 240, y: 24 + r * 84 })))
  return { ...p, nodes: p.nodes.map(n => ({ ...n, ...pos.get(n.id) })) }
}

export function withPositions(p: Pipeline): Pipeline {
  return p.nodes.every(n => n.x != null && n.y != null) ? p : tidy(p)
}

export function uniqueId(base: string, nodes: PipelineNode[]) {
  const slug = base.toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'worker'
  let id = slug, i = 2
  while (nodes.some(n => n.id === id)) id = `${slug}-${i++}`
  return id
}

// A free spot for a new node: first grid cell no node already covers.
export function freeSpot(nodes: PipelineNode[]) {
  for (let r = 0; r < 12; r++) for (let c = 0; c < 6; c++) {
    const x = 24 + c * 240, y = 24 + r * 84
    if (!nodes.some(n => Math.abs((n.x ?? 0) - x) < NODE_W && Math.abs((n.y ?? 0) - y) < NODE_H + 8)) return { x, y }
  }
  return { x: 24, y: 24 }
}

export const sameGraph = (a: Pipeline, b: Pipeline) => JSON.stringify(a) === JSON.stringify(b)
