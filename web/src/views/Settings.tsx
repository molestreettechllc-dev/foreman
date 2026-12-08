import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { api, type Settings as S } from '@/lib/api'
import { useApp } from '@/lib/store'
import { PageHeader, Section } from '@/components/bits'
import { ClaudeAccess } from '@/components/ClaudeAccess'
import { RemoteBoxes } from '@/components/RemoteBoxes'
import { Button } from '@/components/ui/button'
import { PipelineEditor } from '@/components/PipelineEditor'
import { DEFAULT_PIPELINE } from '@/lib/pipeline'

const MODELS = ['opus', 'sonnet', 'haiku', 'fable', 'inherit']
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const PERMISSIONS: [string, string][] = [
  ['auto', 'Auto: a classifier approves routine actions and blocks risky ones (default)'],
  ['acceptEdits', 'Accept edits: file edits are allowed, other actions are denied'],
  ['dontAsk', 'Deny anything not already allowed in your settings'],
  ['bypassPermissions', 'Bypass: no checks at all. Only for a repo you fully trust'],
]
const ROLES: [string, string][] = [
  ['coordinator', 'Reads the PRD, drafts phases, builds the task graph, dispatches workers.'],
  ['coder', 'Implements one task in a fresh context.'],
  ['reviewer', 'Tries to prove a finished task wrong.'],
  ['retriever', 'Reads large files, other repos or the web and answers one question.'],
]

function Pick({ value, options, onChange, label }: { value: string; options: string[]; onChange: (v: string) => void; label: string }) {
  return (
    <Select value={value} onValueChange={v => v && onChange(String(v))}>
      <SelectTrigger className="w-32" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
    </Select>
  )
}

