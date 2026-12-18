import { useEffect } from 'react'
import { FolderOpen } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { TextSize } from '@shared/types'
import { errorMessage } from '../../lib/api'
import { useSettings } from '../../store/settingsStore'
import { useSettingSaver } from '../../hooks/useSettingSaver'
import { Field, FieldGroup } from '../../components/ui/Field'
import { Toggle } from '../../components/ui/Toggle'
import { Button } from '../../components/ui/Button'
import { useDownloadsStore } from '../../store/downloadsStore'
import { useSearchHistory } from '../../store/searchHistory'
import { toast } from '../../store/toastStore'
import { SectionTitle } from './SectionTitle'

const SIZES: Array<{ id: TextSize; label: string; sample: string }> = [
  { id: 'normal', label: it.settings.textNormal, sample: 'text-sm' },
  { id: 'large', label: it.settings.textLarge, sample: 'text-base' },
  { id: 'xlarge', label: it.settings.textXLarge, sample: 'text-lg' }
]

export function GeneralSection(): JSX.Element {
  const settings = useSettings((s) => s.settings)
  const save = useSettingSaver()
  const historyCount = useSearchHistory((s) => s.items.length)
  const clearHistory = useSearchHistory((s) => s.clear)
  const defaultDir = useDownloadsStore((s) => s.defaultDir)
  useEffect(() => useDownloadsStore.getState().init(), [])
  const chooseDir = async (): Promise<void> => {
    try {
      const chosen = await window.api.dialogsOpenDirectory({
        title: it.settings.downloadDirDialogTitle,
        defaultPath: settings.downloadDir || defaultDir || undefined
      })
      if (chosen) void save({ downloadDir: chosen })
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle title={it.settings.general} />
      <FieldGroup>
        <Field inline grouped label={it.settings.textSize} description={it.settings.textSizeHelp}>
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-line bg-canvas p-1">
            {SIZES.map((s) => {
              const active = settings.ui.textSize === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void save({ ui: { textSize: s.id } })}
                  className={`min-h-[44px] rounded-md border px-3.5 py-1.5 font-medium transition duration-150 ease-out ${s.sample} ${
                    active
                      ? 'border-line-strong bg-elevated text-ink-primary'
                      : 'border-transparent text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {s.label}
                </button>
              )
            })}
          </div>
        </Field>
        <Field inline grouped label={it.settings.tutorials} description={it.settings.tutorialsHelp}>
          <Toggle
            label={it.settings.tutorials}
            checked={settings.tutorials.enabled}
            onChange={(v) => void save({ tutorials: { enabled: v } })}
          />
        </Field>
        <Field inline grouped label={it.settings.tutorialsReset} description={it.settings.tutorialsResetHelp}>
          <Button
            onClick={async () => {
              // Deep-merge cannot delete keys, so flip every seen flag to false.
              const reset = Object.fromEntries(Object.keys(settings.tutorials.seen).map((k) => [k, false]))
              if (await save({ tutorials: { enabled: true, seen: reset } }, true)) {
                toast.success(it.settings.tutorialsResetDone)
              }
            }}
          >
            {it.settings.tutorialsReset}
          </Button>
        </Field>
        <Field inline grouped label={it.settings.searchHistory} description={it.settings.searchHistoryHelp}>
          <Button
            disabled={historyCount === 0}
            onClick={() => {
              clearHistory()
              toast.success(it.settings.searchHistoryCleared)
            }}
          >
            {it.settings.searchHistoryClear}
          </Button>
        </Field>
        <Field label={it.settings.downloadDir} help={it.settings.downloadDirHelp}>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink-primary">
              {settings.downloadDir || defaultDir}
            </code>
            {!settings.downloadDir && (
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-ink-muted">{it.settings.downloadDirDefault}</span>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => void chooseDir()}>{it.settings.downloadDirChoose}</Button>
            <Button disabled={!settings.downloadDir} onClick={() => void save({ downloadDir: '' })}>{it.settings.downloadDirReset}</Button>
            <Button icon={<FolderOpen className="h-4 w-4" />} onClick={() => void window.api.downloadsOpenFolder().catch((err) => toast.error(errorMessage(err)))}>{it.downloads.openFolder}</Button>
          </div>
        </Field>
      </FieldGroup>
    </div>
  )
}