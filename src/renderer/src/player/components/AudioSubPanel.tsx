import { useRef } from 'react'
import { ArrowLeft, Check, Loader2, RotateCcw, Search, Settings2, X } from 'lucide-react'
import type { MediaTrack, SubStyle, SubtitleCandidate } from '@shared/types'
import { disambiguateLabels, formatChannels, formatSubDelayLabel, formatTrackLabel, sortSubtitleOptions } from '../playerLogic'
import { playerStrings } from '../strings'

type TracksTab = 'audio' | 'subs'
type Page = TracksTab | 'style'

interface AudioSubPanelProps {
  page: Page
  onPageChange: (page: Page) => void
  audioTracks: MediaTrack[]
  subTracks: MediaTrack[]
  preferredSubs: string[]
  selectedAid: number | null
  selectedSid: number | null
  subDelay: number
  subStyle: SubStyle
  externalSubs: SubtitleCandidate[]
  searchingSubs: boolean
  searchDone: boolean
  allowExternalSearch?: boolean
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
const TRACK_TABS = { audio: playerStrings.audioSection, subs: playerStrings.subsSection }

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) || 0
  const g = parseInt(clean.slice(2, 4), 16) || 0
  const b = parseInt(clean.slice(4, 6), 16) || 0
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function TrackRow({ label, detail, badges, selected, onClick }: {
  label: string
  detail?: string
  badges?: string[]
  selected?: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button type="button" className="player-track" aria-pressed={selected} onClick={onClick}>
      <span className="min-w-0 leading-snug">
        <span className="flex flex-wrap items-center gap-[6px]">
          <span className="font-semibold">{label}</span>
          {badges?.map((badge) => (
            <span key={badge} className="rounded bg-white/10 px-[6px] py-[1px] text-[0.78em] font-medium text-[var(--text-secondary)]">
              {badge}
            </span>
          ))}
        </span>
        {detail && <span className="player-meta block">{detail}</span>}
      </span>
      {selected && <Check className="size-[22px] shrink-0 text-brand" aria-hidden="true" />}
    </button>
  )
}

