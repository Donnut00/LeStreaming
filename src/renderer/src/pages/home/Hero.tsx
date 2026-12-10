import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Info, Play, Star } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaDetail, MetaPreview } from '@shared/types'
import { api } from '../../lib/api'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'

export function Hero({ item }: { item: MetaPreview | undefined }): JSX.Element {
  const navigate = useNavigate()
  const [detail, setDetail] = useState<MetaDetail | undefined>()

  useEffect(() => {
    setDetail(undefined)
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

  if (!item) return <Skeleton className="h-[28rem] w-full rounded-3xl" />

  const meta = detail ?? item
  const bg = detail?.background ?? item.background ?? item.poster
  const to = `/detail/${item.type}/${encodeURIComponent(item.id)}`
  const watch = (): void =>
    navigate(to, { state: item.type === 'movie' ? { autoplayVideoId: item.id } : { autoplayNext: true } })

  return (
    <div data-tour="home-hero" className="relative isolate overflow-hidden rounded-3xl bg-surface-2 shadow-2xl ring-1 ring-white/10">
      {bg && <img src={bg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover object-top" />}
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-bg via-bg/70 to-transparent" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-bg via-transparent to-black/20" />
      <div className="flex min-h-[28rem] max-w-3xl flex-col justify-end gap-4 p-10">
        <h1 className="text-5xl font-extrabold leading-tight tracking-tight drop-shadow-lg">{meta.name}</h1>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-lg text-text-primary/90">
          {meta.rating ? (
            <span className="flex items-center gap-1.5 font-semibold text-amber-300">
              <Star className="h-5 w-5 fill-current" />
              {meta.rating.toFixed(1).replace('.', ',')}
            </span>
          ) : null}
          {meta.year ? <span>{meta.year}</span> : null}
          <span>{item.type === 'movie' ? 'Film' : 'Serie'}</span>
          {meta.genres?.slice(0, 3).map((g) => <span key={g} className="text-text-muted">{g}</span>)}
        </div>
        {detail?.description && (
          <p className="line-clamp-3 max-w-2xl text-lg leading-relaxed text-text-primary/90">{detail.description}</p>
        )}
        <div className="mt-3 flex flex-wrap gap-4">
          <Button size="lg" variant="primary" icon={<Play className="h-6 w-6 fill-current" />} onClick={watch}>
            {it.home.heroPlay}
          </Button>
          <Button size="lg" icon={<Info className="h-6 w-6" />} onClick={() => navigate(to)}>
            {it.home.heroDetails}
          </Button>
        </div>
      </div>
    </div>
  )
}
