import { useState, type ReactNode } from 'react'
import { ArrowRight, Check, Clapperboard, Lightbulb } from 'lucide-react'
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
    <div className="mx-auto flex w-full max-w-3xl animate-fade-in flex-col gap-6">
      <h1 className="text-4xl font-extrabold leading-tight">{title}</h1>
      <p className="text-xl leading-relaxed text-text-muted">{body}</p>
      {children}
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
    <div className="flex h-screen flex-col overflow-y-auto bg-gradient-to-b from-surface via-bg to-bg px-8 pt-10">
      <div className="mx-auto mb-8 flex w-full max-w-3xl items-center justify-between">
        <div className="flex items-center gap-3 text-2xl font-bold text-accent">
          <Clapperboard className="h-8 w-8" /> {it.appName}
        </div>
        <div className="text-lg text-text-muted">{it.onboarding.step(index + 1, STEPS.length)}</div>
      </div>
      <div className="mx-auto mb-10 flex w-full max-w-3xl gap-2" aria-hidden="true">
        {STEPS.map((s, i) => (
          <div key={s} className={`h-2 flex-1 rounded-full ${i <= index ? 'bg-accent' : 'bg-white/15'}`} />
        ))}
      </div>

      <div className="flex-1 pb-6">
        {step === 'welcome' && (
          <Frame title={it.onboarding.welcomeTitle} body={it.onboarding.welcomeBody}>
            <Button size="lg" variant="primary" className="self-start" icon={<ArrowRight className="h-6 w-6" />} onClick={go}>
              {it.onboarding.start}
            </Button>
          </Frame>
        )}
        {step === 'tips' && (
          <Frame title={it.onboarding.tipsTitle} body={it.onboarding.tipsBody}>
            <div className="flex flex-wrap gap-4">
              <Button size="lg" variant="primary" icon={<Lightbulb className="h-6 w-6" />} onClick={() => setTips(true)}>
                {it.onboarding.tipsYes}
              </Button>
              <Button size="lg" onClick={() => setTips(false)}>{it.onboarding.tipsNo}</Button>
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
              <div className="rounded-xl bg-red-500/15 p-4 text-lg text-red-200" role="alert">
                {finishError}
              </div>
            )}
            <Button
              size="lg"
              variant="primary"
              loading={finishing}
              className="self-start"
              icon={<Check className="h-6 w-6" />}
              onClick={() => void finish()}
            >
              {finishError ? it.common.retry : it.onboarding.finish}
            </Button>
          </Frame>
        )}
      </div>

      {optional && (
        <div className="sticky bottom-0 -mx-8 mt-10 border-t border-white/10 bg-bg/95 px-8 py-4 backdrop-blur">
          <div className="mx-auto flex w-full max-w-3xl justify-between">
          <Button variant="ghost" onClick={() => setIndex((i) => Math.max(0, i - 1))}>{it.common.back}</Button>
          <Button size="lg" onClick={go}>{it.onboarding.skipStep}</Button>
          </div>
        </div>
      )}
    </div>
  )
}
