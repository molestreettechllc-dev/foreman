import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api, setCurrentProject, type FileEntry, type PendingFile, type ProjectState, type ProjectSummary } from './api'

type Tab = string // 'view:overview' | 'epic:<file>' | 'doc:<path>'
type Ctx = {
  projects: ProjectSummary[]; projectId: string; project: ProjectSummary | undefined
  state: ProjectState | null; files: { docs: FileEntry[]; artifacts: FileEntry[] }; live: boolean; loading: boolean
  tabs: Tab[]; active: Tab; selTask: Record<string, number>
  newEpicOpen: boolean; setNewEpicOpen: (o: boolean) => void
  pendingFile: PendingFile | null; setPendingFile: (f: PendingFile | null) => void
  useFile: (mode: 'prd' | 'notes', title: string) => Promise<void>
  switchProject: (id: string) => void; openTab: (id: Tab, sel?: number) => void; closeTab: (id: Tab) => void
  setActive: (id: Tab) => void; selectTask: (epic: string, n: number | null) => void
  reload: () => Promise<void>; act: (fn: () => Promise<unknown>, ok?: string) => Promise<void>
  pauseProject: (id: string) => Promise<void>; resumeProject: (id: string) => Promise<void>
  addProject: (path: string) => Promise<void>; pickProject: (kind: 'file' | 'folder') => Promise<void>; scanProjects: () => Promise<void>; removeProject: (id: string) => Promise<void>
}
const C = createContext<Ctx>(null as never)
export const useApp = () => useContext(C)

