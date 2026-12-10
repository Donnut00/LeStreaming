import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { it } from '@shared/i18n/it'

export function Synopsis({ text }: { text: string }): JSX.Element {
  const paragraph = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)

  useEffect(() => {
    const el = paragraph.current
    if (!el || expanded) return
    const measure = (): void => setOverflows(el.scrollHeight > el.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [text, expanded])

  return (
    <div className="max-w-[60ch]">
      <p ref={paragraph} id="detail-synopsis" className={`leading-relaxed ${expanded ? '' : 'line-clamp-3'}`}>
        {text}
      </p>
      {(expanded || overflows) && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="detail-synopsis"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg pr-2 text-sm font-semibold text-ink-primary transition-colors hover:text-white hover:underline"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? it.detail.lessSynopsis : it.detail.moreSynopsis}
          <ChevronDown aria-hidden="true" className={`h-4 w-4 ${expanded ? 'rotate-180' : ''}`} />
        </button>
      )}
    </div>
  )
}
