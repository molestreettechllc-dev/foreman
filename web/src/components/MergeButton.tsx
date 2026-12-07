import { useState } from 'react'
import { GitMerge } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api, type Phase } from '@/lib/api'
import { useApp } from '@/lib/store'

/** Merging a finished epic into main. Never automatic: it only happens when this is clicked and confirmed. */
export function MergeButton({ phase }: { phase: Phase }) {
  const { state, act } = useApp()
  const m = phase.merge
  const [open, setOpen] = useState(false)
  const [branch, setBranch] = useState(m?.branch ?? '')
  const [method, setMethod] = useState(state?.settings.mergeMethod ?? 'merge')
  const [del, setDel] = useState(!!state?.settings.deleteBranchOnMerge)
  const [busy, setBusy] = useState(false)
  if (!phase.closed || !m) return null
  if (m.state === 'merged') return <Badge variant="outline" className="text-ok"><GitMerge />Merged to {m.base}</Badge>
  if (!m.github) return <Badge variant="outline" title="Merging goes through GitHub, and this repo has no GitHub remote.">No GitHub remote</Badge>
  const go = async () => {
    setBusy(true)
    await act(async () => {
      const r = await api<{ pr: string; already?: boolean }>('POST', `/api/phases/${encodeURIComponent(phase.file)}/merge`, { branch, method, deleteBranch: del })
      setOpen(false)
      toast.success(r.already ? 'Already merged' : `Merged into ${m.base}`, { description: r.pr, action: { label: 'Open PR', onClick: () => window.open(r.pr, '_blank') } })
    })
    setBusy(false)
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={e => { e.stopPropagation(); setBranch(m.branch ?? ''); setOpen(true) }}><GitMerge />Merge to {m.base}…</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Merge epic {phase.n} into {m.base}</DialogTitle>
            <DialogDescription>{phase.title}. This happens only because you clicked it. The coordinators never merge.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="space-y-1.5">
              <div className="text-muted-foreground">Branch to merge{m.source ? ` (${m.source})` : ''}</div>
              <Select value={branch} onValueChange={v => v && setBranch(String(v))}>
                <SelectTrigger aria-label="Branch" className="w-full"><SelectValue placeholder="Choose the epic's branch" /></SelectTrigger>
                <SelectContent>{m.branches.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
              </Select>
              {m.pushed === 'no' || m.pushed === 'ahead' ? <p className="text-xs text-attn">Not fully on GitHub yet. Merging pushes it first (never forced).</p> : null}
            </div>
            <div className="space-y-1.5">
              <div className="text-muted-foreground">How</div>
              <Select value={method} onValueChange={v => v && setMethod(String(v) as typeof method)}>
                <SelectTrigger aria-label="Merge method" className="w-full"><SelectValue>{{ merge: 'Merge commit', squash: 'Squash into one commit', rebase: 'Rebase' }[method]}</SelectValue></SelectTrigger>
                <SelectContent>
                  <SelectItem value="merge">Merge commit</SelectItem><SelectItem value="squash">Squash into one commit</SelectItem><SelectItem value="rebase">Rebase</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2"><Checkbox checked={del} onCheckedChange={v => setDel(v === true)} />Delete the branch afterwards</label>
            <p className="text-xs text-muted-foreground">It opens a pull request on {m.github} if there is none, then merges it. If GitHub blocks it (required reviews, checks, conflicts), you will see why and nothing changes.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!branch || busy} onClick={go}>Merge into {m.base}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
