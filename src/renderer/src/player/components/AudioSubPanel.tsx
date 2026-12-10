import { useState } from 'react'
import { Check, Loader2, RotateCcw, Search, Sliders, Subtitles, Volume2, X } from 'lucide-react'
import type { MediaTrack, SubStyle, SubtitleCandidate } from '@shared/types'
import { formatChannels, formatSubDelayLabel } from '../playerLogic'
import { getLanguageNameIt, playerStrings } from '../strings'

interface AudioSubPanelProps {
  audioTracks: MediaTrack[]
  subTracks: MediaTrack[]
  selectedAid: number | null
  selectedSid: number | null
  subDelay: number
  subStyle: SubStyle
  externalSubs: SubtitleCandidate[]
  searchingSubs: boolean
  searchDone: boolean
  onSelectAudio: (aid: number) => void
  onSelectSub: (sid: number | null) => void
  onSearchMoreSubs: () => void
  onAddExternalSub: (sub: SubtitleCandidate) => void
  onAdjustDelay: (deltaSec: number) => void
  onResetDelay: () => void
  onChangeStyle: (patch: Partial<SubStyle>) => void
  onClose: () => void
}

const TEXT_COLORS = ['#FFFFFF', '#FFE600', '#00E5FF', '#7CFF6B', '#FF9E44']
const BACK_COLORS = ['#000000', '#161626', '#2B2B2B', '#FFFFFF']

type TabKey = 'tracks' | 'style'

