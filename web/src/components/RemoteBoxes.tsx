import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'

type Host = { id: string; name: string; target: string }
type Check = { key: string; label: string; ok: boolean; detail: string; fix?: string }
type Result = { ok: boolean; reachable: boolean; error?: string; checks: Check[] }

/** Boxes you can reach over SSH, such as a DigitalOcean droplet. For now they are registered and checked. */
export function RemoteBoxes() {
  const [hosts, setHosts] = useState<Host[]>([])
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [results, setResults] = useState<Record<string, Result | 'testing'>>({})
  const load = useCallback(() => api<{ hosts: Host[] }>('GET', '/api/hosts').then(r => setHosts(r.hosts)), [])
  useEffect(() => { load().catch(() => {}) }, [load])
  const add = async () => { try { const r = await api<{ hosts: Host[] }>('POST', '/api/hosts', { name, target }); setHosts(r.hosts); setName(''); setTarget('') } catch (e) { toast.error((e as Error).message) } }
  const test = async (id: string) => { setResults(r => ({ ...r, [id]: 'testing' })); try { const res = await api<Result>('POST', `/api/hosts/${id}/test`); setResults(r => ({ ...r, [id]: res })) } catch (e) { toast.error((e as Error).message); setResults(r => { const c = { ...r }; delete c[id]; return c }) } }
  const remove = async (id: string) => { const r = await api<{ hosts: Host[] }>('DELETE', `/api/hosts/${id}`); setHosts(r.hosts) }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Add a machine you can SSH into, such as a DigitalOcean droplet, and check it is ready to run coordinators: Node, git, GitHub CLI, Claude Code and their sign-ins. Uses your normal SSH keys. Running a project on the box is the next step. For now a box is registered and verified.</p>
      {hosts.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {hosts.map(h => {
            const r = results[h.id]
            return (
              <li key={h.id} className="px-4 py-3 text-sm">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1"><span className="font-medium">{h.name}</span> <code className="text-xs text-muted-foreground">{h.target}</code></span>
                  <Button size="sm" variant="outline" disabled={r === 'testing'} onClick={() => test(h.id)}>{r === 'testing' ? 'Checking…' : 'Check readiness'}</Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Remove ${h.name}`} onClick={() => remove(h.id)}><X /></Button>
                </div>
                {r && r !== 'testing' && (
                  r.reachable ? (
                    <ul className="mt-3 space-y-1.5">
                      {r.checks.map(c => (
                        <li key={c.key} className="flex gap-2 text-xs">
                          {c.ok ? <Check className="mt-0.5 size-3.5 shrink-0 text-ok" /> : <X className="mt-0.5 size-3.5 shrink-0 text-bad" />}
                          <span className="w-28 shrink-0">{c.label}</span>
                          <span className="min-w-0 text-muted-foreground">{c.detail}{!c.ok && c.fix ? <span className="block text-foreground">{c.fix}</span> : null}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-xs text-bad">{r.error}</p>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (name.trim() && target.trim()) add() }}>
        <Input value={name} onChange={e => setName(e.target.value)} placeholder="Name, e.g. My droplet" aria-label="Box name" className="w-48" />
        <Input value={target} onChange={e => setTarget(e.target.value)} placeholder="user@host or an SSH alias" aria-label="SSH target" className="font-mono text-[13px]" />
        <Button type="submit" variant="outline" disabled={!name.trim() || !target.trim()}>Add box</Button>
      </form>
    </div>
  )
}
