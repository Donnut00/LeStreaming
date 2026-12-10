import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Home, Library, Search, Settings, HelpCircle } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { pickDetailPath } from '../lib/playerPick'
import { tourForPath } from '../lib/tours'
import { useSettings } from '../store/settingsStore'
import { useTour } from '../store/tourStore'
import { CoachMarks } from './CoachMarks'
import { Toaster } from './ui/Toaster'
import { OnboardingPage } from '../pages/OnboardingPage'

const NAV_ITEMS = [
  { to: '/', label: it.nav.home, icon: Home, end: true, tour: undefined },
  { to: '/search', label: it.nav.search, icon: Search, end: false, tour: 'nav-search' },
  { to: '/library', label: it.nav.library, icon: Library, end: false, tour: undefined },
  { to: '/settings', label: it.nav.settings, icon: Settings, end: false, tour: undefined }
] as const

function TopSearch(): JSX.Element {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  return (
    <form
      role="search"
      className="relative max-w-xl flex-1"
      onSubmit={(e) => {
        e.preventDefault()
        const q = text.trim()
        navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search')
      }}
    >
      <Search className="pointer-events-none absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-text-muted" />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={it.nav.searchPlaceholder}
        aria-label={it.nav.search}
        className="h-12 w-full rounded-full border border-white/15 bg-surface pl-12 pr-4 text-lg placeholder:text-text-muted/60 focus:border-white/60"
      />
    </form>
  )
}

export function NavShell(): JSX.Element {
  const loaded = useSettings((s) => s.loaded)
  const settings = useSettings((s) => s.settings)
  const load = useSettings((s) => s.load)
  const startTour = useTour((s) => s.start)
  const stopTour = useTour((s) => s.stop)
  const location = useLocation()
  const navigate = useNavigate()
  const pathnameRef = useRef(location.pathname)
  pathnameRef.current = location.pathname
  const tourId = tourForPath(location.pathname)

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    return window.api.on('player:ended', (ev) => {
      const path = pickDetailPath(ev, pathnameRef.current)
      if (path) navigate(path)
    })
  }, [navigate])

  // Close any open tour when navigating to another page.
  useEffect(() => {
    stopTour()
  }, [location.pathname, stopTour])

  // Show each page tour once (if the user wants tips).
  const seen = tourId ? settings.tutorials.seen[tourId] : true
  const tipsOn = settings.tutorials.enabled
  const onboarded = settings.onboardingCompleted
  useEffect(() => {
    if (!loaded || !onboarded || !tourId || !tipsOn || seen) return
    const t = setTimeout(() => startTour(tourId), 1200)
    return () => clearTimeout(t)
  }, [loaded, onboarded, tourId, tipsOn, seen, startTour, location.pathname])

  if (!loaded) return <div className="min-h-screen bg-bg" />
  if (!onboarded) {
    return (
      <>
        <OnboardingPage />
        <Toaster />
      </>
    )
  }

  return (
    <div className="flex h-screen bg-bg text-text-primary">
      <aside className="flex w-64 shrink-0 flex-col border-r border-white/10 bg-surface px-4 py-6">
        <div className="mb-8 px-3 text-2xl font-extrabold tracking-tight text-accent">{it.appName}</div>
        <nav className="flex flex-col gap-2" aria-label="Navigazione principale">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end, tour }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-tour={tour}
              className={({ isActive }) =>
                [
                  'flex items-center gap-4 rounded-xl px-4 py-3.5 text-lg font-medium transition',
                  isActive
                    ? 'bg-accent text-white shadow-md'
                    : 'text-text-muted hover:bg-surface-hover hover:text-text-primary'
                ].join(' ')
              }
            >
              <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-white/10 bg-bg/90 px-8 py-3 backdrop-blur">
          {location.pathname !== '/search' && <TopSearch />}
          <div className="flex-1" />
          {tourId && (
            <button
              type="button"
              onClick={() => startTour(tourId)}
              aria-label={it.nav.help}
              title={it.nav.help}
              className="flex min-h-[48px] items-center gap-2 rounded-full bg-white/10 px-5 text-lg font-semibold hover:bg-white/20"
            >
              <HelpCircle className="h-6 w-6" />
              {it.nav.helpShort}
            </button>
          )}
        </header>
        <main id="main-scroll" className="flex-1 overflow-y-auto p-8">
          <Outlet />
        </main>
      </div>
      <CoachMarks />
      <Toaster />
    </div>
  )
}
