import { useState } from 'react'
import { FileText } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useApp } from '@/lib/store'

/** Shown after you pick a Markdown file that is not a plan: say how the pipeline should use it. */
export function UseFile() {
  const { pendingFile, setPendingFile, useFile } = useApp()
  const [mode, setMode] = useState<'prd' | 'notes'>('prd')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const f = pendingFile
  const go = async () => {
    setBusy(true)
    try { await useFile(mode, title.trim()); setTitle(''); setMode('prd') } catch (e) { toast.error((e as Error).message) }
    setBusy(false)
  }
  return (
    <Dialog open={!!f} onOpenChange={o => !o && setPendingFile(null)}>
      <DialogContent className="sm:max-w-lg">
        {f && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><FileText className="size-4" />{f.name}</DialogTitle>
              <DialogDescription>
                {f.project ? <>Adds an epic to <strong>{f.repoName}</strong>.</> : f.hasPlan ? <>Adds <strong>{f.repoName}</strong> as a project, with a new epic.</> : <>Starts <strong>{f.repoName}</strong> as a new project. It has no plan yet, so the coordinator creates one.</>}
              </DialogDescription>
            </DialogHeader>
            {f.preview && <pre className="max-h-28 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs text-muted-foreground">{f.preview}{f.size > 300 ? '…' : ''}</pre>}
            <RadioGroup value={mode} onValueChange={v => setMode(v as 'prd' | 'notes')} className="gap-3">
              <div className="flex items-start gap-3"><RadioGroupItem value="prd" id="uf-prd" className="mt-0.5" />
                <Label htmlFor="uf-prd" className="flex-col items-start gap-0.5"><span>Use it as the PRD</span><span className="font-normal text-muted-foreground">It is already a requirements document. The coordinator plans the epic from it as written.</span></Label></div>
              <div className="flex items-start gap-3"><RadioGroupItem value="notes" id="uf-notes" className="mt-0.5" />
                <Label htmlFor="uf-notes" className="flex-col items-start gap-0.5"><span>Generate a PRD from it</span><span className="font-normal text-muted-foreground">It is notes, research or a rough spec. The coordinator writes a PRD first, then plans from that.</span></Label></div>
            </RadioGroup>
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Epic name (optional, defaults to the file name)" aria-label="Epic name" />
            <DialogFooter>
              <Button variant="outline" onClick={() => setPendingFile(null)}>Cancel</Button>
              <Button disabled={busy} onClick={go}>Create epic</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
