import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { Info, UserRound, Languages, MonitorPlay, Puzzle, Settings as Cog, WalletCards } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { GeneralSection } from './GeneralSection'
import { PlaybackSection } from './PlaybackSection'
import { LanguagesSection } from './LanguagesSection'
import { DebridSection } from './DebridSection'
import { AddonsSection } from './AddonsSection'
import { TorrentioPage } from './TorrentioPage'
import { AioStreamsPage } from './AioStreamsPage'
import { TmdbPage } from './TmdbPage'
import { TraktPage } from './TraktPage'
import { OpenSubtitlesPage } from './OpenSubtitlesPage'
import { AccountSection } from './AccountSection'
import { AboutSection } from './AboutSection'

const MENU = [
  { to: 'general', label: it.settings.general, icon: Cog },
  { to: 'playback', label: it.settings.playback, icon: MonitorPlay },
  { to: 'languages', label: it.settings.languages, icon: Languages },
  { to: 'debrid', label: it.settings.debrid, icon: WalletCards },
  { to: 'addons', label: it.settings.addons, icon: Puzzle },
  { to: 'account', label: it.account.settingsAccount, icon: UserRound },
  { to: 'about', label: it.settings.about, icon: Info }
] as const

export function SettingsPage(): JSX.Element {
  return (
    <div className="w-full">
      <h1 className="mb-8 font-display text-3xl font-bold tracking-tight text-ink-primary">
        {it.settings.title}
      </h1>
      <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
        <nav
          data-tour="settings-menu"
          aria-label={it.settings.title}
          className="flex shrink-0 flex-row flex-wrap gap-1.5 lg:sticky lg:top-24 lg:w-60 lg:flex-col"
        >
          {MENU.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={`/settings/${to}`}
              className={({ isActive }) =>
                `group flex min-h-[44px] items-center gap-3 rounded-lg border px-3.5 py-2.5 text-base transition duration-150 ease-out ${
                  isActive
                    ? 'border-line-strong bg-elevated font-semibold text-ink-primary'
                    : 'border-transparent text-ink-muted hover:bg-panel hover:text-ink-primary'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={`h-5 w-5 shrink-0 transition-colors duration-150 ease-out ${
                      isActive ? 'text-brand' : 'text-ink-subtle group-hover:text-ink-primary'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div data-tour="settings-content" className="min-w-0 max-w-[80rem] flex-1">
          <Routes>
            <Route index element={<Navigate to="general" replace />} />
            <Route path="general" element={<GeneralSection />} />
            <Route path="playback" element={<PlaybackSection />} />
            <Route path="languages" element={<LanguagesSection />} />
            <Route path="debrid" element={<DebridSection />} />
            <Route path="addons" element={<AddonsSection />} />
            <Route path="addons/torrentio" element={<TorrentioPage />} />
            <Route path="addons/aiostreams" element={<AioStreamsPage />} />
            <Route path="addons/tmdb" element={<TmdbPage />} />
            <Route path="addons/trakt" element={<TraktPage />} />
            <Route path="addons/opensubtitles" element={<OpenSubtitlesPage />} />
            <Route path="account" element={<AccountSection />} />
            <Route path="about" element={<AboutSection />} />
            <Route path="*" element={<Navigate to="general" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  )
}
