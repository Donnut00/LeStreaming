import { useState } from 'react'
import { User } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview, PersonMatch } from '@shared/types'
import { ScrollRow } from '../../components/Row'
import { PosterCard } from '../../components/PosterCard'

const MAX_PEOPLE = 3
const MAX_TITLES = 60

/** Movies first, then series, without duplicates. */
function titlesOf(p: PersonMatch): MetaPreview[] {
  const seen = new Set<string>()
  const out: MetaPreview[] = []
  for (const m of [...p.movies, ...p.series]) {
    if (seen.has(m.id)) continue
    seen.add(m.id)
    out.push(m)
    if (out.length >= MAX_TITLES) break
  }
  return out
}

function Avatar({ person }: { person: PersonMatch }): JSX.Element {
  const [broken, setBroken] = useState(false)
  return person.photo && !broken ? (
    <img
      src={person.photo}
      alt=""
      width={56}
      height={56}
      loading="lazy"
      onError={() => setBroken(true)}
      className="h-14 w-14 shrink-0 rounded-full border border-line object-cover"
    />
  ) : (
    <span
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-line bg-elevated text-ink-subtle"
      aria-hidden="true"
    >
      <User className="h-6 w-6" />
    </span>
  )
}

/** Cast matches for the query (also typo-tolerant): the person, then the titles they appear in. */
export function PeopleSection({ people }: { people: PersonMatch[] }): JSX.Element | null {
  const shown = people.filter((p) => p.movies.length + p.series.length > 0).slice(0, MAX_PEOPLE)
  if (shown.length === 0) return null
  return (
    <section className="mb-10" aria-labelledby="search-people-title">
      <h2 id="search-people-title" className="mb-5 font-display text-[1.375rem] font-semibold tracking-tight text-ink-primary">
        {it.homeFx.peopleTitle}
      </h2>
      <div className="flex flex-col gap-8">
        {shown.map((p) => {
          const titles = titlesOf(p)
          return (
            <ScrollRow
              key={p.id}
              title={p.name}
              header={
                <div className="flex min-w-0 items-center gap-3.5">
                  <Avatar person={p} />
                  <div className="min-w-0">
                    {p.similarity < 1 && <p className="text-sm text-ink-muted">{it.homeFx.peopleMaybe}</p>}
                    <h3 className="truncate font-display text-lg font-semibold leading-tight text-ink-primary">{p.name}</h3>
                    <p className="font-mono text-sm tabular-nums text-ink-muted">{it.homeFx.peopleTitlesCount(titles.length)}</p>
                  </div>
                </div>
              }
            >
              {titles.map((m) => (
                <PosterCard key={m.id} meta={m} contextMenu />
              ))}
            </ScrollRow>
          )
        })}
      </div>
    </section>
  )
}

/** Strong name match (or nothing else to show): people go above the regular results. */
export function peopleFirst(people: PersonMatch[], hasTitleResults: boolean): boolean {
  if (!hasTitleResults) return true
  return people.some((p) => p.similarity >= 0.8)
}
