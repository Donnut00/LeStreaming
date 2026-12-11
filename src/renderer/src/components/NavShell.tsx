import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { HelpCircle, Play, Search } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { pickDetailPath } from '../lib/playerPick'
import { tourForPath } from '../lib/tours'
import { useSettings } from '../store/settingsStore'
import { useTour } from '../store/tourStore'
import { SEARCH_HISTORY_MIN_LENGTH, normalizeSearchQuery } from '../lib/searchHistory'
import { useSearchHistory } from '../store/searchHistory'
import { AccountMenu } from './AccountMenu'
import { CoachMarks } from './CoachMarks'
import { SearchInputWithHistory } from './SearchInputWithHistory'
import { Toaster } from './ui/Toaster'
import { OnboardingPage } from '../pages/OnboardingPage'

const NAV_ITEMS = [
  { to: '/', label: it.nav.home, end: true },
  { to: '/library', label: it.nav.library, end: false }
] as const

function TopSearch(): JSX.Element {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const submitQuery = (raw: string): void => {
    const q = normalizeSearchQuery(raw)
    if (q.length >= SEARCH_HISTORY_MIN_LENGTH) useSearchHistory.getState().add(q)
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search')
  }
  return (
    <form
      role="search"
      data-tour="nav-search"
      className="relative w-56 md:w-72"
      onSubmit={(e) => {
        e.preventDefault()
        submitQuery(text)
      }}
    >
      <SearchInputWithHistory
        value={text}
        onChange={setText}
        onSubmitQuery={submitQuery}
        placeholder={it.nav.searchPlaceholder}
        ariaLabel={it.nav.search}
        size="sm"
        dropdownAlign="right"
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
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(false)
  const tourId = tourForPath(location.pathname)
  const isHeroRoute = location.pathname === '/' || location.pathname.startsWith('/detail/')

  useEffect(() => {
    void load()
  }, [load])

  // Settings pulled from the account changed on another device.
  useEffect(() => window.api.on('settings:changed', () => void load()), [load])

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

  // Reset scroll state on route change so hero topbar returns to transparent.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = 0
    setScrolled(false)
  }, [location.pathname])

  // Show each page tour once (if the user wants tips).
  const seen = tourId ? settings.tutorials.seen[tourId] : true
  const tipsOn = settings.tutorials.enabled
  const onboarded = settings.onboardingCompleted
  useEffect(() => {
    if (!loaded || !onboarded || !tourId || !tipsOn || seen) return
    const t = setTimeout(() => startTour(tourId), 1200)
    return () => clearTimeout(t)
  }, [loaded, onboarded, tourId, tipsOn, seen, startTour, location.pathname])

  if (!loaded) return <div className="min-h-screen bg-canvas" />
  if (!onboarded) {
    return (
      <>
        <OnboardingPage />
        <Toaster />
      </>
    )
  }

  const transparentTop = isHeroRoute && !scrolled

  return (
    <div className="flex h-screen flex-col bg-canvas text-ink-primary">
      <div
        id="main-scroll"
        ref={scrollRef}
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}
        className="flex-1 overflow-y-auto"
      >
        <header
          className={`sticky top-0 z-40 h-16 transition-[background-color,border-color] duration-150 ease-out ${
            transparentTop
              ? 'border-b border-transparent bg-gradient-to-b from-black/80 via-black/45 to-transparent'
              : 'border-b border-line bg-canvas'
          }`}
        >
          <div className="app-container flex h-full items-center justify-between gap-6">
            <div className="flex min-w-0 items-center gap-8">
              <Link
                to="/"
                className="flex shrink-0 items-center gap-2.5 rounded-lg py-1 font-display text-lg font-bold tracking-tight text-ink-primary transition hover:opacity-90"
              >
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-brand-ink"
                  aria-hidden="true"
                >
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                </span>
                <span translate="no">{it.appName}</span>
              </Link>
              <nav className="flex items-center gap-1" aria-label="Navigazione principale">
                {NAV_ITEMS.map(({ to, label, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      [
                        'relative inline-flex h-16 items-center px-3.5 text-base font-medium transition duration-150 ease-out',
                        isActive
                          ? 'text-ink-primary after:absolute after:inset-x-3.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand'
                          : 'text-ink-muted hover:text-ink-primary'
                      ].join(' ')
                    }
                  >
                    {label}
                  </NavLink>
                ))}
              </nav>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {location.pathname !== '/search' ? (
                <TopSearch />
              ) : (
                <span
                  data-tour="nav-search"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-line bg-panel px-3.5 text-sm font-medium text-ink-primary"
                >
                  <Search className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>{it.nav.search}</span>
                </span>
              )}
              {tourId && (
                <button
                  type="button"
                  onClick={() => startTour(tourId)}
                  aria-label={it.nav.help}
                  title={it.nav.help}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-line bg-panel/80 px-3.5 text-sm font-medium text-ink-muted transition duration-150 ease-out hover:border-line-strong hover:text-ink-primary"
                >
                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{it.nav.helpShort}</span>
                </button>
              )}
              <AccountMenu />
            </div>
          </div>
        </header>
        <main className="app-container py-8">
          <Outlet />
        </main>
      </div>
      <CoachMarks />
      <Toaster />
    </div>
  )
}