export function Settings() {
  const { state, act } = useApp()
  if (!state) return null
  const s = state.settings
  const save = (patch: Partial<S>) => act(() => api('PUT', '/api/settings', patch), 'Saved')
  return (
    <>
      <PageHeader title="Settings" sub="Saved in docs/plan/foreman-ui.json in this project. The coordinator re-reads it before every step." />
      <Section title="Pipeline">
        <RadioGroup value={s.mode} onValueChange={v => save({ mode: v as S['mode'], paused: false })} className="gap-3">
          <div className="flex items-start gap-3"><RadioGroupItem value="auto" id="m-auto" className="mt-0.5" />
            <Label htmlFor="m-auto" className="flex flex-col items-start gap-0.5"><span>Auto <span className="font-normal text-muted-foreground">(default)</span></span><span className="font-normal text-muted-foreground">The coordinator runs /foreman:next itself and stops only for Inbox items.</span></Label></div>
          <div className="flex items-start gap-3"><RadioGroupItem value="manual" id="m-manual" className="mt-0.5" />
            <Label htmlFor="m-manual" className="flex flex-col items-start gap-0.5"><span>Manual</span><span className="font-normal text-muted-foreground">You run each /foreman:next.</span></Label></div>
        </RadioGroup>
        <div className="mt-5 space-y-4">
          <label className="flex items-center justify-between gap-6 text-sm"><span>Paused<span className="block text-muted-foreground">Finish the running worker, then stop.</span></span><Switch checked={s.paused} onCheckedChange={v => save({ paused: v })} /></label>
          <label className="flex items-center justify-between gap-6 text-sm"><span>Only on this machine<span className="block text-muted-foreground">For work tied to one computer, such as testing on its own hardware. It never waits for the hub and takes no lock.</span></span><Switch checked={!!s.localOnly} onCheckedChange={v => save({ localOnly: v })} /></label>
          <label className="flex items-center justify-between gap-6 text-sm"><span>Coordinator approves its own plans<span className="block text-muted-foreground">Off: each new phase waits for you in Plan approval.</span></span><Switch checked={s.autoApprovePlans} onCheckedChange={v => save({ autoApprovePlans: v })} /></label>
        </div>
      </Section>
      <Separator className="my-8" />
      <Section title="Claude access"><ClaudeAccess /></Section>
      <Separator className="my-8" />
      <Section title="Remote box (SSH)"><RemoteBoxes /></Section>
      <Separator className="my-8" />
      <Section title="Merging to main">
        <p className="mb-4 text-sm text-muted-foreground">Never automatic. When an epic closes, its row shows a <strong>Merge to main</strong> button, and the merge happens only when you click it. Coordinators never merge or push the default branch.</p>
        <div className="flex items-center justify-between gap-6 text-sm">
          <Label className="flex-col items-start gap-0.5"><span>Default method</span><span className="font-normal text-muted-foreground">You can change it in the confirm dialog.</span></Label>
          <Select value={s.mergeMethod} onValueChange={v => v && save({ mergeMethod: String(v) as S['mergeMethod'] })}>
            <SelectTrigger className="w-44" aria-label="Merge method"><SelectValue>{{ merge: 'Merge commit', squash: 'Squash', rebase: 'Rebase' }[s.mergeMethod]}</SelectValue></SelectTrigger>
            <SelectContent><SelectItem value="merge">Merge commit</SelectItem><SelectItem value="squash">Squash</SelectItem><SelectItem value="rebase">Rebase</SelectItem></SelectContent>
          </Select>
        </div>
        <label className="mt-4 flex items-center justify-between gap-6 text-sm"><span>Delete the branch after merging</span><Switch checked={s.deleteBranchOnMerge} onCheckedChange={v => save({ deleteBranchOnMerge: v })} /></label>
      </Section>
      <Separator className="my-8" />
      <Section title="Coordinator">
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-6 text-sm">
            <span>Run a coordinator automatically<span className="block text-muted-foreground">On for every project by default. It starts when there is work or a reply for it, and stops when it is only waiting on you.</span></span>
            <Switch checked={s.autoRun !== false} onCheckedChange={v => save({ autoRun: v })} />
          </label>
          {state.runner?.heldBy && <p className="text-sm text-attn">{state.runner.heldBy.machine} holds this repository, so no coordinator starts here.</p>}
          {state.runner?.blocked && !state.runner.heldBy && <p className="text-sm text-attn">{state.runner.blocked}</p>}
          {state.runner && (
            <div className="flex items-center justify-between gap-4 rounded-lg border px-4 py-3 text-sm">
              <span>
                {state.runner.running ? <>Running since {new Date(state.runner.since!).toLocaleTimeString()} <span className="text-muted-foreground">(pid {state.runner.pid}{state.runner.elsewhere ? ', started by another server or before a restart' : ''})</span></>
                  : state.runner.lastEnd ? <>Last run ended {new Date(state.runner.lastEnd).toLocaleTimeString()} <span className="text-muted-foreground">(exit {String(state.runner.lastExit)})</span></> : 'Has not run yet'}
                <span className="block text-xs text-muted-foreground">{state.runner.runsLastHour} run(s) in the last hour</span>
              </span>
              {state.runner.running
                ? <Button size="sm" variant="outline" onClick={() => act(() => api('POST', '/api/runner/stop'), 'Stopping')}>Stop</Button>
                : <Button size="sm" variant="outline" onClick={() => act(() => api('POST', '/api/runner/start'), 'Coordinator started')}>Run now</Button>}
            </div>
          )}
          <div className="flex items-center justify-between gap-6 text-sm">
            <Label className="flex-col items-start gap-0.5"><span>Permissions</span><span className="font-normal text-muted-foreground">How an unattended coordinator may act. Your choice, so it is never raised for you.</span></Label>
            <Select value={s.permissionMode} onValueChange={v => v && save({ permissionMode: String(v) })}>
              <SelectTrigger className="w-44" aria-label="Permission mode"><SelectValue /></SelectTrigger>
              <SelectContent>{PERMISSIONS.map(([v, d]) => <SelectItem key={v} value={v} title={d}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">{PERMISSIONS.find(p => p[0] === s.permissionMode)?.[1]}</p>
          <div className="flex gap-6">
            <Label className="flex-1 flex-col items-start gap-1 text-sm"><span>Spend cap per run (USD)</span>
              <Input key={'u' + s.maxRunUsd} className="w-28" inputMode="decimal" defaultValue={s.maxRunUsd} onBlur={e => { const n = parseFloat(e.target.value); if (n > 0 && n <= 200 && n !== s.maxRunUsd) save({ maxRunUsd: n }) }} /></Label>
            <Label className="flex-1 flex-col items-start gap-1 text-sm"><span>Runs per hour, at most</span>
              <Input key={'h' + s.maxRunsPerHour} className="w-28" inputMode="numeric" defaultValue={s.maxRunsPerHour} onBlur={e => { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= 120 && n !== s.maxRunsPerHour) save({ maxRunsPerHour: n }) }} /></Label>
          </div>
        </div>
      </Section>
      <Separator className="my-8" />
      <Section title="Models">
        <div className="divide-y rounded-lg border">
          {ROLES.map(([role, desc]) => (
            <div key={role} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-full sm:basis-0"><div className="text-sm font-medium capitalize">{role}</div><div className="text-xs text-muted-foreground">{desc}</div></div>
              <Pick label={`${role} model`} value={s.models[role] ?? 'inherit'} options={MODELS} onChange={v => save({ models: { [role]: v } as S['models'] })} />
              <Pick label={`${role} effort`} value={s.effort[role] ?? 'medium'} options={EFFORTS} onChange={v => save({ effort: { [role]: v } as S['effort'] })} />
            </div>
          ))}
        </div>
      </Section>
      <Separator className="my-8" />
      <Section title="Worker pipeline">
        <PipelineEditor key={JSON.stringify(s.pipeline ?? DEFAULT_PIPELINE)} saved={s.pipeline ?? DEFAULT_PIPELINE} onSave={p => save({ pipeline: p })} />
      </Section>
      <Separator className="my-8" />
      <Section title="Parallelism">
        <div className="flex items-center justify-between gap-6 text-sm">
          <Label htmlFor="maxp" className="flex-col items-start gap-0.5"><span>Workers at once</span><span className="font-normal text-muted-foreground">Across all running epics in this project.</span></Label>
          <Input id="maxp" key={s.maxParallel} className="w-20" inputMode="numeric" defaultValue={s.maxParallel}
            onBlur={e => { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= 32 && n !== s.maxParallel) save({ maxParallel: n }) }} />
        </div>
        <div className="mt-5 flex items-center justify-between gap-6 text-sm">
          <Label htmlFor="maxe" className="flex-col items-start gap-0.5"><span>Epics at once</span><span className="font-normal text-muted-foreground">Backlog epics are planned only while fewer than this many epics are open.</span></Label>
          <Input id="maxe" key={'e' + s.maxParallelEpics} className="w-20" inputMode="numeric" defaultValue={s.maxParallelEpics}
            onBlur={e => { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= 12 && n !== s.maxParallelEpics) save({ maxParallelEpics: n }) }} />
        </div>
        <div className="mt-5 space-y-2">
          <div className="text-sm">Running epics</div>
          {state.phases.filter(p => !p.closed && p.status !== 'not drafted').map(p => (
            <label key={p.file} className="flex items-center gap-2 text-sm">
              <Checkbox checked={s.runningEpics.includes(p.file)} disabled={p.status !== 'approved'}
                onCheckedChange={on => save({ runningEpics: on ? [...s.runningEpics, p.file] : s.runningEpics.filter(f => f !== p.file) })} />
              {p.n} · {p.title}{p.status !== 'approved' && <span className="text-muted-foreground">(approve first)</span>}
            </label>
          ))}
          {!state.phases.some(p => !p.closed && p.status !== 'not drafted') && <p className="text-sm text-muted-foreground">No open epics.</p>}
        </div>
      </Section>
    </>
  )
}
