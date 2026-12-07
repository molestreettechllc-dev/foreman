import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { api, type Phase } from '@/lib/api'
import { useApp } from '@/lib/store'
import { Empty, PageHeader } from '@/components/bits'

function Draft({ p }: { p: Phase }) {
  const { act, openTab } = useApp()
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState('')
  const parallel = new Set(p.tasks.map(t => t.deps.join(','))).size < p.tasks.length
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{p.n} · {p.title}</CardTitle>
        <CardDescription className="max-w-[65ch]">{p.goal}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">Milestone <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{p.milestone || '—'}</code></p>
        <ol className="space-y-2">
          {p.tasks.map(t => (
            <li key={t.n} className="flex gap-3">
              <span className="w-5 shrink-0 text-right text-muted-foreground tabular-nums">{t.n}</span>
              <span className="min-w-0">
                <span className="font-medium">{t.short}</span>
                <span className="block text-xs text-muted-foreground">
                  {t.deps.length ? `After ${t.deps.map(d => '#' + d).join(', ')}` : 'Can start now'}{!t.explicitDeps && ' (inferred)'} · {t.workers.join(' → ')}
                </span>
              </span>
            </li>
          ))}
        </ol>
        {parallel && <p className="text-xs text-muted-foreground">Some tasks can run in parallel.</p>}
      </CardContent>
      <CardFooter className="justify-between">
        <Button variant="ghost" onClick={() => openTab('epic:' + p.file)}>View graph</Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setOpen(true)}>Request changes</Button>
          <Button onClick={() => act(() => api('POST', `/api/phases/${encodeURIComponent(p.file)}/approve`), 'Plan approved')}>Approve</Button>
        </div>
      </CardFooter>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Request changes</DialogTitle><DialogDescription>Your notes go to the coordinator through the Inbox. The plan stays a draft.</DialogDescription></DialogHeader>
          <Textarea rows={5} value={notes} onChange={e => setNotes(e.target.value)} placeholder="What should change before you approve?" aria-label="Requested changes" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!notes.trim()} onClick={() => act(async () => { await api('POST', `/api/phases/${encodeURIComponent(p.file)}/changes`, { notes }); setNotes(''); setOpen(false) }, 'Sent to coordinator')}>Send</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export function Approvals() {
  const { state } = useApp()
  const drafts = state?.phases.filter(p => p.status === 'draft') ?? []
  return (
    <>
      <PageHeader title="Plan approval" sub="Foreman builds nothing for a phase until you approve it. Approving sets the phase to approved." />
      <div className="space-y-4">{drafts.length ? drafts.map(p => <Draft key={p.file} p={p} />) : <Empty>No plans are waiting for approval.</Empty>}</div>
    </>
  )
}
