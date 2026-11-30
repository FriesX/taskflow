import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { format } from 'date-fns'
import { AlertCircle, Check, Clock, ListChecks } from 'lucide-react'
import type { Task } from '../types'
import { isOverdue, subtasksOf } from '../lib/taskLogic'
import { getPriorityMeta } from '../lib/priority'
import { toggleDone } from '../services/data'
import { useData } from '../context/DataContext'
import { useToast } from '../context/ToastContext'

export default function TaskItem({ task, onOpen }: { task: Task; onOpen: (t: Task) => void }) {
  const { t } = useTranslation()
  const { projects, labels, tasks } = useData()
  const { success } = useToast()
  const [justCompleted, setJustCompleted] = useState(false)

  const done = task.status === 'done'
  const overdue = isOverdue(task)
  const project = projects.find(p => p.id === task.projectId)
  const priorityInfo = getPriorityMeta(task.priority)
  const subs = subtasksOf(tasks, task.id)
  const subsDone = subs.filter(s => s.status === 'done').length

  const handleToggle = async () => {
    const nextDone = !done
    if (nextDone) {
      setJustCompleted(true)
      success(task.title, t('task.completed'))
      setTimeout(() => setJustCompleted(false), 900)
    }
    await toggleDone(task)
  }

  return (
    <li
      className={`group flex min-w-0 items-start gap-3 overflow-hidden rounded-xl border px-4 py-3.5 transition-all duration-200 ${
        justCompleted
          ? 'border-[var(--success)] bg-[var(--success-soft)]'
          : done
          ? 'border-[var(--border)] bg-[var(--bg-subtle)]/60 opacity-70'
          : 'border-[var(--border)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:-translate-y-[1px]'
      }`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={task.title}
        onClick={handleToggle}
        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-[1.75px] transition-all cursor-pointer active:scale-90 ${
          done
            ? 'border-[var(--success)] bg-[var(--success)] text-white animate-check-pop'
            : `${priorityInfo?.ringCls || 'border-[var(--border-strong)]'} hover:border-[var(--accent)]`
        }`}
      >
        {done && <Check size={12} strokeWidth={3} aria-hidden />}
      </button>

      <button
        type="button"
        onClick={() => onOpen(task)}
        className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
      >
        {(task.code || task.category || priorityInfo) && (
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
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
          className={`line-clamp-2 break-words [overflow-wrap:anywhere] text-sm font-medium leading-snug transition-colors ${
            done
              ? 'line-through text-[var(--ink-muted)]'
              : 'text-[var(--ink)] group-hover:text-[var(--accent)]'
          }`}
        >
          {task.title}
        </div>

        {task.definitionOfDone && (
          <div className="mt-1 flex items-start gap-1.5 text-xs text-[var(--ink-secondary)]">
            <ListChecks size={13} className="mt-0.5 shrink-0 text-[var(--success)]" aria-hidden />
            <span className="line-clamp-1 break-words [overflow-wrap:anywhere]">
              {task.definitionOfDone}
            </span>
          </div>
        )}

        {(task.dueAt || project || task.labelIds.length > 0 || subs.length > 0) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
            {task.dueAt && (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono-data font-medium ${
                  overdue
                    ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                }`}
              >
                {overdue ? <AlertCircle size={11} aria-hidden /> : <Clock size={11} aria-hidden />}
                <span>
                  {overdue && `${t('task.overdue')} · `}
                  {format(task.dueAt, 'MMM d, HH:mm')}
                </span>
              </span>
            )}

            {project && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-medium text-[var(--ink-secondary)]">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: project.color }} />
                <span>{project.name}</span>
              </span>
            )}

            {subs.length > 0 && (
              <span className="font-mono-data text-[var(--ink-muted)]">
                {subsDone}/{subs.length} {t('task.subtasks').toLowerCase()}
              </span>
            )}

            {task.labelIds.map(id => {
              const l = labels.find(x => x.id === id)
              return (
                l && (
                  <span
                    key={id}
                    className="font-mono-data font-medium"
                    style={{ color: l.color }}
                  >
                    #{l.name}
                  </span>
                )
              )
            })}
          </div>
        )}
      </button>
    </li>
  )
}
