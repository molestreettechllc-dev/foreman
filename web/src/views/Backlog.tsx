import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { api } from '@/lib/api'
import { useApp } from '@/lib/store'
import { EPIC_LINE } from '@/components/Requests'
import { Empty, PageHeader } from '@/components/bits'

const KIND = /^(Idea|Bug|Check|Task|Epic)(?: \([^)]*\))?:\s*/i
const KINDS = ['Epic', 'Idea', 'Bug', 'Check'] as const
type Kind = (typeof KINDS)[number]

export function Backlog() {
  const { state, act } = useApp()
  const [kind, setKind] = useState<Kind>('Epic')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [filter, setFilter] = useState('All')
  const q = state?.queue
  const items = (state?.backlog ?? []).map(b => {
    const epic = EPIC_LINE.test(b)
    const m = b.match(KIND)
    const body = m ? b.replace(KIND, '') : b
    const id = epic ? q?.items.find(e => body.startsWith(e.title))?.id : undefined
    return { kind: epic ? 'Epic' : m ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() : 'Note', text: body, epicId: id }
  })
  const kinds = ['All', ...Array.from(new Set(items.map(i => i.kind)))]
  const shown = items.filter(i => filter === 'All' || i.kind === filter)
  const isEpic = kind === 'Epic'
  const canAdd = isEpic ? !!title.trim() : !!text.trim()
  const add = () => act(async () => {
    if (isEpic) await api('POST', '/api/backlog', { kind: 'Epic', title, text })
    else await api('POST', '/api/backlog', { line: `${kind}: ${text.trim().replace(/\s+/g, ' ')}` })
    setTitle(''); setText('')
  }, isEpic ? 'Epic queued' : 'Added')
  return (
    <>
      <PageHeader title="Backlog" sub="Ideas, bugs and open checks no phase has taken yet. An Epic here is queued: the coordinator plans it when a slot frees up, or asks you a question first." />
      <form className="mb-6 space-y-2" onSubmit={e => { e.preventDefault(); if (canAdd) add() }}>
        <div className="flex gap-2">
          <Select value={kind} onValueChange={v => v && setKind(v as Kind)}>
            <SelectTrigger className="w-28" aria-label="Kind"><SelectValue /></SelectTrigger>
            <SelectContent>{KINDS.map(k => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
          </Select>
          {isEpic
            ? <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Epic title, e.g. Add CSV export to reports" aria-label="Epic title" />
            : <Input value={text} onChange={e => setText(e.target.value)} placeholder={kind === 'Bug' ? 'What happens, and where the cause likely lives' : kind === 'Check' ? 'A check that still needs doing' : 'The idea'} aria-label="Backlog item" />}
          <Button type="submit" disabled={!canAdd}>Add</Button>
        </div>
        {isEpic && <Textarea rows={2} value={text} onChange={e => setText(e.target.value)} placeholder="Scope and why (optional). Saved as one line: Epic: <title>. <details>" aria-label="Epic details" />}
      </form>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {kinds.map(k => <Button key={k} size="xs" variant={filter === k ? 'secondary' : 'ghost'} onClick={() => setFilter(k)}>{k}{k !== 'All' && ` ${items.filter(i => i.kind === k).length}`}</Button>)}
        {q && <span className="ml-auto text-xs text-muted-foreground">{q.open} of {q.max} epic slot{q.max === 1 ? '' : 's'} in use</span>}
      </div>
      {shown.length ? (
        <ul className="divide-y rounded-lg border">
          {shown.map((i, n) => {
            const next = !!i.epicId && q?.nextId === i.epicId
            const asked = i.epicId ? q?.items.find(e => e.id === i.epicId)?.asked : null
            return (
              <li key={n} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                <Badge variant={i.kind === 'Epic' ? 'secondary' : 'outline'} className="mt-0.5 w-14 shrink-0 justify-center">{i.kind}</Badge>
                <span className="min-w-0 max-w-[75ch] flex-1 break-words">{i.text}</span>
                {i.kind === 'Epic' && <span className="shrink-0 text-xs text-muted-foreground">{asked ? 'question asked' : next ? 'next up' : i.epicId ? 'queued' : 'planned'}</span>}
              </li>
            )
          })}
        </ul>
      ) : <Empty>Backlog is empty.</Empty>}
    </>
  )
}
