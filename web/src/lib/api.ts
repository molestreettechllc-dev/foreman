export type TaskState = 'done' | 'ready' | 'in_review' | 'review_failed' | 'blocked' | 'waiting'
export type WorkerNode = { role: string; state: string }
export type Task = {
  n: number; done: boolean; title: string; short: string; doneWhen: string; files: string[]
  deps: number[]; explicitDeps: boolean; workers: string[]; state: TaskState
  log: Record<string, string>; workerNodes: WorkerNode[]
}
export type MergeInfo = { base: string | null; branch: string | null; source: string | null; state: 'merged' | 'unmerged' | 'unknown'; pushed: string; branches: string[]; github: string | null; pr: string | null }
export type Phase = {
  file: string; n: string; title: string; status: string; goal: string; milestone?: string
  afterDeploy: { done: boolean; text: string }[]; merge?: MergeInfo; tasks: Task[]; decisions: string[]; recap?: string; closed: boolean
}
export type Question = {
  id: string; question: string; status: string; kind: string; from: string; asked: string
  options: string[]; context: string; answer: string; at: string; re: string; applied: boolean; answeredAt: string
}
export type PipelineNode = { id: string; role: string; label?: string; optional?: boolean; x?: number; y?: number }
export type Pipeline = { nodes: PipelineNode[]; edges: [string, string][] }
export type Settings = {
  pipeline?: Pipeline
  models: Record<string, string>; effort: Record<string, string>
  maxParallel: number; mode: 'auto' | 'manual'; paused: boolean; localOnly: boolean; autoApprovePlans: boolean; runningEpics: string[]
  maxParallelEpics: number; mergeMethod: 'merge' | 'squash' | 'rebase'; deleteBranchOnMerge: boolean; autoRun: boolean; permissionMode: string; maxRunUsd: number; maxRunsPerHour: number
}
export type Holder = { machine: string; branch: string; kind: 'coordinator' | 'manual' }
export type Machine = {
  name: string; platform: string; url: string; online: boolean; seenAt: number
  projects: { name: string; repo: string; run: string; note: string; waiting: number; localOnly: boolean }[]
}
export type Lease = Holder & { id: string; repo: string; note: string; since: number; expiresAt: number }
export type Fleet = { machine: string; role: 'hub' | 'joined'; hub: string | null; error: string; machines: Machine[]; leases: Lease[]; links: { name: string; url: string }[] }
export type RunnerInfo = {
  heldBy: Holder | null; blocked: string
  enabled: boolean; running: boolean; elsewhere: boolean; pid: number | null; since: string | null; lastExit: number | string | null
  lastEnd: string | null; authError: boolean; lastError: string; tail: string; runsLastHour: number; nextAllowed: string | null
}
export type Processing = { key: string; title: string; reply: string; at: string }
export type Coordinator = {
  state: string; updated: string; note?: string; current?: { phase: string; task: number | null; worker: string }[]
} | null
export type InboxItem = {
  key: string; needsYou: boolean; title: string; detail?: string; command?: string
  type: 'question' | 'approval' | 'blocked' | 'close' | 'waiting' | 'paused' | 'manual' | 'offline' | 'runner'
  qid?: string; kind?: string; phase?: string; task?: number
}
export type EpicRequest = { id: string; file: string; title: string; status: string; kind: string; at: string; phase: string; reason: string; body: string }
export type PendingFile = { token: string; name: string; repo: string; repoName: string; project: string | null; hasPlan: boolean; size: number; preview: string }
export type QueueItem = { id: string; title: string; text: string; asked: string | null }
export type EpicQueue = { max: number; open: number; slotFree: boolean; nextId: string | null; items: QueueItem[] }
export type OpenCheck = { phase: string; n: string; title: string; index: number; text: string }
export type ProjectState = {
  inbox: InboxItem[]; processing: Processing[]; requests: EpicRequest[]; queue: EpicQueue; runner: RunnerInfo | null; checks: OpenCheck[]; protocol: string
  repo: string; hasPlan: boolean; project: string
  plan: { title: string; goal: string; commits: string; phases: unknown[] } | null
  phases: Phase[]; prd: string; questions: Question[]; backlog: string[]; settings: Settings; coordinator: Coordinator
}
export type RunState = 'running' | 'waiting' | 'paused' | 'manual' | 'idle' | 'complete' | 'no-plan' | 'done'
export type ProjectSummary = {
  id: string; name: string; path: string; persisted: boolean; title: string; run: RunState
  wired: boolean; mode: string; paused: boolean; tasksDone: number; tasksTotal: number
  epicsClosed: number; epicsTotal: number; epicsRunning: number; waiting: number; queued: number; queueNext: string; checkedAt: string | null; drafts: number
  current: { phase: string; task: number | null; worker: string }[]; note: string; updated: string | null
  localOnly: boolean; heldBy: Holder | null
}
export type FileEntry = { path: string; name: string; size: number; mtime: number }

let currentProject = ''
export const setCurrentProject = (id: string) => { currentProject = id }

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const scoped = url.startsWith('/api/projects') ? url : url + (url.includes('?') ? '&' : '?') + 'project=' + encodeURIComponent(currentProject)
  const r = await fetch(scoped, {
    method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  })
  const j = await r.json().catch(() => ({}))
  if (r.status === 401 && !url.startsWith('/api/login')) window.dispatchEvent(new Event('fm-unauth'))
  if (!r.ok) throw new Error((j as { error?: string }).error || r.statusText)
  return j as T
}
export const fileUrl = (p: string) => `/api/file?project=${encodeURIComponent(currentProject)}&path=${encodeURIComponent(p)}`