const HOME: Tab = 'view:overview'
const loadTabs = (id: string): { tabs: Tab[]; active: Tab } => {
  try { const j = JSON.parse(localStorage.getItem('fm.tabs.' + id) || 'null'); if (j?.tabs?.length) return j } catch { /* ignore */ }
  return { tabs: [HOME], active: HOME }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [projectId, setProjectId] = useState(localStorage.getItem('fm.project') || '')
  const [state, setState] = useState<ProjectState | null>(null)
  const [files, setFiles] = useState<{ docs: FileEntry[]; artifacts: FileEntry[] }>({ docs: [], artifacts: [] })
  const [live, setLive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [tabState, setTabState] = useState<{ tabs: Tab[]; active: Tab }>(() => loadTabs(localStorage.getItem('fm.project') || ''))
  const [selTask, setSel] = useState<Record<string, number>>({})
  const [newEpicOpen, setNewEpicOpen] = useState(false)
  const [pendingFile, setPendingFile] = useState<PendingFile | null>(null)
  const idRef = useRef(projectId)

  const refreshProjects = useCallback(async () => {
    const r = await api<{ default: string | null; projects: ProjectSummary[] }>('GET', '/api/projects')
    setProjects(r.projects)
    const valid = r.projects.some(p => p.id === idRef.current)
    if (!valid && r.default) { idRef.current = r.default; setProjectId(r.default); setCurrentProject(r.default); setTabState(loadTabs(r.default)) }
  }, [])

  const reload = useCallback(async () => {
    if (!idRef.current) return
    setCurrentProject(idRef.current)
    const [s, f] = await Promise.all([api<ProjectState>('GET', '/api/state'), api<{ docs: FileEntry[]; artifacts: FileEntry[] }>('GET', '/api/files')])
    if (s.project === idRef.current) { setState(s); setFiles(f) }
    setLoading(false)
  }, [])

  // first load
  useEffect(() => { refreshProjects().then(() => { setTabState(loadTabs(idRef.current)); return reload() }).catch(e => { toast.error(e.message); setLoading(false) }) }, [refreshProjects, reload])

  // live updates + slow refresh so "last seen" ages
  useEffect(() => {
    const es = new EventSource('/api/events')
    es.onopen = () => setLive(true)
    es.onerror = () => setLive(false)
    es.addEventListener('change', e => {
      const p = JSON.parse((e as MessageEvent).data || '{}').project
      refreshProjects().catch(() => {})
      if (!p || p === idRef.current) reload().catch(() => {})
    })
    const t = setInterval(() => refreshProjects().catch(() => {}), 30000)
    return () => { es.close(); clearInterval(t) }
  }, [refreshProjects, reload])

  useEffect(() => { if (projectId) localStorage.setItem('fm.tabs.' + projectId, JSON.stringify(tabState)) }, [tabState, projectId])

  // drop epic tabs whose phase vanished
  useEffect(() => {
    if (!state) return
    setTabState(t => {
      const tabs = t.tabs.filter(x => !x.startsWith('epic:') || state.phases.some(p => p.file === x.slice(5)))
      if (tabs.length === t.tabs.length) return t
      const next = tabs.length ? tabs : [HOME]
      return { tabs: next, active: next.includes(t.active) ? t.active : next[0] }
    })
  }, [state])

  const value = useMemo<Ctx>(() => ({
    projects, projectId, project: projects.find(p => p.id === projectId), state, files, live, loading,
    tabs: tabState.tabs, active: tabState.active, selTask, newEpicOpen, setNewEpicOpen, pendingFile, setPendingFile,
    switchProject: id => {
      idRef.current = id; setProjectId(id); setCurrentProject(id); localStorage.setItem('fm.project', id)
      setState(null); setLoading(true); setSel({}); setTabState(loadTabs(id)); reload().catch(e => toast.error(e.message))
    },
    openTab: (id, sel) => { if (sel != null && id.startsWith('epic:')) setSel(s => ({ ...s, [id.slice(5)]: sel })); setTabState(t => ({ tabs: t.tabs.includes(id) ? t.tabs : [...t.tabs, id], active: id })) },
    closeTab: id => setTabState(t => {
      if (id === HOME) return t
      const i = t.tabs.indexOf(id), tabs = t.tabs.filter(x => x !== id)
      return { tabs, active: t.active === id ? tabs[Math.max(0, i - 1)] : t.active }
    }),
    setActive: id => setTabState(t => ({ ...t, active: id })),
    selectTask: (epic, n) => setSel(s => { const c = { ...s }; if (n == null) delete c[epic]; else c[epic] = n; return c }),
    reload,
    act: async (fn, ok) => { try { await fn(); if (ok) toast.success(ok); await Promise.all([reload(), refreshProjects()]) } catch (e) { toast.error((e as Error).message) } },
    pauseProject: async id => { await api('POST', `/api/projects/${id}/pause`); await refreshProjects(); if (id === idRef.current) await reload(); toast('Paused. The coordinator stops after the worker it is running.') },
    resumeProject: async id => { await api('POST', `/api/projects/${id}/resume`); await refreshProjects(); if (id === idRef.current) await reload(); toast.success('Resumed') },
    addProject: async path => { const e = await api<{ id: string }>('POST', '/api/projects', { path }); await refreshProjects(); toast.success('Project added'); idRef.current = e.id; setProjectId(e.id); setCurrentProject(e.id); localStorage.setItem('fm.project', e.id); setTabState(loadTabs(e.id)); await reload() },
    pickProject: async kind => {
      const r = await api<{ cancelled?: boolean; id?: string; file?: PendingFile }>('POST', '/api/projects/pick', { kind })
      if (r.cancelled) return
      if (r.file) { setPendingFile(r.file); return }
      if (!r.id) return
      await refreshProjects()
      if (kind === 'folder') {
        const list = await api<{ projects: ProjectSummary[] }>('GET', '/api/projects')
        const p = list.projects.find(x => x.id === r.id)
        const imported = (r as { imported?: string }).imported
        if (imported === 'bootstrap') toast.success(`Importing ${p?.name ?? 'the repo'}`, { description: 'The coordinator is reading the repo. Completed and pending epics, and anything waiting on you, appear here as it finds them.' })
        else if (p) toast.success(`Imported ${p.name}`, { description: `${p.epicsClosed} epic${p.epicsClosed === 1 ? '' : 's'} completed, ${Math.max(0, p.epicsTotal - p.epicsClosed) + p.queued} pending, ${p.waiting} waiting on you` })
        else toast.success('Project added')
      } else toast.success('Project added')
      idRef.current = r.id; setProjectId(r.id); setCurrentProject(r.id); localStorage.setItem('fm.project', r.id); setTabState(loadTabs(r.id)); await reload()
    },
    useFile: async (mode, title) => {
      if (!pendingFile) return
      const e = await api<{ id: string }>('POST', '/api/projects/from-file', { token: pendingFile.token, mode, title })
      setPendingFile(null); await refreshProjects(); toast.success('Sent to the coordinator')
      idRef.current = e.id; setProjectId(e.id); setCurrentProject(e.id); localStorage.setItem('fm.project', e.id); setTabState({ tabs: [HOME], active: HOME }); await reload()
    },
    scanProjects: async () => { const r = await api<{ found: number; added: unknown[] }>('POST', '/api/projects/scan'); await refreshProjects(); toast(r.added.length ? `Added ${r.added.length} project(s)` : `No new projects (${r.found} found)`) },
    removeProject: async id => { await api('DELETE', `/api/projects/${id}`); await refreshProjects(); toast('Removed from the list. Files are untouched.') },
  }), [projects, projectId, state, files, live, loading, tabState, selTask, newEpicOpen, pendingFile, reload, refreshProjects])

  return <C.Provider value={value}>{children}</C.Provider>
}
