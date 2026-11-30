import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Briefcase, Code, Folder, GraduationCap, Heart, Home, Rocket, ShoppingCart, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { createProject, updateProject } from '../services/data'
import { useToast } from '../context/ToastContext'
import type { Project } from '../types'

const COLORS = [
  '#1D4ED8', // Cobalt
  '#0284C7', // Cerulean
  '#0F766E', // Forest Teal
  '#15803D', // Pine
  '#B45309', // Ochre
  '#C2410C', // Terracotta
  '#DC2626', // Vermilion
  '#475569', // Slate
]

const ICONS = [
  { name: 'folder', Icon: Folder },
  { name: 'briefcase', Icon: Briefcase },
  { name: 'graduation-cap', Icon: GraduationCap },
  { name: 'home', Icon: Home },
  { name: 'heart', Icon: Heart },
  { name: 'rocket', Icon: Rocket },
  { name: 'code', Icon: Code },
  { name: 'shopping-cart', Icon: ShoppingCart },
]

export default function ProjectDialog({
  project,
  open,
  onClose,
}: {
  project?: Project | null
  open: boolean
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="proj-dialog-title"
      className="surface-elevated m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl p-6 text-[var(--ink)]"
    >
      {open && (
        <ProjectForm
          key={project?.id ?? 'new'}
          project={project}
          onClose={onClose}
        />
      )}
    </dialog>
  )
}

function ProjectForm({
  project,
  onClose,
}: {
  project?: Project | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { success, error } = useToast()
  const nameInputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(project?.name ?? '')
  const [color, setColor] = useState(project?.color ?? COLORS[0])
  const [icon, setIcon] = useState(project?.icon ?? ICONS[0].name)
  const [busy, setBusy] = useState(false)

  const isEditing = Boolean(project?.id)

  useEffect(() => {
    const frame = requestAnimationFrame(() => nameInputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!user || !trimmed) return
    setBusy(true)
    try {
      if (isEditing && project) {
        await updateProject(project.id, { name: trimmed, color, icon })
        success(trimmed, t('project.updated'))
      } else {
        await createProject(user.uid, { name: trimmed, color, icon })
        success(trimmed, t('project.new'))
      }
      onClose()
    } catch {
      error(t('project.saveError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
        <h2 id="proj-dialog-title" className="font-display text-lg font-bold tracking-tight text-[var(--ink)]">
          {isEditing ? t('project.edit') : t('project.new')}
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

      <label className="block text-xs font-medium text-[var(--ink-secondary)]">
        {t('project.name')}
        <input
          ref={nameInputRef}
          className="input-field mt-1.5"
          required
          maxLength={100}
          placeholder="e.g. Website Launch"
          value={name}
          onChange={e => setName(e.target.value)}
        />
      </label>

      <div>
        <span className="mb-2 block text-xs font-medium text-[var(--ink-secondary)]">
          {t('project.color')}
        </span>
        <div className="flex flex-wrap gap-2.5">
          {COLORS.map(c => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              style={{ backgroundColor: c }}
              aria-label={c}
              className={`h-7 w-7 rounded-full transition-transform cursor-pointer ${
                color === c ? 'scale-115 ring-2 ring-[var(--ink)] ring-offset-2 ring-offset-[var(--bg-surface)]' : 'hover:scale-105'
              }`}
            />
          ))}
        </div>
      </div>

      <div>
        <span className="mb-2 block text-xs font-medium text-[var(--ink-secondary)]">
          {t('project.icon')}
        </span>
        <div className="flex flex-wrap gap-2">
          {ICONS.map(({ name: iName, Icon }) => (
            <button
              key={iName}
              type="button"
              onClick={() => setIcon(iName)}
              className={`grid h-10 w-10 place-items-center rounded-xl border transition-colors cursor-pointer ${
                icon === iName
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={17} aria-hidden />
            </button>
          ))}
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
        <button type="button" onClick={onClose} className="btn-ghost px-4 py-2 text-sm">
          {t('task.cancel')}
        </button>
        <button type="submit" disabled={busy || !name.trim()} className="btn-primary px-5 py-2 text-sm">
          {t('task.save')}
        </button>
      </div>
    </form>
  )
}
