import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Shell } from '@/components/Shell'
import { AppProvider, useApp } from '@/lib/store'
import { Overview } from '@/views/Overview'
import { Epic } from '@/views/Epic'
import { Inbox } from '@/views/Inbox'
import { Approvals } from '@/views/Approvals'
import { Prd } from '@/views/Prd'
import { Backlog } from '@/views/Backlog'
import { Settings } from '@/views/Settings'
import { Doc } from '@/views/Doc'
import { Projects } from '@/views/Projects'
import { Machines } from '@/views/Machines'
import { Empty } from '@/components/bits'
import { NewEpic } from '@/components/NewEpic'
import { UseFile } from '@/components/UseFile'
import { Login } from '@/components/Login'
import { useEffect, useState } from 'react'

function Page() {
  const { active, projects, loading } = useApp()
  const [kind, ...rest] = active.split(':'), key = rest.join(':')
  if (!loading && !projects.length && key !== 'projects' && key !== 'fleet') return <Projects />
  if (kind === 'epic') return <Epic file={key} />
  if (kind === 'doc') return <Doc path={key} />
  switch (key) {
    case 'overview': return <Overview />
    case 'inbox': return <Inbox />
    case 'approvals': return <Approvals />
    case 'prd': return <Prd />
    case 'backlog': return <Backlog />
    case 'settings': return <Settings />
    case 'projects': return <Projects />
    case 'fleet': return <Machines />
    default: return <Empty>Unknown page.</Empty>
  }
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const [authed, setAuthed] = useState<boolean | null>(null)
  const check = () => fetch('/api/auth').then(r => r.json()).then(a => setAuthed(!a.required || a.authed)).catch(() => setAuthed(true))
  useEffect(() => { check(); const f = () => setAuthed(false); window.addEventListener('fm-unauth', f); return () => window.removeEventListener('fm-unauth', f) }, [])
  if (authed === null) return null
  if (!authed) return <Login onDone={() => setAuthed(true)} />
  return <>{children}</>
}

export default function App() {
  return (
    <TooltipProvider>
      <AuthGate><AppProvider><Shell><Page /></Shell><NewEpic /><UseFile /></AppProvider></AuthGate>
      <Toaster position="bottom-right" />
    </TooltipProvider>
  )
}
