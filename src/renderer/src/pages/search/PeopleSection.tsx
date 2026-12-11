import { useState } from 'react'
import { User } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview, PersonMatch } from '@shared/types'
import { PosterCard } from '../../components/PosterCard'

function Avatar({ person, size }: { person: PersonMatch; size: 'lg' | 'sm' }): JSX.Element {
  const [broken, setBroken] = useState(false)
  const px = size === 'lg' ? 72 : 32
  const boxClass = size === 'lg' ? 'h-[4.5rem] w-[4.5rem]' : 'h-8 w-8'
  const iconClass = size === 'lg' ? 'h-8 w-8' : 'h-4 w-4'
  return person.photo && !broken ? (
    <img
      src={person.photo}
      alt=""
      width={px}
      height={px}
      loading="lazy"
      onError={() => setBroken(true)}
      className={`${boxClass} shrink-0 rounded-full border border-line object-cover`}
    />
  ) : (
    <span
      className={`flex ${boxClass} shrink-0 items-center justify-center rounded-full border border-line bg-elevated text-ink-subtle`}
      aria-hidden="true"
    >
      <User className={iconClass} />
    </span>
  )
}

function PersonGrid({
  id,
  title,
  items,
  emptyText,
  onOpenResult
}: {
  id: string
  title: string
  items: MetaPreview[]
  emptyText: string
  onOpenResult?: () => void
}): JSX.Element {
  return (
    <section className="mb-10" aria-labelledby={id}>
      <h3 id={id} className="mb-4 flex items-baseline gap-2 font-display text-[1.375rem] font-semibold tracking-tight text-ink-primary">
        <span>{title}</span>
        <span className="font-mono text-base font-medium tabular-nums text-ink-muted">({items.length})</span>
      </h3>
      {items.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-5 gap-y-7">
          {items.map((m) => (
            <PosterCard key={m.id} meta={m} className="w-full" contextMenu onOpen={onOpenResult} />
          ))}
        </div>
      ) : (
        <p className="text-base text-ink-muted">{emptyText}</p>
      )}
    </section>
  )
}

export function PersonModeView({
  person,
  otherPeople,
  onSelectPerson,
  onOpenResult
}: {
  person: PersonMatch
  otherPeople: PersonMatch[]
  onSelectPerson: (id: string) => void
  onOpenResult?: () => void
}): JSX.Element {
  return (
    <div>
      <div className="mb-8 flex items-center gap-5 border-b border-line pb-6">
        <Avatar person={person} size="lg" />
        <div className="min-w-0">
          {person.similarity < 1 && (
            <p className="text-sm font-medium text-ink-muted">{it.homeFx.peopleMaybe}</p>
          )}
          <h2 className="truncate font-display text-2xl font-bold tracking-tight text-ink-primary">
            {person.name}
          </h2>
          <p className="mt-1 font-mono text-sm tabular-nums text-ink-muted">
            {it.homeFx.peopleCounts(person.movies.length, person.series.length)}
          </p>
        </div>
      </div>

      <PersonGrid
        id="person-movies-title"
        title={it.search.movies}
        items={person.movies}
        emptyText={it.homeFx.peopleNoMovies}
        onOpenResult={onOpenResult}
      />
      <PersonGrid
        id="person-series-title"
        title={it.search.series}
        items={person.series}
        emptyText={it.homeFx.peopleNoSeries}
        onOpenResult={onOpenResult}
      />

      {otherPeople.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-2.5">
          {otherPeople.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPerson(p.id)}
              className="inline-flex items-center gap-2 rounded-full border border-line bg-panel py-1.5 pl-1.5 pr-3.5 text-sm font-medium text-ink-secondary transition-colors duration-150 hover:border-line-strong hover:bg-elevated hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Avatar person={p} size="sm" />
              <span>{it.homeFx.peopleSearchInstead(p.name)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function PeopleStrip({
  people,
  onSelectPerson
}: {
  people: PersonMatch[]
  onSelectPerson: (id: string) => void
}): JSX.Element | null {
  if (people.length === 0) return null
  return (
    <section className="mb-10" aria-labelledby="search-people-strip-title">
      <h2 id="search-people-strip-title" className="mb-3.5 font-display text-[1.375rem] font-semibold tracking-tight text-ink-primary">
        {it.homeFx.peopleTitle}
      </h2>
      <div className="flex flex-wrap gap-3">
        {people.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelectPerson(p.id)}
            className="inline-flex items-center gap-2.5 rounded-full border border-line bg-panel py-1.5 pl-1.5 pr-4 text-base font-medium text-ink-primary transition-colors duration-150 hover:border-line-strong hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Avatar person={p} size="sm" />
            <span>{p.name}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
