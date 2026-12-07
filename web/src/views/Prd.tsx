import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import { useApp } from '@/lib/store'
import { PageHeader, Prose } from '@/components/bits'

export function Prd() {
  const { state, act } = useApp()
  const [text, setText] = useState<string | null>(null)
  const saved = state?.prd ?? ''
  useEffect(() => { setText(null) }, [state?.project])
  const value = text ?? saved
  const dirty = text !== null && text !== saved
  return (
    <>
      <PageHeader title="Product requirements" sub="The coordinator reads this when you run /foreman:plan, then drafts epics and a task graph for you to approve."
        actions={<Button disabled={!dirty} onClick={() => act(async () => { await api('PUT', '/api/prd', { text: value }); setText(null) }, 'PRD saved')}>Save</Button>} />
      <Tabs defaultValue="edit">
        <TabsList variant="line"><TabsTrigger value="edit">Write</TabsTrigger><TabsTrigger value="preview">Preview</TabsTrigger></TabsList>
        <TabsContent value="edit" className="pt-4">
          <Textarea className="min-h-[55vh] font-mono text-[13px] leading-relaxed" value={value} onChange={e => setText(e.target.value)} aria-label="PRD"
            placeholder={'# Product name\n\n## Problem\n## Users\n## Requirements\n## Out of scope\n## Success metrics'} />
        </TabsContent>
        <TabsContent value="preview" className="pt-4">{value ? <Prose text={value} /> : <p className="text-sm text-muted-foreground">Nothing written yet.</p>}</TabsContent>
      </Tabs>
    </>
  )
}
