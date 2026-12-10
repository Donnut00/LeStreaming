import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AlertTriangle, ArrowDown, ArrowUp, BookmarkPlus, GripVertical, X } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { WatchLaterItem } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
import { moveById, moveIndex } from '../../lib/watchLater'
import { useAsync } from '../../hooks/useAsync'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from '../../store/toastStore'

interface RowProps {
  item: WatchLaterItem
  index: number
  last: boolean
  disabled: boolean
  onMove: (dir: 'up' | 'down') => void
  onRemove: () => void
}

function SortableRow({ item, index, last, disabled, onMove, onRemove }: RowProps): JSX.Element {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled })
  const style = { transform: CSS.Transform.toString(transform), transition }
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-4 rounded-2xl bg-surface p-3 pr-4 ${isDragging ? 'z-10 opacity-80 shadow-2xl ring-2 ring-white/50' : ''}`}
    >
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        type="button"
        disabled={disabled}
        aria-label={it.library.drag}
        title={it.library.drag}
        className="flex h-14 w-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-text-muted hover:bg-white/10 hover:text-white active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-30"
      >
        <GripVertical className="h-7 w-7" />
      </button>
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-2xl font-extrabold">{index + 1}</div>
      <Link to={`/detail/${item.type}/${encodeURIComponent(item.id)}`} className="flex min-w-0 flex-1 items-center gap-4 rounded-xl">
        <div className="h-24 w-16 shrink-0 overflow-hidden rounded-lg bg-surface-2">
          {item.poster && <img src={item.poster} alt="" className="h-full w-full object-cover" draggable={false} />}
        </div>
        <div className="min-w-0">
          <div className="truncate text-xl font-bold">{item.name}</div>
          <div className="text-base text-text-muted">
            {item.type === 'movie' ? 'Film' : 'Serie'}{item.year ? ` · ${item.year}` : ''}
          </div>
        </div>
      </Link>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          disabled={disabled || index === 0}
          onClick={() => onMove('up')}
          aria-label={`${it.library.moveUp}: ${item.name}`}
          title={it.library.moveUp}
          className="flex h-14 w-14 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30"
        >
          <ArrowUp className="h-7 w-7" />
        </button>
        <button
          type="button"
          disabled={disabled || last}
          onClick={() => onMove('down')}
          aria-label={`${it.library.moveDown}: ${item.name}`}
          title={it.library.moveDown}
          className="flex h-14 w-14 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30"
        >
          <ArrowDown className="h-7 w-7" />
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          aria-label={`${it.common.remove}: ${item.name}`}
          title={it.common.remove}
          className="flex h-14 w-14 items-center justify-center rounded-xl bg-red-900/40 text-red-200 hover:bg-red-800 disabled:opacity-30"
        >
          <X className="h-7 w-7" />
        </button>
      </div>
    </li>
  )
}

export function WatchLaterTab(): JSX.Element {
  const q = useAsync(() => api().libraryGetWatchLater(), [], ['library:changed'])
  const [items, setItems] = useState<WatchLaterItem[]>([])
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  useEffect(() => {
    if (q.data && !savingRef.current) setItems(q.data)
  }, [q.data])

  const persist = async (next: WatchLaterItem[], previous: WatchLaterItem[]): Promise<void> => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setItems(next)
    try {
      const saved = await api().libraryReorderWatchLater(next.map((i) => i.id))
      setItems(saved)
    } catch (e) {
      setItems(previous)
      toast.error(errorMessage(e))
      q.reload()
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const onDragEnd = (e: DragEndEvent): void => {
    if (savingRef.current || !e.over || e.active.id === e.over.id) return
    const from = items.findIndex((i) => i.id === e.active.id)
    const to = items.findIndex((i) => i.id === e.over!.id)
    if (from < 0 || to < 0) return
    void persist(moveIndex(items, from, to), items)
  }

  const remove = async (id: string): Promise<void> => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    try {
      setItems(await api().libraryRemoveWatchLater(id))
    } catch (e) {
      toast.error(errorMessage(e))
      q.reload()
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  if (q.loading && !q.data) {
    return <div className="flex flex-col gap-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>
  }
  if (q.error && !q.data) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-14 w-14 text-amber-400" />}
        title={it.errors.loadFailed}
        body={q.error}
        action={<Button variant="primary" onClick={q.reload}>{it.common.retry}</Button>}
      />
    )
  }
  if (items.length === 0) {
    return <EmptyState icon={<BookmarkPlus className="h-14 w-14" />} title={it.library.laterEmptyTitle} body={it.library.laterEmptyBody} />
  }

  return (
    <div>
      {q.error && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/15 px-4 py-3 text-base text-amber-200">
          <span>{it.errors.staleWarning}</span>
          <Button onClick={q.reload}>{it.common.retry}</Button>
        </div>
      )}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-lg text-text-muted">{it.library.laterHelp}</p>
        {saving && <span className="text-base font-semibold text-text-muted" role="status">{it.library.savingOrder}</span>}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-3">
            {items.map((item, i) => (
              <SortableRow
                key={item.id}
                item={item}
                index={i}
                last={i === items.length - 1}
                disabled={saving}
                onMove={(dir) => void persist(moveById(items, item.id, dir), items)}
                onRemove={() => void remove(item.id)}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  )
}
