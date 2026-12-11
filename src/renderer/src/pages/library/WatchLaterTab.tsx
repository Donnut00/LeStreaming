import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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
import type { RatingScore, WatchLaterItem } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
import { moveById, moveIndex } from '../../lib/watchLater'
import { useAsync } from '../../hooks/useAsync'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Skeleton } from '../../components/ui/Skeleton'
import { RatingBadge } from '../../components/ui/ScoreRating'
import { toast } from '../../store/toastStore'

interface RowProps {
  item: WatchLaterItem
  score?: RatingScore
  index: number
  last: boolean
  disabled: boolean
  onMove: (dir: 'up' | 'down') => void
  onRemove: () => void
}

function SortableRow({ item, score, index, last, disabled, onMove, onRemove }: RowProps): JSX.Element {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled })
  const style = { transform: CSS.Transform.toString(transform), transition }
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-4 rounded-xl border border-line bg-panel px-4 py-3 transition-colors duration-150 ease-out hover:border-line-strong ${
        isDragging ? 'z-10 border-line-strong bg-elevated opacity-90 shadow-[0_16px_40px_rgba(0,0,0,0.6)]' : ''
      }`}
    >
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        type="button"
        disabled={disabled}
        aria-label={it.library.drag}
        title={it.library.drag}
        className="flex h-11 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-ink-muted transition duration-150 ease-out hover:bg-white/[0.08] hover:text-ink-primary active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-30"
      >
        <GripVertical className="h-5 w-5" />
      </button>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-elevated font-mono text-sm font-semibold tabular-nums text-ink-muted">
        {index + 1}
      </div>
      <Link to={`/detail/${item.type}/${encodeURIComponent(item.id)}`} className="flex min-w-0 flex-1 items-center gap-4 rounded-lg">
        <div className="h-20 w-14 shrink-0 overflow-hidden rounded-md border border-line bg-elevated">
          {item.poster && <img src={item.poster} alt="" width={56} height={80} loading="lazy" className="h-full w-full object-cover" draggable={false} />}
        </div>
        <div className="min-w-0">
          <div className="truncate text-base font-semibold text-ink-primary">{item.name}</div>
          {score && <div className="mt-1"><RatingBadge value={score} /></div>}
          <div className="mt-0.5 text-sm text-ink-muted">
            {item.type === 'movie' ? 'Film' : 'Serie'}
            {item.year ? <span className="font-mono tabular-nums"> · {item.year}</span> : ''}
          </div>
        </div>
      </Link>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          disabled={disabled || index === 0}
          onClick={() => onMove('up')}
          aria-label={`${it.library.moveUp}: ${item.name}`}
          title={it.library.moveUp}
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-elevated text-ink-primary transition duration-150 ease-out hover:border-line-strong hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ArrowUp className="h-5 w-5" />
        </button>
        <button
          type="button"
          disabled={disabled || last}
          onClick={() => onMove('down')}
          aria-label={`${it.library.moveDown}: ${item.name}`}
          title={it.library.moveDown}
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-elevated text-ink-primary transition duration-150 ease-out hover:border-line-strong hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ArrowDown className="h-5 w-5" />
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          aria-label={`${it.common.remove}: ${item.name}`}
          title={it.common.remove}
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-elevated text-ink-muted transition duration-150 ease-out hover:border-[#EF4444]/40 hover:bg-[#991B1B] hover:text-[#FEF2F2] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    </li>
  )
}

export function WatchLaterTab({ scoresById }: { scoresById: ReadonlyMap<string, RatingScore> }): JSX.Element {
  const navigate = useNavigate()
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
    return <div className="flex flex-col gap-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
  }
  if (q.error && !q.data) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-7 w-7 text-semantic-warn" />}
        title={it.errors.loadFailed}
        body={q.error}
        action={<Button variant="primary" onClick={q.reload}>{it.common.retry}</Button>}
      />
    )
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<BookmarkPlus className="h-7 w-7" />}
        title={it.library.laterEmptyTitle}
        body={it.library.laterEmptyBody}
        action={
          <Button variant="primary" onClick={() => navigate('/')}>
            {it.library.browseTitles}
          </Button>
        }
      />
    )
  }

  return (
    <div>
      {q.error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-semantic-warn/30 bg-panel px-4 py-3 text-base text-semantic-warn">
          <span>{it.errors.staleWarning}</span>
          <Button onClick={q.reload}>{it.common.retry}</Button>
        </div>
      )}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[65ch] text-base text-ink-muted">{it.library.laterHelp}</p>
        {saving && <span className="font-mono text-sm font-medium text-ink-muted" role="status">{it.library.savingOrder}</span>}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-2.5">
            {items.map((item, i) => (
              <SortableRow
                key={item.id}
                item={item}
                score={scoresById.get(item.id)}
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
