import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronDown, SearchX } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { defaultPersonTab, isActorQuery, resolvePersonTab, type PersonMediaTab } from '@shared/personMode'
import type { MetaPreview, SearchResults } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { SEARCH_HISTORY_MIN_LENGTH, normalizeSearchQuery } from '../lib/searchHistory'
import { useSearchHistory } from '../store/searchHistory'
import { PosterCard, PosterSkeleton } from '../components/PosterCard'
import { SearchInputWithHistory } from '../components/SearchInputWithHistory'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { ErrorState } from '../components/ui/ErrorState'
import { PeopleStrip, PersonModeView } from './search/PeopleSection'

const DEBOUNCE_MS = 400

function looksLikePersonName(query: string): boolean {
  return /^\p{L}{2,}(?:\s+\p{L}{2,})+$/u.test(query.trim())
}

function Grid({
  title,
  items,
  onOpenResult
}: {
  title: string
  items: MetaPreview[]
  onOpenResult?: () => void
}): JSX.Element | null {
  if (items.length === 0) return null
  return (
    <section className="mb-10">
      <h2 className="mb-4 flex items-baseline gap-2 font-display text-[1.375rem] font-semibold tracking-tight text-ink-primary">
        <span>{title}</span>
        <span className="font-mono text-base font-medium tabular-nums text-ink-muted">({items.length})</span>
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-5 gap-y-7">
        {items.map((m) => (
          <PosterCard key={m.id} meta={m} className="w-full" contextMenu onOpen={onOpenResult} />
        ))}
      </div>
    </section>
  )
}

