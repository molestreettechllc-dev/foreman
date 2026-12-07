import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Check, ChevronRight, Copy } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { api, type InboxItem, type Question } from '@/lib/api'
import { useApp } from '@/lib/store'
import { Empty, PageHeader, Prose, tilde } from '@/components/bits'
import { cn } from '@/lib/utils'

/** Every card says what is being asked, what you can do, and what happens when you do it. */
function Frame({ label, title, children, footer, hint, urgent = true }: { label: string; title: string; children?: ReactNode; footer?: ReactNode; hint?: string; urgent?: boolean }) {
  return (
    <Card className={cn(urgent && 'ring-1 ring-attn/50')}>
      <CardHeader>
        <div className="flex items-center gap-2"><Badge variant="outline">{label}</Badge></div>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      {children && <CardContent className="space-y-3 text-sm">{children}</CardContent>}
      {(footer || hint) && (
        <CardFooter className="flex-wrap justify-between gap-3">
          <span className="max-w-[48ch] text-xs text-muted-foreground">{hint}</span>
          <div className="flex gap-2">{footer}</div>
        </CardFooter>
      )}
    </Card>
  )
}

const note = (question: string, context: string, re?: string) => api('POST', '/api/questions', { question, kind: 'note', from: 'you', context, re })

function CopyBlock({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="flex items-start gap-2 rounded-md border bg-muted px-3 py-2">
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-words text-xs">{text}</code>
      <Button size="icon-xs" variant="ghost" aria-label="Copy" onClick={() => { navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500) }}>
        {done ? <Check /> : <Copy />}
      </Button>
    </div>
  )
}

/** A question the coordinator wrote to QUESTIONS.md: pick an option and/or type, or mark a manual action done. */
function QuestionCard({ q }: { q: Question }) {
  const { act } = useApp()
  const [text, setText] = useState('')
  const [pick, setPick] = useState('')
  const send = (answer: string, ok: string) => act(() => api('POST', `/api/questions/${q.id}/answer`, { answer }), ok)
  const manual = q.kind === 'manual'
  return (
    <Frame label={manual ? 'Manual action' : q.kind === 'decision' ? 'Decision' : 'Question'} title={q.question}
      hint={`From ${q.from || 'the coordinator'} · ${q.id}. ${manual ? 'Marking it done lets the coordinator continue.' : 'Your answer is recorded and applied on its next step.'}`}
      footer={manual ? (
        <>
          <Button variant="ghost" onClick={() => text.trim() ? send(`Can't do this. ${text.trim()}`, 'Sent to coordinator') : toast.error('Say why in the note so the coordinator can re-plan.')}>I can't do this</Button>
          <Button onClick={() => send(`Done.${text.trim() ? ' ' + text.trim() : ''}`, 'Marked done')}>I did it</Button>
        </>
      ) : <Button disabled={!pick && !text.trim()} onClick={() => send([pick, text.trim()].filter(Boolean).join('. '), 'Answer sent')}>Send answer</Button>}>
      {q.context && <Prose text={q.context} />}
      {!manual && q.options.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Options">
          {q.options.map(o => <Button key={o} size="sm" variant={pick === o ? 'default' : 'outline'} onClick={() => setPick(pick === o ? '' : o)}>{o}</Button>)}
        </div>
      )}
      {manual
        ? <Input value={text} onChange={e => setText(e.target.value)} placeholder="Optional note. Never paste a secret here." aria-label="Note" />
        : <Textarea rows={2} value={text} onChange={e => setText(e.target.value)} placeholder={q.options.length ? 'Add detail (optional)' : 'Your answer'} aria-label="Answer" />}
    </Frame>
  )
}

