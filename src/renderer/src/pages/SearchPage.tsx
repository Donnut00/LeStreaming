import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search as SearchIcon, SearchX } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview, SearchResults } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { PosterCard } from '../components/PosterCard'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Skeleton } from '../components/ui/Skeleton'

const DEBOUNCE_MS = 400

function Grid({ title, items }: { title: string; items: MetaPreview[] }): JSX.Element | null {
  if (items.length === 0) return null
  return (
    <section className="mb-10">
      <h2 className="mb-4 text-2xl font-bold">
        {title} <span className="text-text-muted">({items.length})</span>
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-x-5 gap-y-7">
        {items.map((m) => (
          <PosterCard key={m.id} meta={m} className="w-full" />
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
  const seq = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => inputRef.current?.focus(), [])

  // Query coming from the top-bar search box.
  useEffect(() => {
    setText(urlQuery)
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
  const empty = Boolean(results && results.movies.length === 0 && results.series.length === 0)
  const hasFailedProviders = Boolean(results?.failedProviders && results.failedProviders.length > 0)

  return (
    <div className="mx-auto max-w-[110rem]">
      <h1 className="mb-5 text-4xl font-extrabold">{it.search.title}</h1>
      <div className="relative mb-2">
        <SearchIcon className="pointer-events-none absolute left-5 top-1/2 h-7 w-7 -translate-y-1/2 text-text-muted" />
        <input
          ref={inputRef}
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={it.search.placeholder}
          aria-label={it.search.title}
          className="h-16 w-full rounded-2xl border border-white/15 bg-surface pl-16 pr-5 text-2xl placeholder:text-text-muted/60 focus:border-white/60"
        />
      </div>
      <p className="mb-8 text-base text-text-muted">{it.search.help}</p>

      {loading && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-5" aria-label={it.search.searching}>
          {Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="aspect-[2/3]" />)}
        </div>
      )}
      {!loading && error && (
        <EmptyState
          icon={<SearchX className="h-14 w-14" />}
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
        <EmptyState
          icon={<SearchX className="h-14 w-14" />}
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
          icon={<SearchX className="h-14 w-14" />}
          title={it.search.none}
          body={it.search.noneBody}
          action={
            <Button onClick={() => setRetryTick((t) => t + 1)}>{it.common.retry}</Button>
          }
        />
      )}
      {!loading && results && !empty && (
        <>
          {hasFailedProviders && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/15 px-5 py-3 text-base text-amber-200">
              <span>{it.search.partialError}</span>
              <Button onClick={() => setRetryTick((t) => t + 1)}>{it.common.retry}</Button>
            </div>
          )}
          <Grid title={it.search.movies} items={results.movies} />
          <Grid title={it.search.series} items={results.series} />
        </>
      )}
    </div>
  )
}
