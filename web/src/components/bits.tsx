import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { RunState } from '@/lib/api'
import { md } from '@/lib/md'

export const RUN_LABEL: Record<RunState, string> = {
  running: 'Running', waiting: 'Waiting on you', paused: 'Paused', manual: 'Manual mode', idle: 'Idle', complete: 'Complete', 'no-plan': 'No plan', done: 'Done',
}

/** One dot, three meanings: green = working or finished, amber = needs you or paused, grey = nothing happening. */
export function RunDot({ run, className }: { run: RunState; className?: string }) {
  const tone = run === 'running' ? 'bg-ok animate-pulse' : run === 'complete' || run === 'done' ? 'bg-ok' : run === 'waiting' || run === 'paused' ? 'bg-attn' : 'bg-muted-foreground/40'
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', tone, className)} />
}

export function PageHeader({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-[16rem] flex-1">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 line-clamp-3 max-w-[65ch] text-sm text-muted-foreground">{sub}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">{children}</div>
}

export function Prose({ text, className }: { text: string; className?: string }) {
  // md() escapes all input before formatting, so this only ever renders escaped text plus our own tags.
  return <div className={cn('prose-fm', className)} dangerouslySetInnerHTML={{ __html: md(text) }} />
}

/** Show the home folder as ~, so paths read short and screenshots do not carry a user name. */
export const tilde = (p: string | undefined) => (p ?? '').replace(/^\/(Users|home)\/[^/]+/, '~')
export const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0)
export function ago(iso: string | null | undefined) {
  if (!iso) return ''
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`
}
