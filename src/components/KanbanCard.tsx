import { memo } from 'react'
import { useDraggable } from '@dnd-kit/core'
import { format } from 'date-fns'
import { AlertCircle, Clock, ListChecks } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Task } from '../types'
import { isOverdue } from '../lib/taskLogic'
import { getPriorityMeta } from '../lib/priority'
import { useData } from '../context/DataContext'

interface CardBodyProps {
  task: Task
  isOverlay?: boolean
}

export function KanbanCardContent({ task, isOverlay = false }: CardBodyProps) {
  const { t } = useTranslation()
  const { labels } = useData()
  const overdue = isOverdue(task)
  const done = task.status === 'done'
  const priorityInfo = getPriorityMeta(task.priority)
  const hasHeaderBadges = Boolean(task.code || task.category || priorityInfo)

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border bg-[var(--bg-surface)] p-3.5 select-none ${
        isOverlay
          ? 'border-[var(--accent)] shadow-[var(--shadow-lg)] ring-2 ring-[var(--accent)]/35 scale-[1.02] rotate-[0.75deg] cursor-grabbing'
          : 'border-[var(--border)] transition-[border-color,box-shadow] duration-150 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-sm)]'
      }`}
    >
      {hasHeaderBadges && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {task.code && (
            <span className="max-w-full truncate rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono-data text-[10px] font-semibold tracking-tight text-[var(--ink)]">
              {task.code}
            </span>
          )}
          {task.category && (
            <span className="max-w-full truncate rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
              {task.category}
            </span>
          )}
          {priorityInfo && (
            <span
              className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-mono-data text-[10px] font-semibold ${priorityInfo.badgeCls}`}
            >
              {priorityInfo.code}
            </span>
          )}
        </div>
      )}

      <div
        className={`break-words [overflow-wrap:anywhere] text-sm font-medium leading-snug ${
          done ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink)]'
        }`}
      >
        {task.title}
      </div>

      {task.description && (
        <p className="mt-1.5 line-clamp-2 break-words [overflow-wrap:anywhere] text-xs leading-relaxed text-[var(--ink-secondary)]">
          {task.description}
        </p>
      )}

      {task.definitionOfDone && (
        <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--bg-canvas)]/70 px-2.5 py-1.5">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            <ListChecks size={11} className="shrink-0 text-[var(--success)]" aria-hidden />
            <span>{t('task.dodShort')}</span>
          </div>
          <p className="mt-0.5 line-clamp-2 break-words [overflow-wrap:anywhere] text-[11px] leading-relaxed text-[var(--ink-secondary)]">
            {task.definitionOfDone}
          </p>
        </div>
      )}

      {(task.dueAt || task.labelIds.length > 0) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
          {task.dueAt && (
            <span
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono-data font-medium ${
                overdue
                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
              }`}
            >
              {overdue ? <AlertCircle size={10} aria-hidden /> : <Clock size={10} aria-hidden />}
              {format(task.dueAt, 'MMM d')}
            </span>
          )}
          {task.labelIds.map(id => {
            const l = labels.find(x => x.id === id)
            return (
              l && (
                <span key={id} className="max-w-full truncate font-mono-data font-medium" style={{ color: l.color }}>
                  #{l.name}
                </span>
              )
            )
          })}
        </div>
      )}
    </div>
  )
}

const KanbanCard = memo(function KanbanCard({
  task,
  onOpen,
}: {
  task: Task
  onOpen: (t: Task) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  })

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(task)}
      className={`touch-none cursor-grab active:cursor-grabbing rounded-xl ${
        isDragging ? 'opacity-30' : 'opacity-100'
      }`}
    >
      <KanbanCardContent task={task} />
    </div>
  )
})

export default KanbanCard
