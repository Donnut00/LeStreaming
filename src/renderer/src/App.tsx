import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ErrorBoundary } from './components/ErrorBoundary'
import { NavShell } from './components/NavShell'
import {
  HomePage,
  LibraryPage,
  SearchPage,
  SettingsPage
} from './pages/Placeholders'
import { PlayerOverlay } from './player/PlayerOverlay'

export function App(): JSX.Element {
  return (
    <ErrorBoundary>
      <HashRouter>
        <Routes>
          <Route path="/player" element={<PlayerOverlay />} />
          <Route element={<NavShell />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </ErrorBoundary>
  )
}
