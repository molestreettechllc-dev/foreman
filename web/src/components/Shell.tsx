import { useState, type ReactNode } from 'react'
import { CheckCircle2, ChevronRight, Plus, FileText, Inbox, LayoutDashboard, ListTodo, Package, Pause, Play, Settings as Cog, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { useApp } from '@/lib/store'
import { ProjectSwitcher } from './ProjectSwitcher'
import { RunDot, ago, pct, tilde } from './bits'

const PAGES = [
  { id: 'view:overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'view:inbox', label: 'Inbox', icon: Inbox },
  { id: 'view:approvals', label: 'Plan approval', icon: CheckCircle2 },
  { id: 'view:prd', label: 'PRD', icon: FileText },
  { id: 'view:backlog', label: 'Backlog', icon: ListTodo },
] as const

export function tabLabel(id: string, phases: { file: string; n: string; title: string }[]) {
  const [kind, ...rest] = id.split(':'); const key = rest.join(':')
  if (kind === 'epic') { const p = phases.find(x => x.file === key); return p ? `${p.n} ${p.title}` : key }
  if (kind === 'doc') return key.split('/').pop() ?? key
  return { overview: 'Overview', inbox: 'Inbox', approvals: 'Plan approval', prd: 'PRD', backlog: 'Backlog', settings: 'Settings', projects: 'All projects' }[key] ?? key
}

function NavItem({ id, label, icon: Icon, badge }: { id: string; label: string; icon: typeof Cog; badge?: number }) {
  const { active, openTab } = useApp()
  return (
    <button onClick={() => openTab(id)} aria-current={active === id ? 'page' : undefined}
      className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
        active === id && 'bg-muted font-medium text-foreground')}>
      <Icon className="size-4" />
      <span className="flex-1 text-left">{label}</span>
      {!!badge && <span className="rounded-full bg-attn/15 px-1.5 text-xs font-medium text-attn">{badge}</span>}
    </button>
  )
}

function Sidebar() {
  const { state, files, project, openTab, active, setNewEpicOpen } = useApp()
  const phases = state?.phases ?? []
  const openQ = state?.inbox.filter(i => i.needsYou).length ?? 0
  const drafts = phases.filter(p => p.status === 'draft').length
  const [filesOpen, setFilesOpen] = useState(false)
  return (
    <aside className="flex w-64 shrink-0 flex-col gap-4 border-r bg-sidebar p-3">
      <ProjectSwitcher />
      <nav className="flex flex-col gap-0.5" aria-label="Pages">
        {PAGES.map(p => <NavItem key={p.id} id={p.id} label={p.label} icon={p.icon}
          badge={p.id === 'view:inbox' ? openQ : p.id === 'view:approvals' ? drafts : undefined} />)}
      </nav>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <div>
          <div className="mb-1 flex items-center justify-between px-2 text-xs font-medium text-muted-foreground">
            Epics
            <Button size="icon-xs" variant="ghost" aria-label="New epic" title="New epic" onClick={() => setNewEpicOpen(true)}><Plus /></Button>
          </div>
          <div className="flex flex-col gap-0.5">
            {phases.map(p => {
              const done = p.tasks.filter(t => t.done).length
              const on = active === 'epic:' + p.file
              return (
                <button key={p.file} onClick={() => openTab('epic:' + p.file)} title={p.goal}
                  className={cn('flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50', on && 'bg-muted font-medium')}>
                  <RunDot run={p.closed ? 'complete' : state?.settings.runningEpics.includes(p.file) ? 'running' : p.status === 'draft' ? 'waiting' : 'idle'} />
                  <span className="min-w-0 flex-1 truncate">{p.n} {p.title}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{p.tasks.length ? `${done}/${p.tasks.length}` : ''}</span>
                </button>
              )
            })}
            {!phases.length && <p className="px-2 text-sm text-muted-foreground">No phases yet.</p>}
          </div>
        </div>
        <Collapsible open={filesOpen} onOpenChange={setFilesOpen}>
          <CollapsibleTrigger className="flex w-full items-center gap-1 px-2 text-xs font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight className={cn('size-3.5 transition-transform', filesOpen && 'rotate-90')} /> Files
            <span className="ml-auto tabular-nums">{files.docs.length + files.artifacts.length}</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            {([['Docs', files.docs, FileText], ['Artifacts', files.artifacts, Package]] as const).map(([label, list, Icon]) => (
              <div key={label} className="mt-2">
                <div className="px-2 pb-1 text-xs text-muted-foreground/70">{label}</div>
                {list.length === 0 && <p className="px-2 text-xs text-muted-foreground">{label === 'Artifacts' ? 'Nothing in docs/artifacts yet.' : 'None.'}</p>}
                {list.map(f => (
                  <button key={f.path} onClick={() => openTab('doc:' + f.path)} title={f.path}
                    className={cn('flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground', active === 'doc:' + f.path && 'bg-muted text-foreground')}>
                    <Icon className="size-3.5 shrink-0" /><span className="truncate">{f.name}</span>
                  </button>
                ))}
              </div>
            ))}
          </CollapsibleContent>
        </Collapsible>
      </div>
      <div className="border-t pt-2">
        <NavItem id="view:settings" label="Settings" icon={Cog} />
        <p className="mt-2 truncate px-2 text-xs text-muted-foreground" title={tilde(project?.path)}>{tilde(project?.path)}</p>
      </div>
    </aside>
  )
}