function StyleRange({ label, value, display, min, max, step, onChange }: {
  label: string
  value: number
  display: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}): JSX.Element {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-[8px] font-medium">
        {label}<span className="player-meta tabular-nums" aria-hidden="true">{Math.round(display)}%</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={`${Math.round(display)}%`} className="block h-[44px] w-full cursor-pointer accent-brand" onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function StyleColors({ label, colors, active, onChange }: {
  label: string
  colors: string[]
  active: string
  onChange: (hex: string) => void
}): JSX.Element {
  return (
    <fieldset>
      <legend className="font-medium">{label}</legend>
      <div className="flex flex-wrap gap-[4px]">
        {colors.map((hex) => (
          <button key={hex} type="button" className="player-button" aria-label={`${label}: ${hex}`} aria-pressed={active.toUpperCase() === hex} onClick={() => onChange(hex)}>
            <span className="grid size-[22px] place-items-center rounded-full border border-white/40" style={{ backgroundColor: hex }}>
              {active.toUpperCase() === hex && <Check aria-hidden="true" className={`size-[16px] ${colors === TEXT_COLORS || hex === '#FFFFFF' ? 'text-black' : 'text-white'}`} />}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function AudioSubPanel({
  page,
  onPageChange,
  audioTracks,
  subTracks,
  preferredSubs,
  selectedAid,
  selectedSid,
  subDelay,
  subStyle,
  externalSubs,
  searchingSubs,
  searchDone,
  allowExternalSearch = true,
  onSelectAudio,
  onSelectSub,
  onSearchMoreSubs,
  onAddExternalSub,
  onAdjustDelay,
  onResetDelay,
  onChangeStyle,
  onClose
}: AudioSubPanelProps): JSX.Element {
  const drawerRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const navigate = (next: Page): void => {
    onPageChange(next)
    if (next === 'style') closeRef.current?.focus()
    else if (page === 'style') {
      requestAnimationFrame(() => drawerRef.current?.querySelector<HTMLElement>('#player-tab-subs')?.focus())
    }
  }

  return (
    <aside ref={drawerRef} id="player-tracks" aria-labelledby="player-tracks-title" className="player-drawer w-[392px]" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <header className="player-drawer-header">
        {page === 'style' && (
          <button type="button" className="player-button" aria-label={playerStrings.backToSubtitles} title={playerStrings.backToSubtitles} onClick={() => navigate('subs')}><ArrowLeft /></button>
        )}
        <h2 id="player-tracks-title" className="flex-1">{page === 'style' ? playerStrings.styleSection : playerStrings.audioAndSubs}</h2>
        <button ref={closeRef} type="button" className="player-button" onClick={onClose} aria-label={playerStrings.close} title={playerStrings.close}><X /></button>
      </header>
      {page !== 'style' && (
        <div role="tablist" aria-label={playerStrings.audioAndSubs} className="flex shrink-0 gap-[8px] border-b border-[var(--border-subtle)]">
          {(Object.keys(TRACK_TABS) as TracksTab[]).map((tab) => (
            <button
              key={tab}
              id={`player-tab-${tab}`}
              type="button"
              role="tab"
              aria-selected={page === tab}
              aria-controls="player-track-list"
              tabIndex={page === tab ? 0 : -1}
              className="player-button player-tab"
              onClick={() => navigate(tab)}
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
                e.preventDefault()
                e.stopPropagation()
                const next = e.key === 'Home' ? 'audio' : e.key === 'End' ? 'subs' : tab === 'audio' ? 'subs' : 'audio'
                navigate(next)
                drawerRef.current?.querySelector<HTMLElement>(`#player-tab-${next}`)?.focus()
              }}
            >
              {TRACK_TABS[tab]}
            </button>
          ))}
        </div>
      )}
      {page === 'audio' && (
        <div key="audio" id="player-track-list" role="tabpanel" aria-labelledby="player-tab-audio" className="player-drawer-scroll">
          {audioTracks.length === 0 && <p className="player-meta py-[12px]">{playerStrings.noAudioTracks}</p>}
          {disambiguateLabels(audioTracks.map((track) => ({ track, label: formatTrackLabel(track.lang, track.title) }))).map(({ track, label }) => {
            const detail = [track.codec?.toUpperCase(), formatChannels(track.channels)].filter(Boolean).join(' · ')
            return <TrackRow key={track.id} label={label} detail={detail} selected={track.id === selectedAid} onClick={() => onSelectAudio(track.id)} />
          })}
        </div>
      )}
      {page === 'subs' && (() => {
        const { embedded, downloaded } = sortSubtitleOptions(subTracks, externalSubs, preferredSubs, selectedSid)
        return (
          <div key="subs" id="player-track-list" role="tabpanel" aria-labelledby="player-tab-subs" className="player-drawer-scroll">
            <TrackRow label={playerStrings.noSubtitles} selected={selectedSid === null} onClick={() => onSelectSub(null)} />
            {embedded.length > 0 && (
              <div className="mt-[8px]">
                <h3 className="player-meta px-[8px] py-[4px] font-semibold">{playerStrings.embeddedSubsGroup}</h3>
                {embedded.map((opt) => (
                  <TrackRow key={opt.key} label={opt.label} detail={opt.detail} badges={opt.badges} selected={opt.selected} onClick={() => onSelectSub(opt.track!.id)} />
                ))}
              </div>
            )}
            {allowExternalSearch && downloaded.length > 0 && (
              <div className="mt-[8px]">
                <h3 className="player-meta px-[8px] py-[4px] font-semibold">{playerStrings.downloadedSubsGroup}</h3>
                {downloaded.map((opt) => (
                  <TrackRow
                    key={opt.key}
                    label={opt.label}
                    detail={opt.detail}
                    badges={opt.badges}
                    selected={opt.selected}
                    onClick={() => opt.track ? onSelectSub(opt.track.id) : onAddExternalSub(opt.candidate!)}
                  />
                ))}
              </div>
            )}
            <div className="my-[12px] space-y-[10px] border-y border-[var(--border-subtle)] py-[12px]">
              <div className="flex flex-wrap items-baseline justify-between gap-[4px]">
                <h3 className="font-semibold">{playerStrings.syncSection}</h3>
                <span className="player-meta tabular-nums">{formatSubDelayLabel(subDelay)}</span>
              </div>
              <div className="flex gap-[6px]">
                <button type="button" className="player-button player-secondary flex-1" onClick={() => onAdjustDelay(-0.5)}>{playerStrings.delayMinus}</button>
                <button type="button" className="player-button player-secondary" onClick={onResetDelay}><RotateCcw aria-hidden="true" />{playerStrings.delayReset}</button>
                <button type="button" className="player-button player-secondary flex-1" onClick={() => onAdjustDelay(0.5)}>{playerStrings.delayPlus}</button>
              </div>
              <button type="button" className="player-button w-full !justify-start" onClick={() => navigate('style')}><Settings2 aria-hidden="true" />{playerStrings.styleSection}</button>
            </div>
            {allowExternalSearch ? (
              <>
                <button type="button" disabled={searchingSubs} className="player-button player-secondary w-full !whitespace-normal" onClick={onSearchMoreSubs}>
                  {searchingSubs ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
                  {searchingSubs ? playerStrings.searchingSubs : playerStrings.searchMoreSubs}
                </button>
                {searchDone && externalSubs.length === 0 && !searchingSubs && <p className="player-meta py-[12px]">{playerStrings.noExternalSubsFound}</p>}
              </>
            ) : embedded.length === 0 && <p className="player-meta py-[12px]">{playerStrings.noEmbeddedSubs}</p>}
          </div>
        )
      })()}
      {page === 'style' && (
        <div className="player-drawer-scroll space-y-[12px]" key="style">
          <div className="flex min-h-[96px] items-end justify-center rounded-lg border border-[var(--border-subtle)] bg-gradient-to-b from-[var(--bg-surface-hover)] to-black p-[8px]">
            <div className="rounded px-[8px] py-[4px] text-center font-semibold leading-snug" style={{
              fontSize: `${Math.round(18 * subStyle.scale)}px`,
              color: hexToRgba(subStyle.color, subStyle.opacity),
              backgroundColor: subStyle.backOpacity > 0 ? hexToRgba(subStyle.backColor, subStyle.backOpacity) : 'transparent',
              textShadow: subStyle.backOpacity <= 0 ? '0 2px 4px rgba(0,0,0,0.95)' : 'none',
              marginBottom: `${Math.max(0, Math.min(48, (100 - subStyle.posPercent) * 1.1))}px`
            }}>
              <div>{playerStrings.subPreviewLine1}</div>
              <div>{playerStrings.subPreviewLine2}</div>
            </div>
          </div>
          <StyleRange label={playerStrings.subSize} value={subStyle.scale} display={subStyle.scale * 100} min={0.6} max={2} step={0.05} onChange={(scale) => onChangeStyle({ scale })} />
          <StyleRange label={playerStrings.subPosition} value={subStyle.posPercent} display={subStyle.posPercent} min={50} max={100} step={1} onChange={(posPercent) => onChangeStyle({ posPercent })} />
          <StyleColors label={playerStrings.subTextColor} colors={TEXT_COLORS} active={subStyle.color} onChange={(color) => onChangeStyle({ color })} />
          <StyleRange label={playerStrings.subTextOpacity} value={subStyle.opacity} display={subStyle.opacity * 100} min={0.3} max={1} step={0.05} onChange={(opacity) => onChangeStyle({ opacity })} />
          <StyleColors label={playerStrings.subBackColor} colors={BACK_COLORS} active={subStyle.backColor} onChange={(backColor) => onChangeStyle({ backColor })} />
          <StyleRange label={playerStrings.subBackOpacity} value={subStyle.backOpacity} display={subStyle.backOpacity * 100} min={0} max={1} step={0.05} onChange={(backOpacity) => onChangeStyle({ backOpacity })} />
        </div>
      )}
    </aside>
  )
}
