import { useState } from 'react'
import { FileText, Folder, Pause, Play, Plus, Radar, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from 'sonner'
import { useApp } from '@/lib/store'
import { Empty, PageHeader, RUN_LABEL, RunDot, ago, pct } from '@/components/bits'

export function Projects() {
  const { projects, projectId, switchProject, pauseProject, resumeProject, addProject, pickProject, scanProjects, removeProject } = useApp()
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const pausable = projects.filter(p => p.run !== 'complete' && p.run !== 'no-plan' && p.mode !== 'manual')
  const anyPaused = pausable.some(p => p.paused), anyRunning = pausable.some(p => !p.paused)
  const pick = async (kind: 'file' | 'folder') => { setBusy(true); try { await pickProject(kind) } catch (e) { toast.error((e as Error).message) } setBusy(false) }
  const add = async () => { setBusy(true); try { await addProject(path.trim()); setPath('') } catch (e) { toast.error((e as Error).message) } setBusy(false) }
  return (
    <>
      <PageHeader title="All projects" sub="Every project you have imported. The server checks each one every 10 seconds for new epics, replies and finished phases, and starts the coordinator when there is work. Pause stops a project's coordinator after the worker it is running."
        actions={<>
          <Button variant="outline" onClick={() => scanProjects()}><Radar />Scan ~/development</Button>
          {anyRunning && <Button variant="outline" onClick={() => pausable.filter(p => !p.paused).forEach(p => pauseProject(p.id))}><Pause />Pause all</Button>}
          {anyPaused && <Button variant="outline" onClick={() => pausable.filter(p => p.paused).forEach(p => resumeProject(p.id))}><Play />Resume all</Button>}
        </>} />
      {projects.length ? (
        <ul className="divide-y rounded-lg border">
          {projects.map(p => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <button className="flex min-w-[12rem] flex-1 items-center gap-3 text-left" onClick={() => switchProject(p.id)}>
                <RunDot run={p.run} />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium">{p.name}{p.heldBy && <span className="rounded bg-attn/15 px-1.5 text-xs font-normal text-attn">on {p.heldBy.machine}</span>}{p.id === projectId && <span className="rounded bg-muted px-1.5 text-xs font-normal text-muted-foreground">current</span>}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {RUN_LABEL[p.run]}{p.current.length ? ` · ${p.current.map(c => `${c.phase}·${c.task ?? '—'} ${c.worker}`).join(', ')}` : p.updated ? ` · seen ${ago(p.updated)}` : ''}
                    {p.queued > 0 && ` · ${p.queued} epic${p.queued === 1 ? '' : 's'} queued, next: ${p.queueNext.slice(0, 50)}`}
                    {!p.wired && ' · coordinator protocol not set up'}
                    {p.localOnly && ' · local only'}
                  </span>
                </span>
              </button>
              <div className="hidden w-44 items-center gap-2 md:flex" title={`${p.epicsClosed} of ${p.epicsTotal} epics closed`}>
                <Progress value={pct(p.tasksDone, p.tasksTotal)} className="flex-1 gap-0" />
                <span className="w-12 text-right text-xs tabular-nums text-muted-foreground">{p.tasksDone}/{p.tasksTotal}</span>
              </div>
              <span className="text-right text-xs">{p.waiting > 0 ? <span className="whitespace-nowrap rounded-full bg-attn/15 px-2 py-0.5 font-medium text-attn">{p.waiting} waiting on you</span> : ''}</span>
              {p.run === 'complete' || p.run === 'no-plan' ? <span className="w-20" /> : p.mode === 'manual'
                ? <Tooltip><TooltipTrigger className="w-20 text-xs text-muted-foreground">Manual</TooltipTrigger><TooltipContent>Manual mode: nothing runs on its own.</TooltipContent></Tooltip>
                : p.paused
                  ? <Button size="sm" className="w-20" onClick={() => resumeProject(p.id)}><Play />Resume</Button>
                  : <Button size="sm" variant="outline" className="w-20" onClick={() => pauseProject(p.id)}><Pause />Pause</Button>}
              {p.persisted && <Button size="icon-sm" variant="ghost" aria-label={`Remove ${p.name} from the list`} onClick={() => removeProject(p.id)}><X /></Button>}
            </li>
          ))}
        </ul>
      ) : <Empty>No projects yet. Scan, or add a folder below.</Empty>}
      <section className="mt-8">
        <h2 className="mb-1 text-sm font-semibold">Add a project</h2>
        <p className="mb-3 text-sm text-muted-foreground"><strong className="font-medium text-foreground">Import a repo folder</strong>: its completed and pending epics and anything waiting on you fill in, and the next epics start on their own. A repo with a foreman plan loads at once. For any other repo the coordinator reads the code and its history and builds the plan, asking you only where it cannot tell. Or choose a Markdown file: a <code>PLAN.md</code> adds that project, and any other file, such as a PRD or notes, starts an epic in the repo that contains it.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => pick('folder')}><Folder />Import a repo folder…</Button>
          <Button variant="outline" disabled={busy} onClick={() => pick('file')}><FileText />Choose a Markdown file…</Button>
        </div>
        {busy && <p className="mt-2 text-xs text-muted-foreground">A dialog is open on your Mac. Choose there, or cancel it.</p>}
        <form className="mt-4 flex flex-wrap gap-2 sm:flex-nowrap" onSubmit={e => { e.preventDefault(); if (path.trim()) add() }}>
          <Input value={path} onChange={e => setPath(e.target.value)} placeholder="Or paste a path, e.g. ~/development/my-repo" aria-label="Project folder" className="font-mono text-[13px]" />
          <Button type="submit" variant="outline" disabled={!path.trim() || busy}><Plus />Add</Button>
        </form>
      </section>
    </>
  )
}
