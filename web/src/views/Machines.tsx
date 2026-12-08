import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { api, type Fleet } from '@/lib/api'
import { useApp } from '@/lib/store'
import { Empty, PageHeader, RUN_LABEL, RunDot, Section, ago } from '@/components/bits'
import type { RunState } from '@/lib/api'

const PLATFORM: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }

export function Machines() {
  const { projects, act } = useApp()
  const [fleet, setFleet] = useState<Fleet | null>(null)
  const [error, setError] = useState('')
  // The project list is refreshed on every live change, so following it keeps this page current too.
  const load = () => api<Fleet>('GET', '/api/fleet').then(f => { setFleet(f); setError('') }, e => setError(e.message))
  useEffect(() => { load() }, [projects])
  if (error) return <Empty>{error}</Empty>
  if (!fleet) return null
  const hub = fleet.role === 'hub'
  const drop = (url: string, done: string) => act(async () => { await api('DELETE', url); await load() }, done)
  return (
    <>
      <PageHeader title="Machines" sub={hub
        ? `This server, ${fleet.machine}, is the hub. It decides which machine may work on a repository.`
        : `This server, ${fleet.machine}, is joined to ${fleet.hub}. Shared projects start only when the hub agrees.`}
        actions={!hub && fleet.hub ? <a className={buttonVariants({ variant: 'outline' })} href={fleet.hub} target="_blank" rel="noreferrer"><ExternalLink />Open the hub</a> : undefined} />
      {fleet.error && <p role="alert" className="mb-6 rounded-lg border border-bad/40 bg-bad/5 px-4 py-3 text-sm text-bad">Cannot reach the hub: {fleet.error}. Shared projects wait; local-only projects still run.</p>}

      {fleet.links.length > 0 && (
        <Section title="Tools">
          <div className="flex flex-wrap gap-2">
            {fleet.links.map(l => <a key={l.name} className={buttonVariants({ variant: 'outline', size: 'lg' })} href={l.url} target="_blank" rel="noreferrer"><ExternalLink />{l.name}</a>)}
          </div>
        </Section>
      )}

      <Section title="Who is working on what">
        {fleet.machines.length ? (
          <ul className="space-y-3">
            {fleet.machines.map(m => {
              const busy = m.projects.filter(p => p.run === 'running' || p.run === 'waiting' || p.waiting > 0)
              return (
                <li key={m.name} className="rounded-lg border px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <RunDot run={m.online ? 'done' : 'idle'} />
                    <span className="text-sm font-medium">{m.name}</span>
                    <span className="text-xs text-muted-foreground">{PLATFORM[m.platform] ?? m.platform} · {m.online ? 'online' : `last seen ${ago(new Date(m.seenAt).toISOString())}`} · {m.projects.length} project{m.projects.length === 1 ? '' : 's'}</span>
                    <span className="ml-auto flex gap-2">
                      {m.url && <a className={buttonVariants({ variant: 'outline', size: 'sm' })} href={m.url} target="_blank" rel="noreferrer"><ExternalLink />Open</a>}
                      {hub && !m.online && <Button size="sm" variant="ghost" onClick={() => drop(`/api/fleet/machines/${encodeURIComponent(m.name)}`, 'Machine forgotten')}>Forget</Button>}
                    </span>
                  </div>
                  {busy.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {busy.map(p => (
                        <li key={p.repo + p.name} className="flex items-start gap-2 text-sm">
                          <RunDot run={p.run as RunState} className="mt-1.5" />
                          <span className="min-w-0 break-words">{p.name}<span className="text-muted-foreground"> · {RUN_LABEL[p.run as RunState] ?? p.run}{p.localOnly ? ' · local only' : ''}{p.waiting ? ` · ${p.waiting} waiting on you` : ''}{p.note ? ` · ${p.note}` : ''}</span></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        ) : <Empty>No machines have reported yet.</Empty>}
      </Section>

      <Section title="Locks">
        {fleet.leases.length ? (
          <ul className="divide-y rounded-lg border">
            {fleet.leases.map(l => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block break-all font-medium">{l.repo}{l.branch !== '*' && <span className="text-muted-foreground"> · {l.branch}</span>}</span>
                  <span className="block text-xs text-muted-foreground">{l.machine} · {l.kind === 'manual' ? 'claimed by hand' : 'coordinator'} · since {ago(new Date(l.since).toISOString())}{l.note ? ` · ${l.note}` : ''}</span>
                </span>
                {hub && <Button size="sm" variant="outline" onClick={() => { if (window.confirm(`Release ${l.machine}'s lock on ${l.repo}? Only do this if nothing is working there.`)) drop(`/api/fleet/leases/${l.id}`, 'Released') }}>Release</Button>}
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing is locked.</Empty>}
      </Section>
    </>
  )
}
