import { memo, useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { PlayerState } from '@shared/types'
import { ErrorBoundary } from './components/ErrorBoundary'
import { NavShell } from './components/NavShell'
import { DetailPage } from './pages/DetailPage'
import { HomePage } from './pages/HomePage'
import { LibraryPage } from './pages/LibraryPage'
import { SearchPage } from './pages/SearchPage'
import { SettingsPage } from './pages/settings/SettingsPage'
import { StatsPage } from './pages/StatsPage'
import { AuthGate } from './components/AuthGate'
import { PlayerOverlay } from './player/PlayerOverlay'

const Catalog = memo(function Catalog(): JSX.Element {
  return (
    <Routes>
      <Route element={<NavShell />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/detail/:type/:id" element={<DetailPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/stats" element={<StatsPage />} />
        <Route path="/settings/*" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
})

export function App(): JSX.Element {
  const [playerState, setPlayerState] = useState<PlayerState | null>(null)
  useEffect(() => window.api.on('player:state', setPlayerState), [])
  const playing = playerState !== null && playerState.status !== 'idle'

  return (
    <ErrorBoundary>
      <div className="app-frame" data-fullscreen={playing && playerState.fullscreen} data-playing={playing}>
        <div className="titlebar-drag" aria-hidden="true" />
        <AuthGate>
          <HashRouter>
            {/* Hide without unmounting: the route and scroll stay where the user left them. */}
            <div hidden={playing}><Catalog /></div>
            {playing && <PlayerOverlay state={playerState} />}
          </HashRouter>
        </AuthGate>
      </div>
    </ErrorBoundary>
  )
}