function ApprovalCard({ item }: { item: InboxItem }) {
  const { state, act, openTab } = useApp()
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState('')
  const p = state?.phases.find(x => x.file === item.phase)
  if (!p) return null
  return (
    <Frame label="Plan approval" title={item.title}
      hint={`Approving starts phase ${p.n}. Nothing is built for it until you do.`}
      footer={<>
        <Button variant="ghost" onClick={() => openTab('epic:' + p.file)}>View graph</Button>
        <Button variant="outline" onClick={() => setOpen(true)}>Request changes</Button>
        <Button onClick={() => act(() => api('POST', `/api/phases/${encodeURIComponent(p.file)}/approve`), 'Plan approved')}>Approve</Button>
      </>}>
      <p className="text-muted-foreground">{p.goal}</p>
      <ol className="space-y-1.5">
        {p.tasks.map(t => (
          <li key={t.n} className="flex gap-3">
            <span className="w-5 shrink-0 text-right text-muted-foreground tabular-nums">{t.n}</span>
            <span><span className="font-medium">{t.short}</span> <span className="text-xs text-muted-foreground">{t.deps.length ? `after ${t.deps.map(d => '#' + d).join(', ')}` : 'can start now'}</span></span>
          </li>
        ))}
      </ol>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Request changes</DialogTitle><DialogDescription>The coordinator reads this before the next step. The plan stays a draft.</DialogDescription></DialogHeader>
          <Textarea rows={5} value={notes} onChange={e => setNotes(e.target.value)} placeholder="What should change before you approve?" aria-label="Requested changes" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!notes.trim()} onClick={() => act(async () => { await api('POST', `/api/phases/${encodeURIComponent(p.file)}/changes`, { notes }); setNotes(''); setOpen(false) }, 'Sent to coordinator')}>Send</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Frame>
  )
}

function BlockedCard({ item }: { item: InboxItem }) {
  const { act, openTab } = useApp()
  const [text, setText] = useState('')
  return (
    <Frame label="Blocked task" title={item.title}
      hint="Your instruction is added to the Inbox log for the coordinator, which applies it and unblocks the task."
      footer={<>
        <Button variant="ghost" onClick={() => openTab('epic:' + item.phase, item.task)}>View task</Button>
        <Button disabled={!text.trim()} onClick={() => act(async () => { await note(`Unblock ${item.phase?.slice(0, 2)} task ${item.task}`, `Blocked: ${item.detail}\n\nInstruction: ${text.trim()}`, item.key); setText('') }, 'Instruction sent')}>Send instruction</Button>
      </>}>
      <blockquote className="border-l-2 pl-3 text-muted-foreground">{item.detail}</blockquote>
      <Textarea rows={2} value={text} onChange={e => setText(e.target.value)} placeholder="What should the coordinator do?" aria-label="Instruction" />
    </Frame>
  )
}

function CloseCard({ item }: { item: InboxItem }) {
  const { act, openTab } = useApp()
  const n = item.phase?.slice(0, 2)
  return (
    <Frame label="Close phase" title={item.title}
      hint="Confirming tells the coordinator to run the milestone and close the phase. It only closes if the milestone passes."
      footer={<>
        <Button variant="ghost" onClick={() => openTab('epic:' + item.phase)}>View epic</Button>
        <Button onClick={() => act(() => note(`Confirmed: close phase ${n}`, `The CEO confirms phase ${n} can close once its milestone passes.`, item.key), 'Sent to coordinator')}>Confirm close</Button>
      </>}>
      {item.detail && <p className="text-muted-foreground">{item.detail}</p>}
    </Frame>
  )
}

function WaitingCard({ item }: { item: InboxItem }) {
  const { act } = useApp()
  const [text, setText] = useState('')
  return (
    <Frame label="Coordinator is waiting" title={item.title}
      hint="It did not file a question, so this is its own note. Reply, or confirm that you did what it asks."
      footer={<>
        <Button variant="outline" disabled={!text.trim()} onClick={() => act(async () => { await note('Reply to coordinator', `Waiting on: ${item.detail}\n\nReply: ${text.trim()}`, 'waiting'); setText('') }, 'Reply sent')}>Send reply</Button>
        <Button onClick={() => act(() => note('Done', `Waiting on: ${item.detail}\n\nThe CEO did this.${text.trim() ? ' ' + text.trim() : ''}`, 'waiting'), 'Confirmed')}>I did it</Button>
      </>}>
      <blockquote className="border-l-2 pl-3">{item.detail}</blockquote>
      <Input value={text} onChange={e => setText(e.target.value)} placeholder="Optional reply or note" aria-label="Reply" />
    </Frame>
  )
}

