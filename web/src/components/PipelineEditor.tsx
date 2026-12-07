import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { AlertTriangle, ArrowRight, Check, Plus, RotateCcw, Trash2, Wand2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { Pipeline, PipelineNode } from '@/lib/api'
import { DEFAULT_PIPELINE, NODE_H, NODE_W, analyze, freeSpot, sameGraph, tidy, uniqueId, withPositions } from '@/lib/pipeline'

const PRESETS = ['retriever', 'coder', 'reviewer']
type Sel = { kind: 'node'; id: string } | { kind: 'edge'; a: string; b: string } | null

const nm = (n: PipelineNode) => n.label || n.id
const edgePath = (a: PipelineNode, b: PipelineNode) => {
  const x1 = (a.x ?? 0) + NODE_W, y1 = (a.y ?? 0) + NODE_H / 2, x2 = b.x ?? 0, y2 = (b.y ?? 0) + NODE_H / 2
  const dx = Math.max(40, Math.abs(x2 - x1) / 2)
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2 - 6},${y2}`
}

export function PipelineEditor({ saved, onSave }: { saved: Pipeline; onSave: (p: Pipeline) => void }) {
  const base = useMemo(() => withPositions(saved), [saved])
  const [draft, setDraft] = useState<Pipeline>(base)
  const [sel, setSel] = useState<Sel>(null)
  const [link, setLink] = useState<{ from: string; x: number; y: number } | null>(null)
  const [custom, setCustom] = useState('')
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null)

  const a = useMemo(() => analyze(draft), [draft])
  const dirty = !sameGraph(draft, base)
  const byId = useMemo(() => Object.fromEntries(draft.nodes.map(n => [n.id, n])) as Record<string, PipelineNode>, [draft.nodes])
  const W = Math.max(760, ...draft.nodes.map(n => (n.x ?? 0) + NODE_W + 32))
  const H = Math.max(260, ...draft.nodes.map(n => (n.y ?? 0) + NODE_H + 32))

  const point = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const patchNode = (id: string, patch: Partial<PipelineNode>) => setDraft(d => ({ ...d, nodes: d.nodes.map(n => (n.id === id ? { ...n, ...patch } : n)) }))
  const hasEdge = (x: string, y: string) => draft.edges.some(([p, q]) => p === x && q === y)
  const addEdge = (x: string, y: string) => {
    if (x === y || hasEdge(x, y)) return
    setDraft(d => ({ ...d, edges: [...d.edges, [x, y]] }))
    setSel({ kind: 'edge', a: x, b: y })
  }
  const removeEdge = (x: string, y: string) => { setDraft(d => ({ ...d, edges: d.edges.filter(([p, q]) => !(p === x && q === y)) })); setSel(null) }
  const removeNode = (id: string) => {
    setDraft(d => ({ nodes: d.nodes.filter(n => n.id !== id), edges: d.edges.filter(([p, q]) => p !== id && q !== id) }))
    setSel(null)
  }
  const addNode = (role: string) => {
    const r = role.trim()
    if (!r) return
    setDraft(d => {
      const id = uniqueId(r, d.nodes)
      const label = r.charAt(0).toUpperCase() + r.slice(1)
      return { ...d, nodes: [...d.nodes, { id, role: r, label, ...freeSpot(d.nodes) }] }
    })
  }

  // Node drag
  const nodeDown = (e: PointerEvent<SVGGElement>, n: PipelineNode) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = point(e)
    drag.current = { id: n.id, dx: p.x - (n.x ?? 0), dy: p.y - (n.y ?? 0) }
    setSel({ kind: 'node', id: n.id })
  }
  const nodeMove = (e: PointerEvent<SVGGElement>) => {
    const d = drag.current
    if (!d) return
    const p = point(e)
    patchNode(d.id, { x: Math.max(0, Math.round(p.x - d.dx)), y: Math.max(0, Math.round(p.y - d.dy)) })
  }
  const nodeUp = (e: PointerEvent<SVGGElement>) => { drag.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) }

  // Drag a link from a node's right handle onto another node
  const linkDown = (e: PointerEvent<SVGCircleElement>, n: PipelineNode) => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    setLink({ from: n.id, ...point(e) })
  }
  const linkMove = (e: PointerEvent<SVGCircleElement>) => { if (link) setLink({ ...link, ...point(e) }) }
  const linkUp = (e: PointerEvent<SVGCircleElement>) => {
    if (!link) return
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node]')?.getAttribute('data-node')
    if (hit) addEdge(link.from, hit)
    setLink(null)
  }

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea,button')) return
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (sel?.kind === 'node') { e.preventDefault(); removeNode(sel.id) }
      if (sel?.kind === 'edge') { e.preventDefault(); removeEdge(sel.a, sel.b) }
    }
    if (e.key === 'Escape') setSel(null)
  }

  const selNode = sel?.kind === 'node' ? byId[sel.id] : null
  const selEdge = sel?.kind === 'edge' ? sel : null
  const summary = a.waves.map(w => w.map(id => nm(byId[id])).join(' + ')).join('  →  ')
  const sel2 = 'h-8 rounded-lg border bg-background px-2 text-sm'

  return (
    <div className="space-y-3" onKeyDown={onKey}>
      <p className="text-sm text-muted-foreground">
        What the coordinator runs for each task, in order. Drag a worker to move it. Drag from its right dot onto another worker to make that one wait for it. Click a worker or an arrow and press Delete to remove it. A task's own <code>Workers:</code> line still overrides this.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map(r => <Button key={r} size="sm" variant="outline" onClick={() => addNode(r)}><Plus />{r}</Button>)}
        <form className="flex items-center gap-1" onSubmit={e => { e.preventDefault(); addNode(custom); setCustom('') }}>
          <Input className="h-7 w-40" placeholder="other agent type" aria-label="Custom agent type" value={custom} onChange={e => setCustom(e.target.value)} />
          <Button size="sm" variant="outline" type="submit" disabled={!custom.trim()}><Plus />Add</Button>
        </form>
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setDraft(d => tidy(d))}><Wand2 />Tidy</Button>
          <Button size="sm" variant="ghost" onClick={() => { setDraft(DEFAULT_PIPELINE); setSel(null) }}><RotateCcw />Default</Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border bg-muted/20">
        <svg ref={svgRef} width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Worker pipeline editor" className="block touch-none select-none"
          onPointerDown={e => { if (e.target === e.currentTarget) setSel(null) }}>
          <defs>
            <pattern id="pl-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" className="fill-border" /></pattern>
            <marker id="pl-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" className="fill-muted-foreground/70" /></marker>
            <marker id="pl-arrow-bad" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" className="fill-bad" /></marker>
          </defs>
          <rect width={W} height={H} fill="url(#pl-grid)" pointerEvents="none" />
          {draft.edges.map(([x, y]) => {
            const s = byId[x], t = byId[y]
            if (!s || !t) return null
            const bad = a.cycleEdges.has(`${x}>${y}`), on = selEdge?.a === x && selEdge.b === y
            const d = edgePath(s, t)
            return (
              <g key={`${x}>${y}`} role="button" tabIndex={0} aria-label={`Dependency: ${nm(t)} waits for ${nm(s)}${bad ? ', part of a cycle' : ''}`}
                className="cursor-pointer outline-none [&:focus-visible>path:nth-child(2)]:stroke-ring" onClick={() => setSel({ kind: 'edge', a: x, b: y })}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel({ kind: 'edge', a: x, b: y }) } }}>
                <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                <path d={d} fill="none" strokeWidth={on ? 2.5 : 1.75} markerEnd={bad ? 'url(#pl-arrow-bad)' : 'url(#pl-arrow)'}
                  className={bad ? 'stroke-bad' : on ? 'stroke-foreground' : 'stroke-muted-foreground/60'} />
              </g>
            )
          })}
          {link && byId[link.from] && (
            <path d={`M${(byId[link.from].x ?? 0) + NODE_W},${(byId[link.from].y ?? 0) + NODE_H / 2} L${link.x},${link.y}`} fill="none" strokeWidth={1.75} strokeDasharray="5 4" className="stroke-foreground/60" pointerEvents="none" />
          )}
          {draft.nodes.map(n => {
            const bad = a.cycleNodes.has(n.id), on = selNode?.id === n.id
            return (
              <g key={n.id} data-node={n.id} transform={`translate(${n.x ?? 0},${n.y ?? 0})`} tabIndex={0} role="button"
                aria-label={`Worker ${nm(n)}, role ${n.role}${n.optional ? ', optional' : ''}${bad ? ', part of a cycle' : ''}`}
                className="cursor-grab outline-none active:cursor-grabbing [&:focus-visible>rect]:stroke-ring"
                onPointerDown={e => nodeDown(e, n)} onPointerMove={nodeMove} onPointerUp={nodeUp} onPointerCancel={nodeUp}
                onFocus={() => setSel({ kind: 'node', id: n.id })}>
                <rect width={NODE_W} height={NODE_H} rx={10} strokeWidth={on ? 2 : 1.25} strokeDasharray={n.optional ? '5 3' : undefined}
                  className={bad ? 'fill-bad/10 stroke-bad' : on ? 'fill-card stroke-foreground' : 'fill-card stroke-border'} />
                <text x={14} y={24} className="fill-foreground text-[13px] font-medium" pointerEvents="none">{nm(n).length > 18 ? nm(n).slice(0, 17) + '…' : nm(n)}</text>
                <text x={14} y={42} className="fill-muted-foreground text-[11px]" pointerEvents="none">{n.role}{n.optional ? ' · optional' : ''}</text>
                <circle cx={0} cy={NODE_H / 2} r={5} className="fill-card stroke-muted-foreground" strokeWidth={1.25} pointerEvents="none" />
                <circle cx={NODE_W} cy={NODE_H / 2} r={11} fill="transparent" className="cursor-crosshair" data-handle="out"
                  onPointerDown={e => linkDown(e, n)} onPointerMove={linkMove} onPointerUp={linkUp} onPointerCancel={() => setLink(null)}><title>Drag onto another worker to make it wait for this one</title></circle>
                <circle cx={NODE_W} cy={NODE_H / 2} r={5} className="fill-foreground" pointerEvents="none" />
              </g>
            )
          })}
        </svg>
      </div>

      {a.ok ? (
        <div className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm">
          <Check className="mt-0.5 size-4 shrink-0 text-ok" />
          <span><b>No cycles.</b> <span className="text-muted-foreground">Each task runs: {summary || 'nothing'}{a.waves.some(w => w.length > 1) ? ' (workers joined by + can run in parallel)' : ''}.</span></span>
        </div>
      ) : (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-bad/40 bg-bad/5 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" />
          <span><b>Cycle found.</b> <span className="text-muted-foreground">{[...a.cycleNodes].map(id => nm(byId[id])).join(', ')} wait on each other, so none can start. Delete a red arrow to fix it.</span></span>
        </div>
      )}

      {(selNode || selEdge) && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm">
          {selNode && <>
            <label className="flex items-center gap-2">Name<Input className="h-7 w-36" value={selNode.label ?? ''} onChange={e => patchNode(selNode.id, { label: e.target.value })} /></label>
            <label className="flex items-center gap-2">Agent type<Input className="h-7 w-32" list="pl-roles" value={selNode.role} onChange={e => patchNode(selNode.id, { role: e.target.value.replace(/[^\w:.-]/g, '') })} /></label>
            <datalist id="pl-roles">{PRESETS.map(r => <option key={r} value={r} />)}</datalist>
            <label className="flex items-center gap-2"><Switch checked={!!selNode.optional} onCheckedChange={v => patchNode(selNode.id, { optional: v })} />Only when a task's Workers line lists it</label>
            <Button size="sm" variant="destructive" className="ml-auto" onClick={() => removeNode(selNode.id)}><Trash2 />Delete worker</Button>
          </>}
          {selEdge && <>
            <span>{nm(byId[selEdge.b])} waits for {nm(byId[selEdge.a])}</span>
            <Button size="sm" variant="destructive" className="ml-auto" onClick={() => removeEdge(selEdge.a, selEdge.b)}><Trash2 />Delete arrow</Button>
          </>}
        </div>
      )}

      <details className="rounded-lg border px-3 py-2 text-sm">
        <summary className="cursor-pointer select-none">Dependencies as a list</summary>
        <ul className="mt-2 space-y-1">
          {draft.edges.map(([x, y]) => byId[x] && byId[y] && (
            <li key={`${x}>${y}`} className="flex items-center gap-2">
              <span className={a.cycleEdges.has(`${x}>${y}`) ? 'text-bad' : ''}>{nm(byId[x])}</span><ArrowRight className="size-3.5 text-muted-foreground" /><span className={a.cycleEdges.has(`${x}>${y}`) ? 'text-bad' : ''}>{nm(byId[y])}</span>
              <Button size="icon-xs" variant="ghost" aria-label={`Remove ${nm(byId[x])} to ${nm(byId[y])}`} onClick={() => removeEdge(x, y)}><X /></Button>
            </li>
          ))}
          {!draft.edges.length && <li className="text-muted-foreground">No dependencies: every worker starts at once.</li>}
        </ul>
        <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); if (from && to) addEdge(from, to) }}>
          <select aria-label="Waits for" className={sel2} value={from} onChange={e => setFrom(e.target.value)}><option value="">first…</option>{draft.nodes.map(n => <option key={n.id} value={n.id}>{nm(n)}</option>)}</select>
          <ArrowRight className="size-3.5 text-muted-foreground" />
          <select aria-label="Then" className={sel2} value={to} onChange={e => setTo(e.target.value)}><option value="">then…</option>{draft.nodes.map(n => <option key={n.id} value={n.id}>{nm(n)}</option>)}</select>
          <Button size="sm" variant="outline" type="submit" disabled={!from || !to || from === to || hasEdge(from, to)}><Plus />Add</Button>
        </form>
      </details>

      <div className="flex items-center justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => { setDraft(base); setSel(null) }}>Discard changes</Button>
        <Button size="sm" disabled={!dirty || !a.ok || !draft.nodes.length} onClick={() => onSave(draft)}>Save pipeline</Button>
      </div>
    </div>
  )
}
