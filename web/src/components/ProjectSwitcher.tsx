import { useState } from 'react'
import { ChevronsUpDown, Check, LayoutGrid } from 'lucide-react'
import { PopoverTrigger, Popover, PopoverContent } from '@/components/ui/popover'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command'
import { cn } from '@/lib/utils'
import { useApp } from '@/lib/store'
import { RunDot, RUN_LABEL } from './bits'

export function ProjectSwitcher() {
  const { projects, project, switchProject, openTab } = useApp()
  const [open, setOpen] = useState(false)
  const waiting = projects.reduce((n, p) => n + (p.id === project?.id ? 0 : p.waiting), 0)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="flex h-11 w-full items-center gap-2 rounded-lg border bg-background px-3 text-left text-sm shadow-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
        {project && <RunDot run={project.run} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium leading-tight">{project?.name ?? 'No project'}</span>
          <span className="block truncate text-xs leading-tight text-muted-foreground">{project ? RUN_LABEL[project.run] : 'Add one to start'}</span>
        </span>
        {waiting > 0 && <span className="rounded-full bg-attn/15 px-1.5 text-xs font-medium text-attn" title="Waiting on you in other projects">{waiting}</span>}
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command>
          <CommandInput placeholder="Find a project…" />
          <CommandList>
            <CommandEmpty>No project found.</CommandEmpty>
            {projects.map(p => (
              <CommandItem key={p.id} value={p.name} onSelect={() => { switchProject(p.id); setOpen(false) }} className="gap-2 py-2">
                <RunDot run={p.run} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{p.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{RUN_LABEL[p.run]} · {p.tasksDone}/{p.tasksTotal} tasks</span>
                </span>
                {p.waiting > 0 && <span className="rounded-full bg-attn/15 px-1.5 text-xs font-medium text-attn">{p.waiting}</span>}
                <Check className={cn('size-4', p.id === project?.id ? 'opacity-100' : 'opacity-0')} />
              </CommandItem>
            ))}
          </CommandList>
          <CommandSeparator />
          <button
            className="flex w-full items-center gap-2 px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => { openTab('view:projects'); setOpen(false) }}
          >
            <LayoutGrid className="size-4" /> All projects, add or pause
          </button>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
