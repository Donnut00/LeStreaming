import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search as SearchIcon, SearchX } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview, SearchResults } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { PosterCard } from '../components/PosterCard'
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
  const [results, setResults] = useState<SearchResults | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
    const q = urlQuery.trim()
    if (q.length < 2) {
      setResults(null)
      setLoading(false)
      setError(null)
      return
    }
    const my = ++seq.current
    setLoading(true)
    setError(null)
    api()
      .search(q)
      .then((r) => seq.current === my && setResults(r))
      .catch((e) => {
        if (seq.current === my) {
          setResults(null)
          setError(errorMessage(e, it.search.error))
        }
      })
      .finally(() => seq.current === my && setLoading(false))
  }, [urlQuery])

  const empty = results && results.movies.length === 0 && results.series.length === 0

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
      {error && <EmptyState icon={<SearchX className="h-14 w-14" />} title={it.search.error} body={error} />}
      {!loading && empty && (
        <EmptyState icon={<SearchX className="h-14 w-14" />} title={it.search.none} body={it.search.noneBody} />
      )}
      {!loading && results && (
        <>
          <Grid title={it.search.movies} items={results.movies} />
          <Grid title={it.search.series} items={results.series} />
        </>
      )}
    </div>
  )
}
