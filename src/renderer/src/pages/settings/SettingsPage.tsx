import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { Info, Languages, MonitorPlay, Puzzle, Settings as Cog, WalletCards } from 'lucide-react'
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
import { AboutSection } from './AboutSection'

const MENU = [
  { to: 'general', label: it.settings.general, icon: Cog },
  { to: 'playback', label: it.settings.playback, icon: MonitorPlay },
  { to: 'languages', label: it.settings.languages, icon: Languages },
  { to: 'debrid', label: it.settings.debrid, icon: WalletCards },
  { to: 'addons', label: it.settings.addons, icon: Puzzle },
  { to: 'about', label: it.settings.about, icon: Info }
] as const

export function SettingsPage(): JSX.Element {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="mb-6 text-4xl font-extrabold">{it.settings.title}</h1>
      <div className="flex flex-col gap-8 lg:flex-row">
        <nav data-tour="settings-menu" aria-label={it.settings.title} className="flex shrink-0 flex-col gap-2 lg:w-72">
          {MENU.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={`/settings/${to}`}
              className={({ isActive }) =>
                `flex items-center gap-4 rounded-xl px-5 py-4 text-lg font-semibold transition ${
                  isActive ? 'bg-white text-black' : 'bg-white/5 text-text-primary hover:bg-white/10'
                }`
              }
            >
              <Icon className="h-6 w-6 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div data-tour="settings-content" className="min-w-0 flex-1">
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
            <Route path="about" element={<AboutSection />} />
            <Route path="*" element={<Navigate to="general" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  )
}
