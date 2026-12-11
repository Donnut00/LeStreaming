import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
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
import { WebPlayer } from './player/WebPlayer'

export function App(): JSX.Element {
  return (
    <ErrorBoundary>
      <AuthGate>
      <HashRouter>
        <Routes>
          <Route path="/player" element={<PlayerOverlay />} />
          <Route path="/watch" element={<WebPlayer />} />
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
      </HashRouter>
      </AuthGate>
    </ErrorBoundary>
  )
}
