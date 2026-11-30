import type { Priority } from '../types'

export interface PriorityMeta {
  value: Exclude<Priority, 0>
  code: 'P0' | 'P1' | 'P2' | 'P3'
  i18nKey: 'p4' | 'p3' | 'p2' | 'p1'
  textCls: string
  badgeCls: string
  ringCls: string
}

export const PRIORITY_ORDER: Exclude<Priority, 0>[] = [4, 3, 2, 1]

export const PRIORITY_META: Record<Exclude<Priority, 0>, PriorityMeta> = {
  4: {
    value: 4,
    code: 'P0',
    i18nKey: 'p4',
    textCls: 'text-[var(--danger)]',
    badgeCls: 'border border-[var(--danger)]/25 bg-[var(--danger-soft)] text-[var(--danger)]',
    ringCls: 'border-[var(--danger)]',
  },
  3: {
    value: 3,
    code: 'P1',
    i18nKey: 'p3',
    textCls: 'text-orange-700 dark:text-orange-400',
    badgeCls: 'border border-orange-500/25 bg-orange-500/12 text-orange-700 dark:text-orange-400',
    ringCls: 'border-orange-500/60',
  },
  2: {
    value: 2,
    code: 'P2',
    i18nKey: 'p2',
    textCls: 'text-amber-700 dark:text-amber-400',
    badgeCls: 'border border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-400',
    ringCls: 'border-amber-500/60',
  },
  1: {
    value: 1,
    code: 'P3',
    i18nKey: 'p1',
    textCls: 'text-sky-700 dark:text-sky-400',
    badgeCls: 'border border-sky-500/25 bg-sky-500/12 text-sky-700 dark:text-sky-400',
    ringCls: 'border-sky-500/60',
  },
}

export function getPriorityMeta(priority: Priority): PriorityMeta | null {
  if (priority === 0) return null
  return PRIORITY_META[priority] ?? null
}
