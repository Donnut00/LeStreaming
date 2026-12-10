import { useState, type ReactNode } from 'react'
import { ArrowRight, Check, Lightbulb, Play } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { errorMessage } from '../lib/api'
import { useSettings } from '../store/settingsStore'
import { Button } from '../components/ui/Button'
import { DebridKeyForm } from '../components/forms/DebridKeyForm'
import { AioImportForm } from '../components/forms/AioImportForm'
import { TmdbKeyForm } from '../components/forms/TmdbKeyForm'

const STEPS = ['welcome', 'tips', 'debrid', 'aio', 'tmdb', 'done'] as const
type StepId = (typeof STEPS)[number]

function Frame({ title, body, children }: { title: string; body: string; children?: ReactNode }): JSX.Element {
  return (
    <div className="animate-fade-in rounded-xl border border-line bg-panel p-7 md:p-8">
      <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-ink-primary">
        {title}
      </h1>
      <p className="mt-2 max-w-[60ch] text-base leading-relaxed text-ink-muted">{body}</p>
      {children && <div className="mt-6 flex flex-col gap-5">{children}</div>}
    </div>
  )
}

export function OnboardingPage(): JSX.Element {
  const update = useSettings((s) => s.update)
  const [index, setIndex] = useState(0)
  const [finishing, setFinishing] = useState(false)
  const [finishError, setFinishError] = useState<string | null>(null)
  const step: StepId = STEPS[index]
  const go = (): void => setIndex((i) => Math.min(STEPS.length - 1, i + 1))
  /** Advances only if the user is still on `expected`, preventing double-advances from late callbacks after Skip. */
  const goFrom = (expected: StepId): void =>
    setIndex((i) => (STEPS[i] === expected ? Math.min(STEPS.length - 1, i + 1) : i))
  const optional = step === 'debrid' || step === 'aio' || step === 'tmdb'

  const setTips = (enabled: boolean): void => {
    void update({ tutorials: { enabled } }).catch(() => undefined)
    goFrom('tips')
  }
  const finish = async (): Promise<void> => {
    if (finishing) return
    setFinishing(true)
    setFinishError(null)
    try {
      await update({ onboardingCompleted: true }, { optimistic: false })
    } catch (e) {
      setFinishError(errorMessage(e, it.settings.saveError))
    } finally {
      setFinishing(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center overflow-y-auto bg-canvas px-6 py-10">
      <div className="w-full max-w-2xl">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-ink-primary">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-brand-ink"
              aria-hidden="true"
            >
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </span>
            <span>{it.appName}</span>
          </div>
          <div className="font-mono text-sm font-medium tabular-nums text-ink-muted">
            {it.onboarding.step(index + 1, STEPS.length)}
          </div>
        </div>

        <div className="mb-8 flex gap-1.5" aria-hidden="true">
          {STEPS.map((s, i) => (
            <div
              key={s}
              className={`h-1.5 flex-1 rounded-full transition-colors duration-150 ease-out ${
                i <= index ? 'bg-brand' : 'bg-elevated'
              }`}
            />
          ))}
        </div>

        <div>
          {step === 'welcome' && (
            <Frame title={it.onboarding.welcomeTitle} body={it.onboarding.welcomeBody}>
              <Button
                size="lg"
                variant="primary"
                className="self-start"
                icon={<ArrowRight className="h-5 w-5" />}
                onClick={go}
              >
                {it.onboarding.start}
              </Button>
            </Frame>
          )}
          {step === 'tips' && (
            <Frame title={it.onboarding.tipsTitle} body={it.onboarding.tipsBody}>
              <div className="flex flex-wrap gap-3">
                <Button
                  size="lg"
                  variant="primary"
                  icon={<Lightbulb className="h-5 w-5" />}
                  onClick={() => setTips(true)}
                >
                  {it.onboarding.tipsYes}
                </Button>
                <Button size="lg" onClick={() => setTips(false)}>
                  {it.onboarding.tipsNo}
                </Button>
              </div>
            </Frame>
          )}
          {step === 'debrid' && (
            <Frame title={it.onboarding.debridTitle} body={it.onboarding.debridBody}>
              <DebridKeyForm onSaved={(ok) => ok && goFrom('debrid')} />
            </Frame>
          )}
          {step === 'aio' && (
            <Frame title={it.onboarding.aioTitle} body={it.onboarding.aioBody}>
              <AioImportForm onDone={() => goFrom('aio')} />
            </Frame>
          )}
          {step === 'tmdb' && (
            <Frame title={it.onboarding.tmdbTitle} body={it.onboarding.tmdbBody}>
              <TmdbKeyForm onSaved={() => goFrom('tmdb')} />
            </Frame>
          )}
          {step === 'done' && (
            <Frame title={it.onboarding.doneTitle} body={it.onboarding.doneBody}>
              {finishError && (
                <div
                  className="rounded-lg border border-semantic-danger/30 bg-canvas px-4 py-3 text-base text-semantic-danger"
                  role="alert"
                >
                  {finishError}
                </div>
              )}
              <Button
                size="lg"
                variant="primary"
                loading={finishing}
                className="self-start"
                icon={<Check className="h-5 w-5" />}
                onClick={() => void finish()}
              >
                {finishError ? it.common.retry : it.onboarding.finish}
              </Button>
            </Frame>
          )}
        </div>

        {optional && (
          <div className="mt-5 flex items-center justify-between gap-4">
            <Button variant="ghost" onClick={() => setIndex((i) => Math.max(0, i - 1))}>
              {it.common.back}
            </Button>
            <Button variant="secondary" onClick={go}>
              {it.onboarding.skipStep}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