function StateCard({ item }: { item: InboxItem }) {
  const { project, state, resumeProject, act, openTab } = useApp()
  if (!project || !state) return null
  if (item.type === 'paused') return (
    <Frame urgent={false} label="Paused" title={item.title} hint="Resuming lets the coordinator pick up the next ready task."
      footer={<Button onClick={() => resumeProject(project.id)}>Resume</Button>}>
      <p className="text-muted-foreground">{item.detail}</p>
    </Frame>
  )
  if (item.type === 'manual') return (
    <Frame urgent={false} label="Manual mode" title={item.title} hint="Or switch to auto and the coordinator runs the next task itself."
      footer={<Button variant="outline" onClick={() => act(() => api('PUT', '/api/settings', { mode: 'auto', paused: false }), 'Auto mode on')}>Switch to auto</Button>}>
      <p className="text-muted-foreground">{item.detail}</p>
      {item.command && <CopyBlock text={item.command} />}
    </Frame>
  )
  if (item.type === 'runner' && state.runner?.authError) return (
    <Frame label="Manual action" title={item.title}
      hint="One time only. Unattended coordinators run as background `claude` processes, which sign in separately from this app."
      footer={<Button onClick={() => act(() => api('POST', '/api/runner/start'), 'Starting the coordinator')}>I logged in, start it</Button>}>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>Open Terminal.</li>
        <li>Run this and finish the sign-in in the browser it opens:</li>
      </ol>
      <CopyBlock text="claude auth login" />
      <p className="text-xs text-muted-foreground">Replies you already sent are kept and applied on the first run.</p>
    </Frame>
  )
  if (item.type === 'runner') return (
    <Frame urgent={false} label="Coordinator error" title={item.title} hint="It retries on its own with a growing delay. Run it now after fixing the cause, for example the permission mode in Settings."
      footer={<>
        <Button variant="ghost" onClick={() => openTab('view:settings')}>Settings</Button>
        <Button onClick={() => act(() => api('POST', '/api/runner/start'), 'Coordinator started')}>Run now</Button>
      </>}>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">{item.detail}</pre>
    </Frame>
  )
  const prompt = project.wired ? 'Follow docs/plan/FOREMAN-UI.md in auto mode.' : `Follow ${tilde(state.protocol)} in auto mode.`
  return (
    <Frame urgent={false} label="Not running" title={item.title}
      hint="The pipeline only moves while a coordinator session is running."
      footer={<Button variant="ghost" onClick={() => openTab('view:settings')}>Settings</Button>}>
      <p className="text-muted-foreground">{item.detail} Start a Claude Code session in <code>{tilde(project.path)}</code> and send:</p>
      <CopyBlock text={prompt} />
      {!project.wired && <p className="text-xs text-muted-foreground">This project does not mention the Foreman UI protocol yet, so the prompt points at it directly.</p>}
    </Frame>
  )
}

