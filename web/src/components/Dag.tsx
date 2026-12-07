import { ArrowRight, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Task, TaskState } from '@/lib/api'
import { Badge } from '@/components/ui/badge'

export const TASK_LABEL: Record<TaskState, string> = { done: 'Done', ready: 'Ready', in_review: 'In review', review_failed: 'Review failed', blocked: 'Blocked', waiting: 'Waiting' }

// Five looks, not seven: finished, ready, in progress, needs attention, waiting.
const LOOK: Record<TaskState, string> = {
  done: 'stroke-ok/60 fill-ok/5',
  ready: 'stroke-foreground fill-card',
  in_review: 'stroke-attn fill-attn/5',
  review_failed: 'stroke-bad fill-bad/5',
  blocked: 'stroke-bad fill-bad/5',
  waiting: 'stroke-border fill-card [stroke-dasharray:4_3]',
}
const DOT: Record<TaskState, string> = { done: 'fill-ok', ready: 'fill-foreground', in_review: 'fill-attn', review_failed: 'fill-bad', blocked: 'fill-bad', waiting: 'fill-muted-foreground/40' }

function depths(tasks: Task[]) {
  const by = Object.fromEntries(tasks.map(t => [t.n, t])) as Record<number, Task>, d: Record<number, number> = {}
  const f = (n: number, seen = new Set<number>()): number => {
    if (d[n] != null) return d[n]
    if (seen.has(n)) return 0
    seen.add(n)
    const t = by[n]
    return (d[n] = t && t.deps.length ? 1 + Math.max(...t.deps.map(x => f(x, seen))) : 0)
  }
  tasks.forEach(t => f(t.n))
  return d
}

export function TaskDag({ tasks, selected, onSelect }: { tasks: Task[]; selected?: number | null; onSelect: (n: number) => void }) {
  if (!tasks.length) return null
  const depth = depths(tasks)
  const cols: Task[][] = []
  tasks.forEach(t => (cols[depth[t.n]] = cols[depth[t.n]] || []).push(t))
  const W = 216, H = 52, CW = 264, RH = 68, PAD = 8, TOP = 28
  const pos: Record<number, { x: number; y: number }> = {}
  cols.forEach((col, c) => col.forEach((t, r) => (pos[t.n] = { x: PAD + c * CW, y: TOP + r * RH })))
  const width = PAD * 2 + (cols.length - 1) * CW + W, height = TOP + Math.max(...cols.map(c => c.length)) * RH
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Task dependency graph" className="block">
      <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" className="fill-muted-foreground/60" /></marker></defs>
      {cols.map((col, c) => (
        <text key={c} x={PAD + c * CW} y={14} className="fill-muted-foreground text-[11px]">
          {col.length > 1 ? `Wave ${c + 1} · ${col.length} in parallel` : `Wave ${c + 1}`}
        </text>
      ))}
      {tasks.flatMap(t => t.deps.filter(d => pos[d]).map(d => {
        const a = pos[d], b = pos[t.n], x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, mx = (x1 + x2) / 2
        const hot = selected === t.n || selected === d
        return <path key={`${d}-${t.n}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 5},${y2}`} fill="none" markerEnd="url(#arrow)"
          className={hot ? 'stroke-foreground/50' : 'stroke-border'} strokeWidth={1.5} />
      }))}
      {tasks.map(t => {
        const p = pos[t.n], title = t.short.length > 28 ? t.short.slice(0, 27) + '…' : t.short
        return (
          <g key={t.n} transform={`translate(${p.x},${p.y})`} tabIndex={0} role="button" aria-label={`Task ${t.n}: ${t.short}, ${TASK_LABEL[t.state]}`}
            className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-ring"
            onClick={() => onSelect(t.n)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(t.n))}>
            <title>{t.short}</title>
            <rect width={W} height={H} rx={8} strokeWidth={selected === t.n ? 2.5 : 1.25} className={cn(LOOK[t.state], 'transition-all hover:stroke-foreground/70')} />
            <circle cx={16} cy={H / 2} r={4} className={DOT[t.state]} />
            <text x={30} y={22} className="fill-foreground text-[12.5px] font-medium">{t.n}. {title}</text>
            <text x={30} y={39} className="fill-muted-foreground text-[11px]">{TASK_LABEL[t.state]}{t.explicitDeps ? '' : ' · inferred deps'}</text>
          </g>
        )
      })}
    </svg>
  )
}

const ROLE_TONE: Record<string, string> = { done: 'text-ok', active: 'text-attn', failed: 'text-bad', blocked: 'text-bad', ready: 'text-foreground', pending: 'text-muted-foreground' }

/** The per-task worker chain: coordinator, optional retriever, coder, reviewer, with the fix loop. */
export function WorkerChain({ task, models }: { task: Task; models: Record<string, string> }) {
  const chain = [{ role: 'coordinator', state: task.state === 'waiting' ? 'pending' : 'done' }, ...task.workerNodes]
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {chain.map((w, i) => (
          <div key={w.role} className="flex items-center gap-1.5">
            <div className="rounded-md border px-2.5 py-1.5">
              <div className="text-sm font-medium capitalize">{w.role}</div>
              <div className="text-xs text-muted-foreground">{models[w.role] ?? 'inherit'} · <span className={ROLE_TONE[w.state]}>{w.state}</span></div>
            </div>
            {i < chain.length - 1 && <ArrowRight className="size-3.5 text-muted-foreground" />}
          </div>
        ))}
      </div>
      {task.state === 'review_failed' && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-bad"><RotateCcw className="size-3.5" /> Reviewer sent it back to the coder to fix.</p>
      )}
    </div>
  )
}

export function StateBadge({ state }: { state: TaskState }) {
  const tone = state === 'done' ? 'text-ok' : state === 'review_failed' || state === 'blocked' ? 'text-bad' : state === 'in_review' ? 'text-attn' : 'text-muted-foreground'
  return <Badge variant="outline" className={tone}>{TASK_LABEL[state]}</Badge>
}