export function AudioSubPanel({
  audioTracks,
  subTracks,
  selectedAid,
  selectedSid,
  subDelay,
  subStyle,
  externalSubs,
  searchingSubs,
  searchDone,
  onSelectAudio,
  onSelectSub,
  onSearchMoreSubs,
  onAddExternalSub,
  onAdjustDelay,
  onResetDelay,
  onChangeStyle,
  onClose
}: AudioSubPanelProps): JSX.Element {
  const [tab, setTab] = useState<TabKey>('tracks')

  const hexToRgba = (hex: string, alpha: number): string => {
    const clean = hex.replace('#', '')
    const r = parseInt(clean.slice(0, 2), 16) || 0
    const g = parseInt(clean.slice(2, 4), 16) || 0
    const b = parseInt(clean.slice(4, 6), 16) || 0
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute bottom-28 right-8 z-30 flex max-h-[75vh] w-[680px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#12121a]/95 text-white shadow-2xl backdrop-blur-xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setTab('tracks')}
            className={`flex items-center gap-2 rounded-xl px-4 py-3 text-base font-semibold transition ${
              tab === 'tracks'
                ? 'bg-accent text-white'
                : 'bg-white/10 text-white/80 hover:bg-white/20'
            }`}
          >
            <Subtitles className="h-5 w-5" />
            {playerStrings.audioAndSubs}
          </button>
          <button
            type="button"
            onClick={() => setTab('style')}
            className={`flex items-center gap-2 rounded-xl px-4 py-3 text-base font-semibold transition ${
              tab === 'style'
                ? 'bg-accent text-white'
                : 'bg-white/10 text-white/80 hover:bg-white/20'
            }`}
          >
            <Sliders className="h-5 w-5" />
            {playerStrings.styleSection}
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={playerStrings.close}
          className="flex h-12 w-12 items-center justify-center rounded-full text-white/75 hover:bg-white/15 hover:text-white"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      {tab === 'tracks' ? (
        <div className="flex flex-1 flex-col overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Audio tracks */}
            <div>
              <div className="mb-3 flex items-center gap-2 text-base font-bold uppercase tracking-wider text-white/60">
                <Volume2 className="h-4 w-4" />
                {playerStrings.audioSection}
              </div>
              {audioTracks.length === 0 ? (
                <p className="rounded-xl bg-white/5 px-4 py-3 text-base text-white/60">
                  {playerStrings.noAudioTracks}
                </p>
              ) : (
                <div className="space-y-2">
                  {audioTracks.map((track) => {
                    const active = track.id === selectedAid
                    const langName = getLanguageNameIt(track.lang)
                    const ch = formatChannels(track.channels)
                    const meta = [track.codec?.toUpperCase(), ch].filter(Boolean).join(' · ')
                    return (
                      <button
                        key={track.id}
                        type="button"
                        onClick={() => onSelectAudio(track.id)}
                        className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left transition ${
                          active
                            ? 'bg-accent/25 ring-2 ring-accent'
                            : 'bg-white/5 hover:bg-white/15'
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="truncate text-base font-semibold">
                            {langName}
                            {track.title && track.title.toLowerCase() !== langName.toLowerCase()
                              ? ` — ${track.title}`
                              : ''}
                          </div>
                          {meta && <div className="text-base text-white/65">{meta}</div>}
                        </div>
                        {active && <Check className="h-5 w-5 shrink-0 text-accent" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Subtitle tracks */}
            <div>
              <div className="mb-3 flex items-center gap-2 text-base font-bold uppercase tracking-wider text-white/60">
                <Subtitles className="h-4 w-4" />
                {playerStrings.subsSection}
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => onSelectSub(null)}
                  className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left transition ${
                    selectedSid === null
                      ? 'bg-accent/25 ring-2 ring-accent'
                      : 'bg-white/5 hover:bg-white/15'
                  }`}
                >
                  <span className="text-base font-semibold">{playerStrings.noSubtitles}</span>
                  {selectedSid === null && <Check className="h-5 w-5 shrink-0 text-accent" />}
                </button>

                {subTracks.map((track) => {
                  const active = track.id === selectedSid
                  const langName = getLanguageNameIt(track.lang)
                  const sourceBadge = track.external
                    ? track.title || playerStrings.externalBadge
                    : playerStrings.embeddedBadge
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => onSelectSub(track.id)}
                      className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left transition ${
                        active
                          ? 'bg-accent/25 ring-2 ring-accent'
                          : 'bg-white/5 hover:bg-white/15'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate text-base font-semibold">
                          {langName}
                          {!track.external && track.title ? ` — ${track.title}` : ''}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-base text-white/65">
                          <span className="rounded bg-white/10 px-2 py-0.5">
                            {sourceBadge}
                          </span>
                          {track.forced && (
                            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-200">
                              {playerStrings.forcedBadge}
                            </span>
                          )}
                        </div>
                      </div>
                      {active && <Check className="h-5 w-5 shrink-0 text-accent" />}
                    </button>
                  )
                })}

                <button
                  type="button"
                  disabled={searchingSubs}
                  onClick={onSearchMoreSubs}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-base font-semibold transition hover:bg-white/20 disabled:opacity-60"
                >
                  {searchingSubs ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      {playerStrings.searchingSubs}
                    </>
                  ) : (
                    <>
                      <Search className="h-5 w-5" />
                      {playerStrings.searchMoreSubs}
                    </>
                  )}
                </button>

                {searchDone && externalSubs.length === 0 && !searchingSubs && (
                  <p className="text-center text-base text-white/60">
                    {playerStrings.noExternalSubsFound}
                  </p>
                )}

                {externalSubs.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
                    <div className="text-base font-bold uppercase tracking-wider text-white/55">
                      {playerStrings.externalSubsResults}
                    </div>
                    {externalSubs.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => onAddExternalSub(sub)}
                        className="flex w-full items-center justify-between rounded-xl bg-white/5 px-4 py-3.5 text-left transition hover:bg-white/15"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="truncate text-base font-semibold">
                            {getLanguageNameIt(sub.lang)}
                            {sub.label ? ` — ${sub.label}` : ''}
                          </div>
                          <div className="truncate text-base text-white/60">
                            {sub.addonName ?? playerStrings.externalBadge}
                            {sub.isHashMatch ? ' · corrispondenza esatta' : ''}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Subtitle sync section */}
          <div className="mt-6 rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-base font-bold uppercase tracking-wider text-white/70">
                {playerStrings.syncSection}
              </span>
              <span className="text-base font-semibold text-white">
                {formatSubDelayLabel(subDelay)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onAdjustDelay(-0.5)}
                className="flex-1 rounded-xl bg-white/10 px-4 py-3 text-base font-bold transition hover:bg-white/20"
              >
                {playerStrings.delayMinus}
              </button>
              <button
                type="button"
                onClick={onResetDelay}
                className="flex items-center justify-center gap-2 rounded-xl bg-white/10 px-5 py-3 text-base font-semibold transition hover:bg-white/20"
              >
                <RotateCcw className="h-4 w-4" />
                {playerStrings.delayReset}
              </button>
              <button
                type="button"
                onClick={() => onAdjustDelay(0.5)}
                className="flex-1 rounded-xl bg-white/10 px-4 py-3 text-base font-bold transition hover:bg-white/20"
              >
                {playerStrings.delayPlus}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Subtitle style tab */
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-6">
          {/* Live preview */}
          <div className="relative flex h-32 items-end justify-center overflow-hidden rounded-xl bg-gradient-to-b from-slate-700/60 via-slate-800/80 to-black p-4 ring-1 ring-white/15">
            <div
              className="rounded px-3 py-1 text-center font-semibold leading-snug transition-all"
              style={{
                fontSize: `${Math.round(18 * subStyle.scale)}px`,
                color: hexToRgba(subStyle.color, subStyle.opacity),
                backgroundColor:
                  subStyle.backOpacity > 0
                    ? hexToRgba(subStyle.backColor, subStyle.backOpacity)
                    : 'transparent',
                textShadow:
                  subStyle.backOpacity <= 0 ? '0 2px 4px rgba(0,0,0,0.95)' : 'none',
                marginBottom: `${Math.max(0, Math.min(48, (100 - subStyle.posPercent) * 1.1))}px`
              }}
            >
              <div>{playerStrings.subPreviewLine1}</div>
              <div>{playerStrings.subPreviewLine2}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Size */}
            <label className="flex flex-col gap-2">
              <div className="flex justify-between text-base font-semibold">
                <span>{playerStrings.subSize}</span>
                <span className="text-white/70">{Math.round(subStyle.scale * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={2.0}
                step={0.05}
                value={subStyle.scale}
                onChange={(e) => onChangeStyle({ scale: Number(e.target.value) })}
                className="h-11 w-full cursor-pointer accent-accent"
              />
            </label>

            {/* Vertical position */}
            <label className="flex flex-col gap-2">
              <div className="flex justify-between text-base font-semibold">
                <span>{playerStrings.subPosition}</span>
                <span className="text-white/70">{Math.round(subStyle.posPercent)}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={100}
                step={1}
                value={subStyle.posPercent}
                onChange={(e) => onChangeStyle({ posPercent: Number(e.target.value) })}
                className="h-11 w-full cursor-pointer accent-accent"
              />
            </label>

            {/* Text color */}
            <div className="flex flex-col gap-2">
              <span className="text-base font-semibold">{playerStrings.subTextColor}</span>
              <div className="flex items-center gap-3">
                {TEXT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onChangeStyle({ color: hex })}
                    aria-label={hex}
                    className={`h-12 w-12 rounded-full border-2 transition ${
                      subStyle.color.toUpperCase() === hex
                        ? 'scale-110 border-accent ring-2 ring-white'
                        : 'border-white/30 hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {/* Text opacity */}
            <label className="flex flex-col gap-2">
              <div className="flex justify-between text-base font-semibold">
                <span>{playerStrings.subTextOpacity}</span>
                <span className="text-white/70">{Math.round(subStyle.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={1}
                step={0.05}
                value={subStyle.opacity}
                onChange={(e) => onChangeStyle({ opacity: Number(e.target.value) })}
                className="h-11 w-full cursor-pointer accent-accent"
              />
            </label>

            {/* Background color */}
            <div className="flex flex-col gap-2">
              <span className="text-base font-semibold">{playerStrings.subBackColor}</span>
              <div className="flex items-center gap-3">
                {BACK_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onChangeStyle({ backColor: hex })}
                    aria-label={hex}
                    className={`h-12 w-12 rounded-full border-2 transition ${
                      subStyle.backColor.toUpperCase() === hex
                        ? 'scale-110 border-accent ring-2 ring-white'
                        : 'border-white/30 hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {/* Background opacity */}
            <label className="flex flex-col gap-2">
              <div className="flex justify-between text-base font-semibold">
                <span>{playerStrings.subBackOpacity}</span>
                <span className="text-white/70">{Math.round(subStyle.backOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={subStyle.backOpacity}
                onChange={(e) => onChangeStyle({ backOpacity: Number(e.target.value) })}
                className="h-11 w-full cursor-pointer accent-accent"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