function Sent() {
  const { state } = useApp()
  if (!state?.processing.length) return null
  const r = state.runner
  const status = r?.authError ? 'It is applied once you log in to Claude Code (see above).' : r?.running ? 'The coordinator is working on it now.'
    : r?.enabled && !state.settings.paused && state.settings.mode === 'auto' ? 'The coordinator picks it up within a minute.'
    : state.settings.paused ? 'The project is paused. It is applied when you resume.' : 'No coordinator is running. It is applied on the next run.'
  return (
    <section className="pt-4">
      <h2 className="mb-1 text-sm font-semibold">Sent <span className="font-normal text-muted-foreground">({state.processing.length})</span></h2>
      <p className="mb-3 text-xs text-muted-foreground">Nothing more is needed from you. {status}</p>
      <ul className="divide-y rounded-lg border">
        {state.processing.map(p => (
          <li key={p.key} className="flex items-start gap-3 px-4 py-2.5 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-ok" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{p.title}</span>
              {p.reply && <span className="block truncate text-xs text-muted-foreground">You: {p.reply.replace(/\s+/g, ' ')}</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{r?.running ? 'processing' : 'queued'}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Checks() {
  const { state, act } = useApp()
  const [open, setOpen] = useState(false)
  if (!state?.checks.length) return null
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-10">
      <CollapsibleTrigger className="flex items-center gap-1.5 text-sm font-semibold">
        <ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} />
        Checks only you can run <span className="font-normal text-muted-foreground">({state.checks.length}, they don't block the pipeline)</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="mt-3 divide-y rounded-lg border">
          {state.checks.map(c => (
            <li key={`${c.phase}-${c.index}`} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              <span className="w-16 shrink-0 text-xs text-muted-foreground">Phase {c.n}</span>
              <span className="min-w-0 flex-1">{c.text}</span>
              <Button size="xs" variant="outline" onClick={() => act(() => api('POST', `/api/phases/${encodeURIComponent(c.phase)}/checks/${c.index}/pass`), 'Marked as passed')}>It passed</Button>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function Message() {
  const { act } = useApp()
  const [text, setText] = useState('')
  return (
    <div className="mt-10">
      <h2 className="mb-2 text-sm font-semibold">Message the coordinator</h2>
      <div className="flex gap-2">
        <Input value={text} onChange={e => setText(e.target.value)} placeholder="e.g. Use Postgres, not SQLite" aria-label="Message for the coordinator" />
        <Button variant="outline" disabled={!text.trim()} onClick={() => act(async () => { await note('Note from the CEO', text.trim()); setText('') }, 'Sent')}>Send</Button>
      </div>
    </div>
  )
}

export function Inbox() {
  const { state } = useApp()
  const [tab, setTab] = useState('now')
  if (!state) return null
  const need = state.inbox.filter(i => i.needsYou)
  const info = state.inbox.filter(i => !i.needsYou)
  const history = state.questions.slice().reverse().filter(q => q.status !== 'open' || q.from === 'you')
  const render = (i: InboxItem) => {
    if (i.type === 'question') { const q = state.questions.find(x => x.id === i.qid); return q ? <QuestionCard key={i.key} q={q} /> : null }
    if (i.type === 'approval') return <ApprovalCard key={i.key} item={i} />
    if (i.type === 'blocked') return <BlockedCard key={i.key} item={i} />
    if (i.type === 'close') return <CloseCard key={i.key} item={i} />
    if (i.type === 'waiting') return <WaitingCard key={i.key} item={i} />
    return <StateCard key={i.key} item={i} />
  }
  return (
    <>
      <PageHeader title="Inbox" sub="Everything the pipeline is waiting on you for, and what to do about it. When this is empty, nothing is held up." />
      <Tabs value={tab} onValueChange={v => setTab(String(v))}>
        <TabsList variant="line"><TabsTrigger value="now">Waiting on you {need.length || ''}</TabsTrigger><TabsTrigger value="history">History</TabsTrigger></TabsList>
      </Tabs>
      {tab === 'now' ? (
        <div className="mt-5 space-y-4">
          {need.length ? need.map(render) : <Empty>Nothing is waiting on you.{state.processing.length ? ' Your replies are with the coordinator.' : ''}</Empty>}
          {info.length > 0 && <h2 className="pt-4 text-sm font-semibold">Pipeline</h2>}
          {info.map(render)}
          <Sent />
          <Checks />
          <Message />
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {history.length ? history.map(q => (
            <Card key={q.id}><CardHeader>
              <div className="flex items-center gap-2"><Badge variant="outline">{q.kind}</Badge><span className="text-xs text-muted-foreground">{q.id} · {q.from} · {q.asked}</span></div>
              <CardTitle className="text-sm">{q.question}</CardTitle>
              {q.context && <CardDescription><Prose text={q.context} /></CardDescription>}
            </CardHeader>
            {q.answer && <CardContent><div className="rounded-md bg-muted px-3 py-2 text-sm"><div className="mb-1 text-xs text-muted-foreground">Your answer</div><Prose text={q.answer} /></div></CardContent>}</Card>
          )) : <Empty>No history yet.</Empty>}
        </div>
      )}
    </>
  )
}
