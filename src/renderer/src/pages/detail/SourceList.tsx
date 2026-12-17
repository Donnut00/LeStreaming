import { ChevronRight } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { StreamCandidate } from '@shared/types'
import { Badge } from '../../components/ui/Badge'
import { matchesPreviousSource, prioritizePreviousSource, type PreviousSourceRef } from '../../lib/previousSource'
import { sourceFilters } from '../../lib/sourceFilters'
import { streamBadges } from '../../lib/streamBadges'

interface Props {
  streams: StreamCandidate[]
  selectedAddon: string | null
  onSelectAddon: (name: string | null) => void
  searchingMore: boolean
  onPlay: (source: StreamCandidate) => void
  showUncachedHint?: boolean
  onOpenSettings?: () => void
  runtimeMin?: number
  previousSource?: PreviousSourceRef | null
}

export function SourceList({
  streams,
  selectedAddon,
  onSelectAddon,
  searchingMore,
  onPlay,
  showUncachedHint,
  onOpenSettings,
  runtimeMin,
  previousSource
}: Props): JSX.Element {
  const { active, addons, visible } = sourceFilters(streams, selectedAddon)
  const ordered = prioritizePreviousSource(visible, previousSource)
  const options = [{ name: null, count: streams.length }, ...addons]

  return (
    <>
      <div role="group" aria-label={it.play.filterSources} className="mb-4 flex flex-wrap gap-2">
        {options.map(({ name, count }) => (
          <button
            key={name === null ? 'all' : `addon:${name}`}
            type="button"
            aria-pressed={name === active}
            onClick={() => onSelectAddon(name)}
            className={`inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors duration-150 ${
              name === active ? 'border-ink-muted bg-white/10 text-ink-primary' : 'border-line bg-elevated text-ink-muted hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <span className="break-all">{name === null ? it.play.allSources : name || it.play.unknownName}</span>
            <span className="font-mono tabular-nums">{count}</span>
          </button>
        ))}
      </div>
      <ul className="grid max-h-[50vh] gap-2 overflow-y-auto p-1">
        {ordered.map((stream, index) => {
          const badges = streamBadges(stream, { runtimeMin })
          const isPrevious = matchesPreviousSource(stream, previousSource)
          const ready = badges.find((badge) => badge.tone === 'ready')
          const technical = badges.filter((badge) => badge.tone !== 'lang' && badge.tone !== 'ready')
          const languages = badges.filter((badge) => badge.tone === 'lang')
          const filename = stream.filename ?? stream.title
          const recommended = !searchingMore && index === 0 && !isPrevious

          return (
            <li key={stream.url} className="min-w-0">
              <button
                type="button"
                onClick={() => onPlay(stream)}
                className={`group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border px-3 py-3 text-left transition-colors duration-150 hover:bg-panel-hover sm:grid-cols-[minmax(0,1fr)_minmax(8.5rem,25%)_auto] sm:gap-4 sm:px-4 ${
                  isPrevious ? 'border-brand/50 bg-elevated' : recommended ? 'border-line-strong bg-elevated' : 'border-line bg-panel'
                }`}
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap gap-1">
                    {isPrevious && <Badge label={it.play.previousSource} tone="previous" title="Stesso publisher del torrent usato nell'episodio precedente" />}
                    {technical.map((badge) => <Badge key={badge.key} label={badge.label} tone={badge.tone} title={badge.title} />)}
                    {languages.slice(0, 3).map((badge) => <Badge key={badge.key} label={badge.label} tone="lang" title={badge.title} />)}
                    {languages.length > 3 && (
                      <span title={languages.slice(3).map((badge) => badge.label).join(', ')}>
                        <Badge label={`+${languages.length - 3}`} tone="lang" />
                      </span>
                    )}
                  </div>
                  <div className="truncate text-sm text-ink-muted" title={filename}>{filename}</div>
                </div>
                <div className="col-start-1 row-start-2 flex min-w-0 flex-wrap items-center gap-1.5 sm:col-start-2 sm:row-start-1 sm:flex-col sm:items-end sm:text-right">
                  <span className="max-w-full break-words text-sm font-semibold">{stream.addonName || it.play.unknownName}</span>
                  {ready ? <Badge label={ready.label} tone="ready" title={ready.title} /> : <Badge label={it.play.uncached} tone="uncached" />}
                  {recommended && <Badge label={it.play.recommended} tone="lang" />}
                </div>
                <ChevronRight className="col-start-2 row-span-2 row-start-1 h-5 w-5 shrink-0 text-ink-muted group-hover:text-ink-primary sm:col-start-3 sm:row-span-1" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      {showUncachedHint && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-3 py-2.5 text-sm text-ink-muted">
          <p className="max-w-[65ch]">{it.play.onlyReadyHint}</p>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-[36px] shrink-0 rounded-md px-2.5 py-1 text-sm font-medium text-brand transition-colors duration-150 hover:bg-white/5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {it.play.openSettings}
            </button>
          )}
        </div>
      )}
    </>
  )
}
