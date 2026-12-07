import { X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useApp } from '@/lib/store'

export const KIND_LABEL: Record<string, string> = { prompt: 'Prompt', prd: 'PRD', notes: 'Notes → PRD', import: 'Import repo' }

/** New epics the coordinator has not turned into a phase yet. */
export function RequestRows() {
  const { state, act } = useApp()
  const rows = (state?.requests ?? []).filter(r => r.status !== 'planned')
  return (
    <>
      {rows.map(r => (
        <li key={r.id} className="flex items-center gap-4 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-medium">{r.title}</span>
              <Badge variant="outline" className={r.status === 'declined' ? 'text-bad' : 'text-attn'}>{r.status === 'declined' ? 'Declined' : state?.runner?.running ? 'Planning…' : 'Queued for planning'}</Badge>
              <Badge variant="secondary">{KIND_LABEL[r.kind] ?? r.kind}</Badge>
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{r.status === 'declined' && r.reason ? r.reason : r.body.replace(/\s+/g, ' ')}</p>
          </div>
          {(r.status === 'new' || r.status === 'declined') && (
            <Button size="icon-sm" variant="ghost" aria-label={r.status === 'new' ? `Cancel ${r.title}` : 'Dismiss'} title={r.status === 'new' ? 'Cancel this request' : 'Dismiss'}
              onClick={() => act(() => api('DELETE', `/api/requests/${r.id}`), r.status === 'new' ? 'Request cancelled' : undefined)}><X /></Button>
          )}
        </li>
      ))}
    </>
  )
}
/** Epics sitting in BACKLOG.md. The first one starts when a slot frees up, or the coordinator asks first. */
export function QueuedRows() {
  const { state, openTab } = useApp()
  const q = state?.queue
  if (!q?.items.length) return null
  return (
    <>
      {q.items.map(e => {
        const next = q.nextId === e.id
        return (
          <li key={e.id}>
            <button className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-muted/50" onClick={() => openTab(e.asked ? 'view:inbox' : 'view:backlog')}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{e.title}</span>
                  {e.asked ? <Badge variant="outline" className="text-attn">Question for you</Badge>
                    : next ? <Badge variant="outline" className="text-ok">Next up</Badge>
                    : <Badge variant="outline">Queued</Badge>}
                  <Badge variant="secondary">Backlog</Badge>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {e.asked ? 'The coordinator asked before planning this. Answer in the Inbox.'
                    : next ? 'A slot is free. The coordinator decides whether to plan it or ask you first.'
                    : `Starts when fewer than ${q.max} epic${q.max === 1 ? ' is' : 's are'} open.`}
                </p>
              </div>
            </button>
          </li>
        )
      })}
    </>
  )
}
export const EPIC_LINE = /^(?:epic\b|[A-Za-z]+\s*\([^)]*\bepic\b[^)]*\))/i
