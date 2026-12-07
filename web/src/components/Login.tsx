import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

export function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw }) })
    setBusy(false)
    if (r.ok) onDone(); else setErr(((await r.json().catch(() => ({}))) as { error?: string }).error || 'Could not sign in')
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <form onSubmit={submit} className="w-full max-w-sm">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><span className="text-ok">◆</span> Foreman</CardTitle>
            <CardDescription>Sign in to answer your Inbox and start epics.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Input type="password" autoFocus autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} placeholder="Password" aria-label="Password" />
            {err && <p role="alert" className="text-sm text-bad">{err}</p>}
          </CardContent>
          <CardFooter><Button type="submit" className="w-full" disabled={!pw || busy}>Sign in</Button></CardFooter>
        </Card>
      </form>
    </div>
  )
}
