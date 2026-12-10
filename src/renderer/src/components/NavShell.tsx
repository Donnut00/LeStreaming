import { NavLink, Outlet } from 'react-router-dom'
import { Home, Search, Library, Settings } from 'lucide-react'
import { it } from '@shared/i18n/it'

const NAV_ITEMS = [
  { to: '/', label: it.nav.home, icon: Home, end: true },
  { to: '/search', label: it.nav.search, icon: Search, end: false },
  { to: '/library', label: it.nav.library, icon: Library, end: false },
  { to: '/settings', label: it.nav.settings, icon: Settings, end: false }
] as const

export function NavShell(): JSX.Element {
  return (
    <div className="flex min-h-screen bg-bg text-text-primary">
      <aside className="flex w-60 shrink-0 flex-col border-r border-white/10 bg-surface px-4 py-6">
        <div className="mb-8 px-3 text-2xl font-bold tracking-tight text-accent">
          {it.appName}
        </div>
        <nav className="flex flex-col gap-2" aria-label="Navigazione principale">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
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
      <main className="flex-1 overflow-y-auto p-8">
        <Outlet />
      </main>
    </div>
  )
}
