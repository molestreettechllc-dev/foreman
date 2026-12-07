import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { useApp } from '@/lib/store'

type Kind = 'prompt' | 'prd' | 'notes'
const HINT: Record<Kind, string> = {
  prompt: 'What should be built or changed? e.g. Add CSV export to the reports page, with a column picker.',
  prd: '# Feature name\n\n## Problem\n## Users\n## Requirements\n## Out of scope\n## Success metrics',
  notes: 'Paste or upload rough notes, research or a spec. The coordinator writes a PRD from it first.',
}

/** A new epic is a prompt, a PRD, or notes to turn into one. The coordinator turns it into a phase with a task graph. */
export function NewEpic() {
  const { newEpicOpen, setNewEpicOpen, act, state, project, openTab } = useApp()
  const [kind, setKind] = useState<Kind>('prompt')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [queue, setQueue] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const auto = state?.settings.autoApprovePlans
  const reset = () => { setTitle(''); setText(''); setKind('prompt') }
  const upload = async (f: File | undefined) => {
    if (!f) return
    if (!/\.(md|markdown|txt)$/i.test(f.name)) return toast.error('Choose a Markdown file (.md).')
    if (f.size > 1e6) return toast.error('That file is larger than 1 MB.')
    setText(await f.text())
    if (!title.trim()) setTitle(f.name.replace(/\.(md|markdown|txt)$/i, ''))
    if (kind === 'prompt') setKind('prd')
    if (file.current) file.current.value = ''
  }
  const submit = async () => {
    setBusy(true)
    const q = queue && kind === 'prompt'
    await act(async () => {
      if (q) await api('POST', '/api/backlog', { kind: 'Epic', title: title.trim() || text.trim().split('\n')[0].slice(0, 90), text: title.trim() ? text : text.split('\n').slice(1).join(' ') })
      else await api('POST', '/api/requests', { kind, title, text })
      reset(); setQueue(false); setNewEpicOpen(false); openTab('view:overview')
    }, q ? 'Queued in the backlog' : 'Sent to the coordinator')
    setBusy(false)
  }
  const fileTab = kind !== 'prompt'
  return (
    <Dialog open={newEpicOpen} onOpenChange={setNewEpicOpen}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New epic{project ? ` in ${project.name}` : ''}</DialogTitle>
          <DialogDescription>
            The coordinator turns this into a phase with a task graph{auto ? ' and starts work' : ', then asks you to approve the plan before it starts'}.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={kind} onValueChange={v => setKind(v as Kind)}>
          <TabsList variant="line">
            <TabsTrigger value="prompt">Describe it</TabsTrigger>
            <TabsTrigger value="prd">Use a PRD</TabsTrigger>
            <TabsTrigger value="notes">Generate a PRD</TabsTrigger>
          </TabsList>
          {(['prompt', 'prd', 'notes'] as Kind[]).map(k => (
            <TabsContent key={k} value={k} className="pt-3">
              {k === 'notes' && <p className="mb-2 text-xs text-muted-foreground">For notes, research or a rough spec. A PRD is written from it, then the epic is planned from that PRD.</p>}
              {k === 'prd' && <p className="mb-2 text-xs text-muted-foreground">For a finished requirements document. The epic is planned from it as written.</p>}
              <Textarea rows={k === 'prompt' ? 6 : 11} value={text} onChange={e => setText(e.target.value)} autoFocus aria-label={k === 'prompt' ? 'What to work on' : k === 'prd' ? 'PRD' : 'Notes'}
                className={k === 'prompt' ? '' : 'font-mono text-[13px]'} placeholder={HINT[k]} />
            </TabsContent>
          ))}
        </Tabs>
        <div className="flex gap-2">
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Name (optional, taken from the text if empty)" aria-label="Epic name" />
          {fileTab && (
            <>
              <input ref={file} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" className="hidden" onChange={e => upload(e.target.files?.[0])} aria-label="Upload a Markdown file" />
              <Button type="button" variant="outline" onClick={() => file.current?.click()}><Upload />Upload .md</Button>
            </>
          )}
        </div>
        {kind === 'prompt' && (
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={queue} onCheckedChange={v => setQueue(v === true)} className="mt-0.5" />
            <span>Queue it behind the current epics<span className="block text-xs text-muted-foreground">Adds an <code>Epic:</code> line to the backlog. The coordinator plans it when a slot is free, or asks you first.</span></span>
          </label>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setNewEpicOpen(false)}>Cancel</Button>
          <Button disabled={!text.trim() || busy} onClick={submit}>{queue && kind === 'prompt' ? 'Queue epic' : 'Create epic'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
