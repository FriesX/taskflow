import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { format } from 'date-fns'
import { ListChecks, Plus, Tag, Trash2, X } from 'lucide-react'
import type { Priority, Task } from '../types'
import { useAuth } from '../context/AuthContext'
import { useData } from '../context/DataContext'
import { addProjectCategory, createTask, trashTask, updateTask } from '../services/data'
import {
  isDeleted,
  normalizeCategoryName,
  subtasksOf,
  suggestNextTaskCode,
} from '../lib/taskLogic'
import { PRIORITY_META, PRIORITY_ORDER } from '../lib/priority'
import SubtaskList from './SubtaskList'
import { useToast } from '../context/ToastContext'

const toInput = (ms: number | null) => (ms ? format(ms, "yyyy-MM-dd'T'HH:mm") : '')

export default function TaskDialog({ task, open, onClose }: { task: Task | null; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  const formKey = `${task?.id || 'new'}-${task?.projectId || 'none'}-${task?.status || 'todo'}-${task?.category || ''}-${task?.dueAt ?? 'nodue'}`

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="task-dialog-title"
      className="surface-elevated m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl p-6 text-[var(--ink)]"
    >
      {open && <TaskForm key={formKey} task={task} onClose={onClose} />}
    </dialog>
  )
}

function TaskForm({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { projects, tasks } = useData()
  const { success, error } = useToast()

  const isExisting = Boolean(task?.id)
  const initialProjectId = task?.projectId ?? ''

  const initialSuggestedCode = (() => {
    if (task?.id) return task.code ?? ''
    if (task?.code) return task.code
    if (!initialProjectId) return ''
    const proj = projects.find(p => p.id === initialProjectId)
    const projTasks = tasks.filter(x => x.projectId === initialProjectId && !isDeleted(x) && !x.parentTaskId)
    return suggestNextTaskCode(proj, projTasks)
  })()

  const [title, setTitle] = useState(task?.title ?? '')
  const [code, setCode] = useState(initialSuggestedCode)
  const [category, setCategory] = useState(task?.category ?? '')
  const [newCategory, setNewCategory] = useState('')
  const [localCategories, setLocalCategories] = useState<string[]>([])
  const [addingCategory, setAddingCategory] = useState(false)
  const [definitionOfDone, setDefinitionOfDone] = useState(task?.definitionOfDone ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [due, setDue] = useState(toInput(task?.dueAt ?? null))
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 0)
  const [projectId, setProjectId] = useState(initialProjectId)
  const autoCodeRef = useRef(isExisting || task?.code ? '' : initialSuggestedCode)

  const selectedProject = useMemo(
    () => projects.find(p => p.id === projectId) ?? null,
    [projects, projectId],
  )

  const projectCategories = useMemo(() => {
    const base = selectedProject?.categories ?? []
    const merged: string[] = []
    const seen = new Set<string>()
    for (const c of [...base, ...localCategories, ...(category ? [category] : [])]) {
      const norm = normalizeCategoryName(c)
      if (!norm) continue
      const key = norm.toLowerCase()
      if (!seen.has(key)) {
        seen.add(key)
        merged.push(norm)
      }
    }
    return merged
  }, [selectedProject, localCategories, category])

  const handleProjectChange = (nextProjectId: string) => {
    setProjectId(nextProjectId)
    setLocalCategories([])
    setNewCategory('')

    const nextProject = projects.find(p => p.id === nextProjectId)
    if (!nextProject) {
      setCategory('')
    } else if (
      category &&
      !(nextProject.categories ?? []).some(c => c.toLowerCase() === category.toLowerCase())
    ) {
      setCategory('')
    }

    if (!isExisting && (!code.trim() || code === autoCodeRef.current)) {
      if (nextProjectId) {
        const projTasks = tasks.filter(x => x.projectId === nextProjectId && !isDeleted(x) && !x.parentTaskId)
        const suggested = suggestNextTaskCode(nextProject, projTasks)
        setCode(suggested)
        autoCodeRef.current = suggested
      } else {
        setCode('')
        autoCodeRef.current = ''
      }
    }
  }

  const handleCreateCategory = async (): Promise<string | null> => {
    if (!selectedProject || addingCategory) return null
    const normalized = normalizeCategoryName(newCategory)
    if (!normalized) return null

    const existing = projectCategories.find(c => c.toLowerCase() === normalized.toLowerCase())
    if (existing) {
      setCategory(existing)
      setNewCategory('')
      return existing
    }

    if (projectCategories.length >= 50) {
      error(t('task.categoryLimitError'))
      return null
    }

    setAddingCategory(true)
    try {
      await addProjectCategory(selectedProject.id, normalized)
      setLocalCategories(prev => [...prev, normalized])
      setCategory(normalized)
      setNewCategory('')
      return normalized
    } catch {
      error(t('task.categoryCreateError'))
      return null
    } finally {
      setAddingCategory(false)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !title.trim()) return

    let finalCategory = projectId ? normalizeCategoryName(category) : ''
    if (projectId && !finalCategory && newCategory.trim()) {
      const created = await handleCreateCategory()
      if (created) finalCategory = created
    }

    const data = {
      title: title.trim(),
      code: code.trim().slice(0, 32),
      category: finalCategory,
      definitionOfDone: definitionOfDone.trim().slice(0, 5000),
      description,
      priority,
      dueAt: due ? new Date(due).getTime() : null,
      projectId: projectId || null,
      ...(task?.status && !isExisting ? { status: task.status } : {}),
    }

    if (isExisting && task) {
      await updateTask(task.id, data)
      success(data.title, t('task.save'))
    } else {
      await createTask(user.uid, data)
      success(data.title, t('task.new'))
    }
    onClose()
  }

  const handleDelete = async () => {
    if (!isExisting || !task) return
    await trashTask(task.id)
    success(task.title, t('task.delete'))
    onClose()
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
        <h2 id="task-dialog-title" className="font-display text-lg font-bold tracking-tight text-[var(--ink)]">
          {isExisting ? t('task.edit') : t('task.new')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="grid h-8 w-8 place-items-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink)] transition-colors cursor-pointer"
        >
          <X size={17} />
        </button>
      </div>

      {/* Project selector */}
      <label className="block text-xs font-medium text-[var(--ink-secondary)]">
        {t('task.project')}
        <select
          className="input-field mt-1.5"
          value={projectId}
          onChange={e => handleProjectChange(e.target.value)}
        >
          <option value="">{t('task.none')}</option>
          {projects.map(p => (
            <option key={p.id} value={p.id}>
              {p.codePrefix ? `[${p.codePrefix}] ${p.name}` : p.name}
            </option>
          ))}
        </select>
      </label>

      {/* Task Code + Priority */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium text-[var(--ink-secondary)]">
          {t('task.code')}
          <input
            className="input-field mt-1.5 font-mono-data uppercase"
            maxLength={32}
            placeholder={selectedProject?.codePrefix ? `${selectedProject.codePrefix}-01` : t('task.codePlaceholder')}
            value={code}
            onChange={e => setCode(e.target.value)}
          />
        </label>

        <label className="block text-xs font-medium text-[var(--ink-secondary)]">
          {t('task.priority')}
          <select
            className="input-field mt-1.5"
            value={priority}
            onChange={e => setPriority(Number(e.target.value) as Priority)}
          >
            <option value={0}>{t('task.p0')}</option>
            {PRIORITY_ORDER.map(p => {
              const meta = PRIORITY_META[p]
              return (
                <option key={p} value={p}>
                  {meta.code} — {t(`task.${meta.i18nKey}`)}
                </option>
              )
            })}
          </select>
        </label>
      </div>

      {/* Project-specific Category (self-create) */}
      {selectedProject && (
        <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--bg-canvas)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
              <Tag size={13} aria-hidden />
              {t('task.category')}
            </span>
            {category && (
              <button
                type="button"
                onClick={() => setCategory('')}
                className="text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                {t('task.clearCategory')}
              </button>
            )}
          </div>

          {projectCategories.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {projectCategories.map(cat => {
                const active = category.toLowerCase() === cat.toLowerCase()
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(active ? '' : cat)}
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
          ) : (
            <p className="text-[11px] text-[var(--ink-muted)]">
              {t('task.categoryEmpty')}
            </p>
          )}

          <div className="flex items-center gap-2 pt-0.5">
            <input
              type="text"
              maxLength={40}
              placeholder={t('task.newCategoryPlaceholder')}
              value={newCategory}
              onChange={e => setNewCategory(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleCreateCategory()
                }
              }}
              className="input-field py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={handleCreateCategory}
              disabled={!newCategory.trim() || addingCategory}
              className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
            >
              <Plus size={13} aria-hidden />
              <span>{t('task.createCategory')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Title */}
      <label className="block text-xs font-medium text-[var(--ink-secondary)]">
        {t('task.title')}
        <input
          className="input-field mt-1.5"
          required
          maxLength={200}
          placeholder={t('task.titlePlaceholder')}
          value={title}
          onChange={e => setTitle(e.target.value)}
        />
      </label>

      {/* Definition of Done / Kriteria Selesai */}
      <label className="block text-xs font-medium text-[var(--ink-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <ListChecks size={13} aria-hidden />
          {t('task.definitionOfDone')}
        </span>
        <textarea
          className="input-field mt-1.5 resize-y"
          rows={3}
          maxLength={5000}
          placeholder={t('task.definitionOfDonePlaceholder')}
          value={definitionOfDone}
          onChange={e => setDefinitionOfDone(e.target.value)}
        />
      </label>

      {/* Description */}
      <label className="block text-xs font-medium text-[var(--ink-secondary)]">
        {t('task.description')}
        <textarea
          className="input-field mt-1.5 resize-y"
          rows={2}
          maxLength={5000}
          value={description}
          onChange={e => setDescription(e.target.value)}
        />
      </label>

      {/* Due Date */}
      <label className="block text-xs font-medium text-[var(--ink-secondary)]">
        {t('task.due')}
        <input
          type="datetime-local"
          className="input-field mt-1.5 font-mono-data text-xs"
          value={due}
          onChange={e => setDue(e.target.value)}
        />
      </label>

      {isExisting && task && user && (
        <SubtaskList parent={task} subtasks={subtasksOf(tasks, task.id)} uid={user.uid} />
      )}

      <div className="flex items-center justify-between border-t border-[var(--border)] pt-4">
        {isExisting ? (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer"
            onClick={handleDelete}
          >
            <Trash2 size={15} />
            <span>{t('task.delete')}</span>
          </button>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-2">
          <button type="button" onClick={onClose} className="btn-ghost px-4 py-2 text-sm">
            {t('task.cancel')}
          </button>
          <button type="submit" className="btn-primary px-5 py-2 text-sm">
            {t('task.save')}
          </button>
        </div>
      </div>
    </form>
  )
}