export function SearchPage(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const urlQuery = params.get('q') ?? ''
  const [text, setText] = useState(urlQuery)
  const [resultState, setResultState] = useState<{ query: string; data: SearchResults } | null>(null)
  const [loading, setLoading] = useState(false)
  const [errorState, setErrorState] = useState<{ query: string; message: string } | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null)
  const [showOtherResults, setShowOtherResults] = useState(false)
  const seq = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => inputRef.current?.focus(), [])

  // Query coming from the top-bar search box.
  useEffect(() => {
    setText(urlQuery)
  }, [urlQuery])

  // Reset person selection and disclosure when query changes.
  useEffect(() => {
    setSelectedPersonId(null)
    setShowOtherResults(false)
  }, [urlQuery])

  // Debounce typing -> URL.
  useEffect(() => {
    if (text.trim() === urlQuery.trim()) return
    const t = setTimeout(() => setParams(text.trim() ? { q: text.trim() } : {}, { replace: true }), DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [text, urlQuery, setParams])

  // URL -> search.
  useEffect(() => {
    const counter = seq
    const my = ++counter.current
    const q = urlQuery.trim()
    if (q.length < 2) {
      setResultState(null)
      setLoading(false)
      setErrorState(null)
      return () => {
        counter.current++
      }
    }
    setLoading(true)
    setErrorState(null)
    api()
      .search(q)
      .then((r) => {
        if (counter.current === my) setResultState({ query: q, data: r })
      })
      .catch((e) => {
        if (counter.current === my) {
          setResultState(null)
          setErrorState({ query: q, message: errorMessage(e, it.search.error) })
        }
      })
      .finally(() => {
        if (counter.current === my) setLoading(false)
      })
    return () => {
      counter.current++
    }
  }, [urlQuery, retryTick])

  const confirmedQuery = urlQuery.trim()
  const results = confirmedQuery.length >= 2 && resultState?.query === confirmedQuery ? resultState.data : null
  const error = confirmedQuery.length >= 2 && errorState?.query === confirmedQuery ? errorState.message : null
  const hasTitles = Boolean(results && (results.movies.length > 0 || results.series.length > 0))
  const peopleWithCredits = (results?.people ?? []).filter((p) => p.movies.length + p.series.length > 0)
  const hasPeople = peopleWithCredits.length > 0
  const empty = Boolean(results && !hasTitles && !hasPeople)
  const hasFailedProviders = Boolean(results?.failedProviders && results.failedProviders.length > 0)
  const showTmdbHint = Boolean(
    !loading &&
      !error &&
      results &&
      results.people === undefined &&
      (!hasTitles || looksLikePersonName(confirmedQuery))
  )

  const actorMode = Boolean(selectedPersonId) || isActorQuery(peopleWithCredits)
  const activePerson = actorMode
    ? peopleWithCredits.find((p) => p.id === selectedPersonId) ?? peopleWithCredits[0] ?? null
    : null
  const otherPeople = activePerson ? peopleWithCredits.filter((p) => p.id !== activePerson.id) : []
  const activePersonTab: PersonMediaTab = activePerson
    ? resolvePersonTab(params.get('tab'), activePerson.movies.length, activePerson.series.length)
    : 'film'

  const hasAnyResult = Boolean(!loading && !error && results && !empty)
  const leaveQueryRef = useRef<string | null>(null)
  leaveQueryRef.current = confirmedQuery.length >= SEARCH_HISTORY_MIN_LENGTH && hasAnyResult ? confirmedQuery : null

  useEffect(() => {
    return () => {
      if (leaveQueryRef.current) useSearchHistory.getState().add(leaveQueryRef.current)
    }
  }, [])

  const recordCurrentQuery = (): void => {
    if (confirmedQuery.length >= SEARCH_HISTORY_MIN_LENGTH) useSearchHistory.getState().add(confirmedQuery)
  }

  const submitQuery = (raw: string): void => {
    const q = normalizeSearchQuery(raw)
    if (q.length >= SEARCH_HISTORY_MIN_LENGTH) useSearchHistory.getState().add(q)
    setParams(q ? { q } : {}, { replace: true })
  }

  const handleSelectPerson = (id: string): void => {
    recordCurrentQuery()
    setSelectedPersonId(id)
    setShowOtherResults(false)
    if (params.has('tab')) {
      const updated = new URLSearchParams(params)
      updated.delete('tab')
      setParams(updated, { replace: true })
    }
  }

  const handlePersonTabChange = (next: PersonMediaTab): void => {
    if (!activePerson) return
    const updated = new URLSearchParams(params)
    const fallback = defaultPersonTab(activePerson.movies.length, activePerson.series.length)
    if (next === fallback) updated.delete('tab')
    else updated.set('tab', next)
    setParams(updated, { replace: true })
  }

  return (
    <div className="pb-8">
      <h1 className="mb-5 font-display text-[1.875rem] font-bold tracking-tight text-ink-primary">
        {it.search.title}
      </h1>
      <div className="mb-8">
        <div className="relative max-w-3xl">
          <SearchInputWithHistory
            inputRef={inputRef}
            value={text}
            onChange={setText}
            onSubmitQuery={submitQuery}
            placeholder={it.search.placeholder}
            ariaLabel={it.search.title}
            size="lg"
          />
        </div>
        {!results && !loading && !error && (
          <p className="mt-2.5 text-sm text-ink-muted">{it.search.help}</p>
        )}
      </div>

      {loading && (
        <div
          className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-5 gap-y-7"
          aria-label={it.search.searching}
        >
          {Array.from({ length: 12 }, (_, i) => (
            <PosterSkeleton key={i} className="w-full" />
          ))}
        </div>
      )}
      {!loading && error && (
        <ErrorState
          title={it.search.error}
          body={error}
          action={
            <Button variant="primary" onClick={() => setRetryTick((t) => t + 1)}>
              {it.common.retry}
            </Button>
          }
        />
      )}
      {!loading && !error && empty && hasFailedProviders && (
        <ErrorState
          title={it.search.error}
          body={it.search.partialError}
          action={
            <Button variant="primary" onClick={() => setRetryTick((t) => t + 1)}>
              {it.common.retry}
            </Button>
          }
        />
      )}
      {!loading && !error && empty && !hasFailedProviders && (
        <EmptyState
          icon={<SearchX className="h-7 w-7" aria-hidden="true" />}
          title={it.search.none}
          body={it.search.noneBody}
          action={
            <Button variant="secondary" onClick={() => setRetryTick((t) => t + 1)}>
              {it.common.retry}
            </Button>
          }
        />
      )}
      {!loading && results && !empty && (
        <>
          {hasFailedProviders && (
            <div
              role="status"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-semantic-warn/30 bg-semantic-warn/10 px-4 py-3 text-sm text-semantic-warn"
            >
              <span>{it.search.partialError}</span>
              <Button variant="secondary" onClick={() => setRetryTick((t) => t + 1)}>
                {it.common.retry}
              </Button>
            </div>
          )}
          {activePerson ? (
            <>
              <PersonModeView
                person={activePerson}
                otherPeople={otherPeople}
                activeTab={activePersonTab}
                onTabChange={handlePersonTabChange}
                onSelectPerson={handleSelectPerson}
                onOpenResult={recordCurrentQuery}
              />
              {hasTitles && (
                <div className="mt-8 border-t border-line pt-6">
                  <button
                    type="button"
                    aria-expanded={showOtherResults}
                    onClick={() => setShowOtherResults((v) => !v)}
                    className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-2.5 text-base font-medium text-ink-secondary transition-colors duration-150 hover:border-line-strong hover:bg-elevated hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <span>{it.homeFx.peopleOtherResults(confirmedQuery)}</span>
                    <span className="font-mono text-sm tabular-nums text-ink-muted">
                      ({results.movies.length + results.series.length})
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 transition-transform duration-150 ${showOtherResults ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                  {showOtherResults && (
                    <div className="mt-6">
                      <Grid title={it.search.movies} items={results.movies} onOpenResult={recordCurrentQuery} />
                      <Grid title={it.search.series} items={results.series} onOpenResult={recordCurrentQuery} />
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <Grid title={it.search.movies} items={results.movies} onOpenResult={recordCurrentQuery} />
              <Grid title={it.search.series} items={results.series} onOpenResult={recordCurrentQuery} />
              <PeopleStrip people={peopleWithCredits} onSelectPerson={handleSelectPerson} />
            </>
          )}
        </>
      )}
      {showTmdbHint && (
        <p className="mt-6 text-sm text-ink-muted">
          {it.search.peopleNoTmdbHint}
          <Link
            to="/settings/addons/tmdb"
            className="font-medium text-ink-primary underline decoration-line-strong underline-offset-4 hover:text-brand"
          >
            {it.search.peopleNoTmdbLink}
          </Link>
          .
        </p>
      )}
    </div>
  )
}