function Topbar() {
  const { project, state, live, pauseProject, resumeProject, openTab, active } = useApp()
  if (!project) return <header className="h-12 border-b" />
  const done = state ? state.phases.flatMap(p => p.tasks).filter(t => t.done).length : 0
  const total = state ? state.phases.flatMap(p => p.tasks).length : 0
  const c = state?.coordinator
  const fresh = c && (Date.now() - Date.parse(c.updated)) / 60000 < 15
  const cur = fresh ? (c.current ?? []).map(x => `${x.phase}·${x.task ?? '—'} ${x.worker}`).join(', ') : ''
  const manual = project.mode === 'manual'
  return (
    <header className="flex h-12 shrink-0 items-center gap-4 border-b px-5">
      <div className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{tabLabel(active, state?.phases ?? [])}</span>
      </div>
      <div className="hidden w-44 items-center gap-2 md:flex" title={`${done} of ${total} tasks done`}>
        <Progress value={pct(done, total)} className="flex-1 gap-0" />
        <span className="w-14 text-right text-xs tabular-nums text-muted-foreground">{done}/{total}</span>
      </div>
      <div className="hidden max-w-64 items-center gap-1.5 truncate text-xs text-muted-foreground lg:flex" title={c?.note}>
        <RunDot run={project.run} />
        {fresh ? (cur || c.state) : c ? `last seen ${ago(c.updated)}` : 'coordinator not started'}
      </div>
      {project.waiting > 0 && (
        <Button size="sm" variant="secondary" className="text-attn" onClick={() => openTab('view:inbox')}>{project.waiting} waiting on you</Button>
      )}
      {project.run === 'complete' || project.run === 'no-plan' ? null : manual
        ? <Button size="sm" variant="outline" onClick={() => openTab('view:settings')}>Manual mode</Button>
        : project.paused
          ? <Button size="sm" onClick={() => resumeProject(project.id)}><Play />Resume</Button>
          : <Button size="sm" variant="outline" onClick={() => pauseProject(project.id)}><Pause />Pause auto</Button>}
      <span className={cn('size-1.5 rounded-full', live ? 'bg-ok' : 'bg-muted-foreground/40')} title={live ? 'Live' : 'Reconnecting…'} />
    </header>
  )
}
function Tabs() {
  const { tabs, active, setActive, closeTab, state } = useApp()
  const phases = state?.phases ?? []
  return (
    <div role="tablist" className="flex h-10 shrink-0 items-end gap-1 overflow-x-auto border-b px-3">
      {tabs.map(t => (
        <div key={t} role="tab" aria-selected={active === t} tabIndex={0}
          onClick={() => setActive(t)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && setActive(t)}
          className={cn('group -mb-px flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
            active === t && 'border-foreground font-medium text-foreground')}>
          {tabLabel(t, phases)}
          {t !== 'view:overview' && (
            <button aria-label={`Close ${tabLabel(t, phases)}`} onClick={e => { e.stopPropagation(); closeTab(t) }}
              className="rounded p-0.5 opacity-0 hover:bg-muted group-hover:opacity-100 focus-visible:opacity-100"><X className="size-3" /></button>
          )}
        </div>
      ))}
    </div>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen bg-background text-foreground">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <Tabs />
        <main className="flex-1 overflow-y-auto"><div className="mx-auto max-w-5xl px-8 py-8">{children}</div></main>
      </div>
    </div>
  )
}
