import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Info, Play, Star } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaDetail, MetaPreview } from '@shared/types'
import { api } from '../../lib/api'
import { formatRuntime } from '../../lib/format'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'

export function Hero({ item }: { item: MetaPreview | undefined }): JSX.Element {
  const navigate = useNavigate()
  const [detail, setDetail] = useState<MetaDetail | undefined>()
  const [logoBroken, setLogoBroken] = useState(false)

  useEffect(() => {
    setDetail(undefined)
    setLogoBroken(false)
    if (!item) return
    let alive = true
    api()
      .metaGet(item.type, item.id)
      .then((d) => alive && setDetail(d))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [item])

  if (!item) {
    return (
      <div
        className="relative -mt-16 h-[460px] w-full bg-panel lg:h-[58vh] lg:max-h-[620px]"
        aria-hidden="true"
      >
        <div className="app-container flex h-full flex-col justify-end pb-12 pt-28">
          <div className="flex max-w-xl flex-col gap-4">
            <Skeleton className="h-12 w-72 rounded-lg" />
            <Skeleton className="h-5 w-60 rounded-md" />
            <Skeleton className="h-14 w-full max-w-lg rounded-md" />
            <div className="mt-1 flex gap-3">
              <Skeleton className="h-12 w-36 rounded-lg" />
              <Skeleton className="h-12 w-36 rounded-lg" />
            </div>
          </div>
        </div>
      </div>
    )
  }

  const meta = detail ?? item
  const bg = detail?.background ?? item.background ?? item.poster
  const logo = detail?.logo && !logoBroken ? detail.logo : undefined
  const runtime = formatRuntime(detail?.runtimeMin)
  const to = `/detail/${item.type}/${encodeURIComponent(item.id)}`
  const watch = (): void =>
    navigate(to, { state: item.type === 'movie' ? { autoplayVideoId: item.id } : { autoplayNext: true } })

  const metaParts: JSX.Element[] = []
  if (meta.rating) {
    metaParts.push(
      <span key="rating" className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-semantic-warn">
        <Star className="h-4 w-4 fill-current" aria-hidden="true" />
        {meta.rating.toFixed(1).replace('.', ',')}
      </span>
    )
  }
  if (meta.year) {
    metaParts.push(
      <span key="year" className="font-mono tabular-nums text-ink-primary/90">
        {meta.year}
      </span>
    )
  }
  metaParts.push(
    <span key="type" className="text-ink-primary/90">
      {item.type === 'movie' ? 'Film' : 'Serie'}
    </span>
  )
  if (runtime) {
    metaParts.push(
      <span key="runtime" className="font-mono tabular-nums text-ink-muted">
        {runtime}
      </span>
    )
  }
  if (meta.genres && meta.genres.length > 0) {
    metaParts.push(
      <span key="genres" className="text-ink-muted">
        {meta.genres.slice(0, 3).join(' · ')}
      </span>
    )
  }

  return (
    <section
      data-tour="home-hero"
      aria-label={meta.name}
      className="relative isolate -mt-16 min-h-[460px] w-full overflow-hidden bg-panel lg:h-[58vh] lg:max-h-[620px]"
    >
      {bg && (
        <img
          src={bg}
          alt=""
          width={1920}
          height={1080}
          fetchPriority="high"
          className="absolute inset-0 -z-20 h-full w-full object-cover object-top"
        />
      )}
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-canvas via-[rgba(13,13,14,0.75)] to-transparent" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-canvas via-[rgba(13,13,14,0.35)] to-transparent" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-black/55 via-transparent to-transparent" />

      <div className="app-container relative z-10 flex h-full flex-col justify-end pb-12 pt-28">
        <div className="flex max-w-xl flex-col gap-3.5">
          {logo ? (
            <>
              <h1 className="sr-only">{meta.name}</h1>
              <img
                src={logo}
                alt={meta.name}
                onError={() => setLogoBroken(true)}
                className="max-h-24 w-auto max-w-[min(26rem,85%)] object-contain object-left drop-shadow-[0_4px_20px_rgba(0,0,0,0.75)]"
              />
            </>
          ) : (
            <h1 className="font-display text-[clamp(2rem,3.2vw,3rem)] font-bold leading-[1.12] tracking-[-0.025em] text-ink-primary">
              {meta.name}
            </h1>
          )}

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-medium">
            {metaParts.map((part, idx) => (
              <span key={part.key ?? idx} className="inline-flex items-center gap-2.5">
                {idx > 0 && <span className="text-ink-subtle" aria-hidden="true">·</span>}
                {part}
              </span>
            ))}
          </div>

          {detail?.description && (
            <p className="line-clamp-3 max-w-[60ch] text-base leading-relaxed text-ink-primary/90">
              {detail.description}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button
              size="lg"
              variant="hero"
              icon={<Play className="h-5 w-5 fill-current" aria-hidden="true" />}
              onClick={watch}
            >
              {it.common.play}
            </Button>
            <Button
              size="lg"
              variant="secondary"
              icon={<Info className="h-5 w-5" aria-hidden="true" />}
              onClick={() => navigate(to)}
            >
              {it.home.heroMoreInfo}
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}
