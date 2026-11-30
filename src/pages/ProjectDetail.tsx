import { useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Calendar, Kanban, List, Pencil, Plus, Tag, UserPlus, Users } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { isDeleted, normalizeCategoryName, projectProgress } from '../lib/taskLogic'
import type { Task, TaskStatus } from '../types'
import TaskItem from '../components/TaskItem'
import TaskDialog from '../components/TaskDialog'
import KanbanView from '../components/KanbanView'
import CalendarView from '../components/CalendarView'
import QuickAdd from '../components/QuickAdd'
import ProjectDialog from '../components/ProjectDialog'
import ProjectMembersDialog from '../components/ProjectMembersDialog'

type ViewMode = 'list' | 'kanban' | 'calendar'

export default function ProjectDetail() {
  const { projectId } = useParams<{ projectId: string }>()
  const { t } = useTranslation()
  const { user } = useAuth()
  const { projects, tasks, profiles } = useData()
  const [view, setView] = useState<ViewMode>('list')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [editing, setEditing] = useState<Task | null>(null)
  const [open, setOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [membersOpen, setMembersOpen] = useState(false)

  const project = projects.find(p => p.id === projectId)
  const projectTasks = useMemo(
    () => tasks.filter(t => t.projectId === projectId && !isDeleted(t) && !t.parentTaskId),
    [tasks, projectId],
  )

  const availableCategories = useMemo(() => {
    const merged: string[] = []
    const seen = new Set<string>()
    for (const c of [
      ...(project?.categories ?? []),
      ...projectTasks.map(x => x.category ?? ''),
    ]) {
      const norm = normalizeCategoryName(c)
      if (!norm) continue
      const key = norm.toLowerCase()
      if (!seen.has(key)) {
        seen.add(key)
        merged.push(norm)
      }
    }
    return merged
  }, [project, projectTasks])

  const activeCategory =
    selectedCategory !== 'all' &&
    availableCategories.some(c => c.toLowerCase() === selectedCategory.toLowerCase())
      ? selectedCategory
      : 'all'

  const visibleTasks = useMemo(() => {
    if (activeCategory === 'all') return projectTasks
    const target = activeCategory.toLowerCase()
    return projectTasks.filter(x => (x.category ?? '').trim().toLowerCase() === target)
  }, [projectTasks, activeCategory])

  const openTask = (task: Task) => {
    setEditing(task)
    setOpen(true)
  }

  const addNewTask = (status: TaskStatus = 'todo') => {
    setEditing({
      id: '',
      title: '',
      description: '',
      code: '',
      category: activeCategory !== 'all' ? activeCategory : '',
      definitionOfDone: '',
      status,
      priority: 0,
      startAt: null,
      dueAt: null,
      completedAt: null,
      projectId: projectId || null,
      parentTaskId: null,
      labelIds: [],
      ownerId: '',
      assigneeId: null,
      deletedAt: null,
      createdAt: 0,
      updatedAt: 0,
    } as Task)
    setOpen(true)
  }

  const handleAddTaskDate = (date: Date) => {
    setEditing({
      id: '',
      title: '',
      description: '',
      code: '',
      category: activeCategory !== 'all' ? activeCategory : '',
      definitionOfDone: '',
      status: 'todo',
      priority: 0,
      startAt: null,
      dueAt: date.getTime(),
      completedAt: null,
      projectId: projectId || null,
      parentTaskId: null,
      labelIds: [],
      ownerId: '',
      assigneeId: null,
      deletedAt: null,
      createdAt: 0,
      updatedAt: 0,
    } as Task)
    setOpen(true)
  }

  if (!project) {
    return (
      <div className="space-y-4">
        <Link to="/projects" className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent)] hover:underline">
          <ArrowLeft size={15} aria-hidden /> {t('project.all')}
        </Link>
        <p className="text-sm text-[var(--ink-muted)]">Project not found.</p>
      </div>
    )
  }

  const progress = projectProgress(project.id, tasks)
  const isOwner = user?.uid === project.ownerId
  const visibleMemberIds = project.memberIds.slice(0, 4)

  return (
    <div className="max-w-6xl space-y-6">
      <div className="border-b border-[var(--border)] pb-4">
        <Link
          to="/projects"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
        >
          <ArrowLeft size={14} aria-hidden /> {t('project.all')}
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: project.color }} />
            {project.codePrefix && (
              <span className="rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono-data text-xs font-semibold text-[var(--ink-secondary)]">
                {project.codePrefix}
              </span>
            )}
            <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-[var(--ink)] sm:text-3xl">
              {project.name}
            </h1>
            {isOwner && (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                aria-label={t('project.edit')}
                title={t('project.edit')}
                className="grid h-8 w-8 place-items-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink)] transition-colors cursor-pointer"
              >
                <Pencil size={15} aria-hidden />
              </button>
            )}
            <span className="rounded-md bg-[var(--success-soft)] px-2.5 py-1 font-mono-data text-xs font-semibold text-[var(--success)]">
              {progress}% {t('task.completed')}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => addNewTask('todo')}
              className="btn-primary px-3.5 py-1.5 text-xs"
            >
              <Plus size={14} aria-hidden strokeWidth={2.4} />
              <span>{t('common.add')}</span>
            </button>

            {/* Member stack + Invite/Members Trigger */}
            <button
              type="button"
              onClick={() => setMembersOpen(true)}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <div className="flex -space-x-1.5">
                {visibleMemberIds.map(mId => {
                  const p = profiles[mId]
                  const label = p?.displayName || p?.email || mId
                  return p?.photoURL ? (
                    <img
                      key={mId}
                      src={p.photoURL}
                      alt={label}
                      referrerPolicy="no-referrer"
                      className="h-5 w-5 rounded-full border border-[var(--bg-surface)] object-cover"
                    />
                  ) : (
                    <span
                      key={mId}
                      className="grid h-5 w-5 place-items-center rounded-full border border-[var(--bg-surface)] bg-[var(--bg-subtle)] font-mono-data text-[9px] font-semibold text-[var(--ink)]"
                    >
                      {label.slice(0, 2).toUpperCase()}
                    </span>
                  )
                })}
              </div>
              {isOwner ? <UserPlus size={13} aria-hidden /> : <Users size={13} aria-hidden />}
              <span>
                {isOwner
                  ? `${t('projectMembers.inviteButton')} (${project.memberIds.length})`
                  : t('projectMembers.membersCount', { count: project.memberIds.length })}
              </span>
            </button>

            {/* View mode switcher */}
            <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-1">
              {([
                { id: 'list', label: t('project.viewList'), Icon: List },
                { id: 'kanban', label: t('project.viewKanban'), Icon: Kanban },
                { id: 'calendar', label: t('project.viewCalendar'), Icon: Calendar },
              ] as const).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    view === id
                      ? 'bg-[var(--ink)] text-[var(--bg-canvas)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon size={14} aria-hidden /> {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Category Filter Pills */}
        {availableCategories.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)]">
              <Tag size={12} aria-hidden />
              {t('task.category')}:
            </span>
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                activeCategory === 'all'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
              }`}
            >
              {t('search.all')}
            </button>
            {availableCategories.map(cat => {
              const active = activeCategory.toLowerCase() === cat.toLowerCase()
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(active ? 'all' : cat)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  {cat}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {view === 'list' && (
        <div className="max-w-3xl space-y-4">
          <QuickAdd defaultProjectId={project.id} />
          {visibleTasks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/60 p-10 text-center">
              <p className="text-sm text-[var(--ink-muted)]">{t('task.empty')}</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {[...visibleTasks]
                .sort((a, b) => {
                  if (a.status === 'done' && b.status !== 'done') return 1
                  if (a.status !== 'done' && b.status === 'done') return -1
                  return (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || b.priority - a.priority
                })
                .map(x => (
                  <TaskItem key={x.id} task={x} onOpen={openTask} />
                ))}
            </ul>
          )}
        </div>
      )}

      {view === 'kanban' && (
        <KanbanView
          tasks={visibleTasks}
          onOpen={openTask}
          onQuickAdd={status => addNewTask(status)}
        />
      )}

      {view === 'calendar' && (
        <CalendarView
          tasks={visibleTasks}
          onOpen={openTask}
          onAddTaskDate={handleAddTaskDate}
        />
      )}

      <TaskDialog
        task={editing}
        open={open}
        onClose={() => {
          setOpen(false)
          setEditing(null)
        }}
      />

      <ProjectDialog
        project={project}
        open={editOpen}
        onClose={() => setEditOpen(false)}
      />

      <ProjectMembersDialog
        project={project}
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
      />
    </div>
  )
}
