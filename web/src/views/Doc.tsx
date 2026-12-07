import { useEffect, useState } from 'react'
import { api, fileUrl } from '@/lib/api'
import { Empty, Prose } from '@/components/bits'
import { Skeleton } from '@/components/ui/skeleton'
import { esc } from '@/lib/md'

export function Doc({ path }: { path: string }) {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const media = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'pdf'].includes(ext)
  useEffect(() => {
    setText(null); setErr('')
    if (!media) api<{ text: string }>('GET', '/api/file?path=' + encodeURIComponent(path)).then(r => setText(r.text)).catch(e => setErr(e.message))
  }, [path, media])
  const head = <p className="mb-5 font-mono text-xs text-muted-foreground">{path}</p>
  if (err) return <Empty>{err}</Empty>
  if (ext === 'pdf') return <>{head}<iframe title={path} src={fileUrl(path)} className="h-[78vh] w-full rounded-lg border" /></>
  if (media) return <>{head}<img src={fileUrl(path)} alt={path} className="max-w-full rounded-lg border" /></>
  if (text === null) return <Skeleton className="h-64 w-full" />
  if (ext === 'html') return <>{head}<iframe title={path} sandbox="" srcDoc={text} className="h-[78vh] w-full rounded-lg border bg-white" /></>
  if (ext === 'md') return <>{head}<Prose text={text} /></>
  return <>{head}<pre className="overflow-auto rounded-lg border bg-muted p-4 text-xs" dangerouslySetInnerHTML={{ __html: esc(text) }} /></>
}
