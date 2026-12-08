import { AlertTriangle, Inbox, PauseCircle, Play } from 'lucide-react'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { Plus, X } from 'lucide-react'
import { api } from '@/lib/api'
import { useApp } from '@/lib/store'
import { Empty, PageHeader, Section, pct } from '@/components/bits'
import { Skeleton } from '@/components/ui/skeleton'
import { QueuedRows, RequestRows } from '@/components/Requests'
import { MergeButton } from '@/components/MergeButton'

function Notice() {
  const { state, project, openTab, resumeProject } = useApp()
  if (!state || !project) return null
  const need = state.inbox.filter(i => i.needsYou)
  const q = need.length
  if (q) return (
    <Alert className="mb-6">
      <Inbox />
      <AlertTitle>{q === 1 ? need[0].title : `${q} things need you`}</AlertTitle>
      <AlertDescription>{q === 1 ? 'That is the only thing holding the pipeline.' : 'The coordinator is holding those tasks. Everything else keeps running.'}</AlertDescription>
      <AlertAction><Button size="sm" onClick={() => openTab('view:inbox')}>Open Inbox</Button></AlertAction>
    </Alert>
  )
  if (project.paused) return (
    <Alert className="mb-6">
      <PauseCircle />
      <AlertTitle>Paused</AlertTitle>
      <AlertDescription>The coordinator finishes its current worker, then waits.</AlertDescription>
      <AlertAction><Button size="sm" onClick={() => resumeProject(project.id)}><Play />Resume</Button></AlertAction>
    </Alert>
  )
  return null
}

export function Overview() {
  const { state, project, openTab, act, loading, setNewEpicOpen } = useApp()
  if (loading || !state) return <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-4 w-96" /><Skeleton className="h-40 w-full" /></div>
  if (!state.hasPlan) return (
    <>
    {state.requests.some(r => r.kind === 'import' && r.status === 'new') ? (
    <Empty>
      <p className="mb-1 font-medium text-foreground">Importing this repository</p>
      <p>{state.runner?.running ? 'The coordinator is reading the repo and building its plan.' : 'The coordinator starts shortly.'} Completed and pending epics and anything waiting on you appear here as it finds them.</p>
    </Empty>
    ) : (
    <Empty>
      <p className="mb-3">No plan in this project yet.</p>
      <p className="mb-4">Describe what to build, or upload a PRD or notes. The coordinator turns it into the first epic.</p>
      <Button onClick={() => setNewEpicOpen(true)}><Plus />New epic</Button>
    </Empty>
    )}
    {state.requests.some(r => r.status !== 'planned') && <ul className="mt-6 divide-y rounded-lg border"><RequestRows /></ul>}
    </>
  )
  const tasks = state.phases.flatMap(p => p.tasks)
  const done = tasks.filter(t => t.done).length
  const running = state.settings.runningEpics
  const active = state.phases.filter(p => running.includes(p.file) || (!running.length && p.status === 'approved'))
  const queue = active.flatMap(p => p.tasks.filter(t => t.state === 'ready' || t.state === 'review_failed').map(t => ({ p, t })))
  const max = state.settings.maxParallel
  const runToggle = (file: string, on: boolean) =>
    act(() => api('PUT', '/api/settings', { runningEpics: on ? [...new Set([...running, file])] : running.filter(f => f !== file) }))

  return (
    <>
      <Notice />
      <PageHeader title={state.plan?.title ?? project?.name} sub={state.plan?.goal.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`/g, '')} />
      <div className="mb-10 flex items-center gap-4">
        <Progress value={pct(done, tasks.length)} className="max-w-sm flex-1 gap-0" />
        <span className="text-sm text-muted-foreground tabular-nums">{done} of {tasks.length} tasks · {state.phases.filter(p => p.closed).length} of {state.phases.length} epics closed</span>
      </div>

      <Section title="Up next" aside={queue.length > max ? <span className="text-xs text-muted-foreground">{max} at a time</span> : undefined}>
        {queue.length ? (
          <ul className="divide-y rounded-lg border">
            {queue.map(({ p, t }, i) => (
              <li key={`${p.file}-${t.n}`}>
                <button className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-muted/50" onClick={() => openTab('epic:' + p.file, t.n)}>
                  <Badge variant={i < max ? 'secondary' : 'outline'} className="w-14 justify-center">{i >= max ? 'Queued' : t.state === 'review_failed' ? 'Fix' : 'Next'}</Badge>
                  <span className="min-w-0 flex-1 truncate">{t.n}. {t.short}</span>
                  <span className="hidden text-xs text-muted-foreground sm:block">{t.workers.map(w => `${w} ${state.settings.models[w] ?? ''}`.trim()).join(' → ')}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            {active.some(p => p.tasks.length && p.tasks.every(t => t.done) && !p.closed)
              ? 'All tasks are done. Next up: the milestone and the phase gate.'
              : 'Nothing is ready to run.'}
          </Empty>
        )}
      </Section>

      <Section title="Epics" aside={<Button size="sm" variant="outline" onClick={() => setNewEpicOpen(true)}><Plus />New epic</Button>}>
        <ul className="divide-y rounded-lg border">
          <RequestRows />
          {state.phases.map(p => {
            const d = p.tasks.filter(t => t.done).length
            return (
              <li key={p.file} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <button className="min-w-0 flex-1 basis-full text-left sm:basis-0" onClick={() => openTab('epic:' + p.file)}>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium sm:truncate">{p.n} · {p.title}</span>
                    {p.closed ? <Badge variant="secondary">Closed</Badge>
                      : p.status === 'draft' ? <Badge className="bg-attn/15 text-attn">Needs approval</Badge>
                      : p.status === 'not drafted' ? <Badge variant="outline">Not drafted</Badge>
                      : null}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{p.goal}</p>
                </button>
                <div className="hidden w-40 items-center gap-2 md:flex">
                  <Progress value={pct(d, p.tasks.length)} className="flex-1 gap-0" />
                  <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{p.tasks.length ? `${d}/${p.tasks.length}` : '—'}</span>
                </div>
                {p.closed && <MergeButton phase={p} />}
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch size="sm" checked={running.includes(p.file)} disabled={p.closed || p.status !== 'approved'}
                    onCheckedChange={on => runToggle(p.file, on)} aria-label={`Run ${p.title}`} />
                  <span className="hidden w-12 sm:block">{running.includes(p.file) ? 'Running' : 'Run'}</span>
                </label>
              </li>
            )
          })}
          <QueuedRows />
        </ul>
      </Section>
    </>
  )
}
