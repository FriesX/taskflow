import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCorners,
  defaultDropAnimationSideEffects,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent,
  type DropAnimation,
} from '@dnd-kit/core'
import type { Task, TaskStatus } from '../types'
import { updateTask } from '../services/data'
import KanbanColumn from './KanbanColumn'
import { KanbanCardContent } from './KanbanCard'

const COLUMNS: TaskStatus[] = ['todo', 'doing', 'waiting', 'done']

interface OptimisticMove {
  status: TaskStatus
  prevStatus: TaskStatus
}

const collisionDetection: CollisionDetection = args => {
  const pointerHits = pointerWithin(args)
  if (pointerHits.length > 0) return pointerHits
  return closestCorners(args)
}

const dropAnimation: DropAnimation = {
  duration: 180,
  easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  sideEffects: defaultDropAnimationSideEffects({
    styles: {
      active: {
        opacity: '0',
      },
    },
  }),
}

export default function KanbanView({
  tasks,
  onOpen,
  onQuickAdd,
}: {
  tasks: Task[]
  onOpen: (t: Task) => void
  onQuickAdd: (status: TaskStatus) => void
}) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [optimisticMoves, setOptimisticMoves] = useState<Record<string, OptimisticMove>>({})

  useEffect(() => {
    if (!activeId) return
    const prevCursor = document.body.style.cursor
    document.body.style.cursor = 'grabbing'
    return () => {
      document.body.style.cursor = prevCursor
    }
  }, [activeId])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 4 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 140, tolerance: 6 },
    }),
  )

  const displayTasks = useMemo(() => {
    if (Object.keys(optimisticMoves).length === 0) return tasks
    return tasks.map(t => {
      const move = optimisticMoves[t.id]
      if (!move || t.status !== move.prevStatus) return t
      return { ...t, status: move.status }
    })
  }, [tasks, optimisticMoves])

  const activeTask = useMemo(
    () => (activeId ? displayTasks.find(t => t.id === activeId) ?? null : null),
    [activeId, displayTasks],
  )

  const tasksByColumn = useMemo(() => {
    const map: Record<TaskStatus, Task[]> = {
      todo: [],
      doing: [],
      waiting: [],
      done: [],
      archived: [],
    }
    for (const task of displayTasks) {
      if (task.status in map) {
        map[task.status].push(task)
      }
    }
    return map
  }, [displayTasks])

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id))
  }

  const handleDragCancel = (_event: DragCancelEvent) => {
    setActiveId(null)
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event
    setActiveId(null)
    if (!over) return

    const taskId = String(active.id)
    const targetStatus = String(over.id) as TaskStatus

    if (!COLUMNS.includes(targetStatus)) return
    const currentTask = displayTasks.find(t => t.id === taskId)
    if (!currentTask || currentTask.status === targetStatus) return

    const prevStatus = currentTask.status
    setOptimisticMoves(prev => ({ ...prev, [taskId]: { status: targetStatus, prevStatus } }))

    try {
      await updateTask(taskId, {
        status: targetStatus,
        completedAt: targetStatus === 'done' ? Date.now() : null,
      })
    } catch {
      setOptimisticMoves(prev => {
        if (!(taskId in prev)) return prev
        const next = { ...prev }
        delete next[taskId]
        return next
      })
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={handleDragStart}
      onDragCancel={handleDragCancel}
      onDragEnd={handleDragEnd}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {COLUMNS.map(status => (
          <KanbanColumn
            key={status}
            status={status}
            tasks={tasksByColumn[status]}
            isDraggingAny={activeId !== null}
            onOpen={onOpen}
            onQuickAdd={onQuickAdd}
          />
        ))}
      </div>

      {createPortal(
        <DragOverlay dropAnimation={dropAnimation} zIndex={50}>
          {activeTask ? <KanbanCardContent task={activeTask} isOverlay /> : null}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  )
}
