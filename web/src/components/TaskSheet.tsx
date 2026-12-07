import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { Task } from '@/lib/api'
import { useApp } from '@/lib/store'
import { StateBadge, WorkerChain } from './Dag'

export function TaskSheet({ task, onClose }: { task: Task | undefined; onClose: () => void }) {
  const { state } = useApp()
  return (
    <Sheet open={!!task} onOpenChange={o => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {task && (
          <>
            <SheetHeader>
              <div className="flex items-center gap-2"><StateBadge state={task.state} /><span className="text-xs text-muted-foreground">Task {task.n}</span></div>
              <SheetTitle className="text-base">{task.short}</SheetTitle>
              <SheetDescription>{task.doneWhen ? `Done when ${task.doneWhen}` : 'No acceptance check written.'}</SheetDescription>
            </SheetHeader>
            <div className="space-y-6 px-4 pb-6 text-sm">
              {task.title.length > task.short.length + 1 && <p className="text-muted-foreground">{task.title.slice(task.short.length).replace(/^\.\s*/, '')}</p>}
              <div>
                <h3 className="mb-2 text-xs font-medium text-muted-foreground">Workers</h3>
                <WorkerChain task={task} models={state?.settings.models ?? {}} />
              </div>
              <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-3">
                <dt className="text-muted-foreground">Blocked by</dt>
                <dd>{task.deps.length ? task.deps.map(d => `#${d}`).join(', ') : 'Nothing'}{!task.explicitDeps && <span className="text-muted-foreground"> (inferred)</span>}</dd>
                <dt className="text-muted-foreground">Files</dt>
                <dd className="flex flex-wrap gap-1">{task.files.length ? task.files.map(f => <code key={f} className="rounded bg-muted px-1.5 py-0.5 text-xs">{f}</code>) : '—'}</dd>
                {Object.entries(task.log).map(([k, v]) => (<div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>))}
              </dl>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
