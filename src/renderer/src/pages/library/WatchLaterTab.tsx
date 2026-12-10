import { useEffect, useState } from 'react'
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
import { ArrowDown, ArrowUp, BookmarkPlus, GripVertical, X } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { WatchLaterItem } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
import { moveById, moveIndex } from '../../lib/watchLater'
import { useAsync } from '../../hooks/useAsync'
import { EmptyState } from '../../components/ui/EmptyState'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from '../../store/toastStore'

interface RowProps {
  item: WatchLaterItem
  index: number
  last: boolean
  onMove: (dir: 'up' | 'down') => void
  onRemove: () => void
}

function SortableRow({ item, index, last, onMove, onRemove }: RowProps): JSX.Element {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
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
        aria-label={it.library.drag}
        title={it.library.drag}
        className="flex h-14 w-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-text-muted hover:bg-white/10 hover:text-white active:cursor-grabbing"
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
          disabled={index === 0}
          onClick={() => onMove('up')}
          aria-label={`${it.library.moveUp}: ${item.name}`}
          title={it.library.moveUp}
          className="flex h-14 w-14 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30"
        >
          <ArrowUp className="h-7 w-7" />
        </button>
        <button
          type="button"
          disabled={last}
          onClick={() => onMove('down')}
          aria-label={`${it.library.moveDown}: ${item.name}`}
          title={it.library.moveDown}
          className="flex h-14 w-14 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30"
        >
          <ArrowDown className="h-7 w-7" />
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`${it.common.remove}: ${item.name}`}
          title={it.common.remove}
          className="flex h-14 w-14 items-center justify-center rounded-xl bg-red-900/40 text-red-200 hover:bg-red-800"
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
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  useEffect(() => {
    if (q.data) setItems(q.data)
  }, [q.data])

  const persist = async (next: WatchLaterItem[], previous: WatchLaterItem[]): Promise<void> => {
    setItems(next)
    try {
      setItems(await api().libraryReorderWatchLater(next.map((i) => i.id)))
    } catch (e) {
      setItems(previous)
      toast.error(errorMessage(e))
    }
  }

  const onDragEnd = (e: DragEndEvent): void => {
    if (!e.over || e.active.id === e.over.id) return
    const from = items.findIndex((i) => i.id === e.active.id)
    const to = items.findIndex((i) => i.id === e.over!.id)
    if (from < 0 || to < 0) return
    void persist(moveIndex(items, from, to), items)
  }

  const remove = async (id: string): Promise<void> => {
    try {
      setItems(await api().libraryRemoveWatchLater(id))
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  if (q.loading && !q.data) {
    return <div className="flex flex-col gap-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>
  }
  if (items.length === 0) {
    return <EmptyState icon={<BookmarkPlus className="h-14 w-14" />} title={it.library.laterEmptyTitle} body={it.library.laterEmptyBody} />
  }

  return (
    <div>
      <p className="mb-5 text-lg text-text-muted">{it.library.laterHelp}</p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-3">
            {items.map((item, i) => (
              <SortableRow
                key={item.id}
                item={item}
                index={i}
                last={i === items.length - 1}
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
