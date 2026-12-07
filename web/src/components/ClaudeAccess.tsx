import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/api'

type View = { provider: string; fallback: string; models: Record<string, Record<string, string>>; configured: Record<string, boolean>; providers: Record<string, string> }
const KEYED = ['openrouter', 'deepseek', 'anthropic'] as const

/** Login first. An API key provider can be the primary, or the fallback when the login fails or hits a limit. */
export function ClaudeAccess() {
  const [v, setV] = useState<View | null>(null)
  const [keyFor, setKeyFor] = useState<string | null>(null)
  const [key, setKey] = useState('')
  const load = useCallback(() => api<View>('GET', '/api/credentials').then(setV), [])
  useEffect(() => { load().catch(e => toast.error(e.message)) }, [load])
  const put = async (patch: object, ok = 'Saved') => { try { setV(await api<View>('PUT', '/api/credentials', patch)); toast.success(ok) } catch (e) { toast.error((e as Error).message) } }
  if (!v) return null
  const label = (k: string) => v.providers[k]
  const options = (withLogin: boolean) => [...(withLogin ? ['login'] : ['none']), ...KEYED.filter(k => v.configured[k])]
  const uses = v.provider !== 'login' ? v.provider : v.fallback !== 'none' ? v.fallback : null
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">Applies to every project on this machine. Your Claude login is used first. To keep working when it is signed out or out of usage, add a key for OpenRouter, DeepSeek or an Anthropic API key. Keys are kept in a private file on this machine and are never shown again.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Label className="flex-col items-start gap-1.5 text-sm"><span>Primary</span>
          <Select value={v.provider} onValueChange={p => p && put({ provider: String(p) })}>
            <SelectTrigger className="w-full" aria-label="Primary provider"><SelectValue>{label(v.provider)}</SelectValue></SelectTrigger>
            <SelectContent>{options(true).map(k => <SelectItem key={k} value={k}>{label(k)}{k === 'login' ? ' (default)' : ''}</SelectItem>)}</SelectContent>
          </Select></Label>
        <Label className="flex-col items-start gap-1.5 text-sm"><span>Fallback</span>
          <Select value={v.fallback} onValueChange={p => p && put({ fallback: String(p) })}>
            <SelectTrigger className="w-full" aria-label="Fallback provider"><SelectValue>{v.fallback === 'none' ? 'None' : label(v.fallback)}</SelectValue></SelectTrigger>
            <SelectContent>{options(false).map(k => <SelectItem key={k} value={k}>{k === 'none' ? 'None' : label(k)}</SelectItem>)}</SelectContent>
          </Select></Label>
      </div>
      <div className="divide-y rounded-lg border">
        {KEYED.map(k => (
          <div key={k} className="px-4 py-3 text-sm">
            <div className="flex items-center gap-3">
              <span className="flex-1 font-medium">{label(k)}</span>
              {v.configured[k] && keyFor !== k ? (
                <>
                  <span className="flex items-center gap-1 text-xs text-ok"><Check className="size-3.5" />Key saved</span>
                  <Button size="xs" variant="ghost" onClick={() => { setKeyFor(k); setKey('') }}>Replace</Button>
                  <Button size="xs" variant="ghost" onClick={() => put({ removeKey: k }, 'Key removed')}>Remove</Button>
                </>
              ) : keyFor === k ? (
                <>
                  <Input type="password" autoFocus autoComplete="off" className="h-7 w-64" value={key} onChange={e => setKey(e.target.value)} placeholder="Paste the API key" aria-label={`${label(k)} API key`} />
                  <Button size="xs" disabled={key.trim().length < 8} onClick={async () => { await put({ key: { name: k, value: key } }, 'Key saved'); setKeyFor(null); setKey('') }}>Save</Button>
                  <Button size="xs" variant="ghost" onClick={() => setKeyFor(null)}>Cancel</Button>
                </>
              ) : <Button size="xs" variant="outline" onClick={() => { setKeyFor(k); setKey('') }}>Add key</Button>}
            </div>
            {v.configured[k] && (k === 'openrouter' || k === 'deepseek') && (
              <div className="mt-2 flex flex-wrap gap-2">
                {(['opus', 'sonnet', 'haiku'] as const).map(m => (
                  <Input key={m + (v.models[k]?.[m] ?? '')} className="h-7 w-44 text-xs" defaultValue={v.models[k]?.[m] ?? ''} placeholder={`${m} model${k === 'deepseek' ? ' (deepseek-chat)' : ''}`} aria-label={`${label(k)} ${m} model`}
                    onBlur={e => { if ((v.models[k]?.[m] ?? '') !== e.target.value.trim()) put({ models: { [k]: { ...v.models[k], [m]: e.target.value } } }) }} />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {uses && <p className="text-xs text-attn">Runs can use {label(uses)}. Models that are not Claude can behave differently with tools, and the endpoints follow each provider's published setup but are untested here. Try it on a small epic first.</p>}
    </div>
  )
}
