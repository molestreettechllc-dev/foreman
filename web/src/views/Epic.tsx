import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { api } from '@/lib/api'
import { useApp } from '@/lib/store'
import { Empty, PageHeader, Prose, pct } from '@/components/bits'
import { TaskDag } from '@/components/Dag'
import { TaskSheet } from '@/components/TaskSheet'
import { MergeButton } from '@/components/MergeButton'
import { Progress } from '@/components/ui/progress'

export function Epic({ file }: { file: string }) {
  const { state, act, selTask, selectTask } = useApp()
  const p = state?.phases.find(x => x.file === file)
  if (!state || !p) return <Empty>This epic no longer exists.</Empty>
  if (p.status === 'not drafted') return (<><PageHeader title={`${p.n} · ${p.title}`} sub={p.goal} /><Empty>The coordinator hasn't drafted this phase yet. Run <code>/foreman:plan</code>.</Empty></>)
  const running = state.settings.runningEpics.includes(file)
  const done = p.tasks.filter(t => t.done).length
  const sel = p.tasks.find(t => t.n === selTask[file])
  return (
    <>
      <PageHeader
        title={<span className="flex items-center gap-2">{p.n} · {p.title}{p.closed ? <Badge variant="secondary">Closed</Badge> : p.status === 'draft' ? <Badge className="bg-attn/15 text-attn">Draft</Badge> : null}</span>}
        sub={p.goal}
        actions={<>
          {p.closed && <MergeButton phase={p} />}
          {p.status === 'draft' && <Button onClick={() => act(() => api('POST', `/api/phases/${encodeURIComponent(file)}/approve`), 'Plan approved')}>Approve plan</Button>}
          {p.status === 'approved' && !p.closed && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={running} onCheckedChange={on => act(() => api('PUT', '/api/settings', { runningEpics: on ? [...new Set([...state.settings.runningEpics, file])] : state.settings.runningEpics.filter(f => f !== file) }))} />
              Run
            </label>
          )}
        </>}
      />
      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <div className="flex w-56 items-center gap-2"><Progress value={pct(done, p.tasks.length)} className="flex-1 gap-0" /><span className="tabular-nums">{done}/{p.tasks.length}</span></div>
        {p.milestone && <span>Milestone <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{p.milestone.length > 70 ? p.milestone.slice(0, 69) + '…' : p.milestone}</code></span>}
      </div>

      <div className="overflow-x-auto rounded-lg border bg-card p-3">
        <TaskDag tasks={p.tasks} selected={sel?.n} onSelect={n => selectTask(file, n)} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Select a task for its workers, files and log. Tasks in the same wave run in parallel.</p>

      <Tabs defaultValue="decisions" className="mt-10">
        <TabsList variant="line">
          <TabsTrigger value="decisions">Decisions {p.decisions.length || ''}</TabsTrigger>
          <TabsTrigger value="deploy">After deploying {p.afterDeploy.length || ''}</TabsTrigger>
          {p.recap && <TabsTrigger value="recap">Recap</TabsTrigger>}
        </TabsList>
        <TabsContent value="decisions" className="pt-4">
          {p.decisions.length ? <ul className="space-y-3">{p.decisions.map((d, i) => <li key={i}><Prose text={d} /></li>)}</ul> : <p className="text-sm text-muted-foreground">None recorded.</p>}
        </TabsContent>
        <TabsContent value="deploy" className="pt-4">
          {p.afterDeploy.length ? <ul className="space-y-2 text-sm">{p.afterDeploy.map((c, i) => <li key={i} className="flex max-w-[75ch] gap-2"><span aria-hidden>{c.done ? '✓' : '○'}</span><span className={c.done ? 'text-muted-foreground line-through' : ''}>{c.text}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Nothing to check after deploying.</p>}
        </TabsContent>
        {p.recap && <TabsContent value="recap" className="pt-4"><Prose text={p.recap} /></TabsContent>}
      </Tabs>
      <TaskSheet task={sel} onClose={() => selectTask(file, null)} />
    </>
  )
}
