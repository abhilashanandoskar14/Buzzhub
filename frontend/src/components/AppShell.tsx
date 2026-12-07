import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  LogOut,
  Moon,
  PlusCircle,
  Search,
  Sun,
  UserRound,
} from 'lucide-react'
import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { navigationItems } from '../routeConfig'

type Theme = 'light' | 'dark'

function getInitialTheme(): Theme {
  const savedTheme = window.localStorage.getItem('buzzhub-theme')

  if (savedTheme === 'light' || savedTheme === 'dark') {
    return savedTheme
  }

  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

function AppShell() {
  const {
    user,
    isAdministrator,
    signOutCurrentUser,
  } = useAuth()

  const [theme, setTheme] = useState<Theme>(getInitialTheme)

  const [collapsed, setCollapsed] = useState(
    () =>
      window.localStorage.getItem('buzzhub-sidebar') ===
      'collapsed',
  )

  const [isSigningOut, setIsSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  const location = useLocation()
  const navigate = useNavigate()
  const mainContentRef = useRef<HTMLElement>(null)

  const permittedNavigation = navigationItems.filter(
    (item) => !item.administratorOnly || isAdministrator,
  )

  const fullName =
    user?.fullName?.trim() ||
    user?.email ||
    'BuzzHub user'

  const firstName =
    fullName.split(/\s+/).filter(Boolean)[0] || 'User'

  const roleLabel = isAdministrator
    ? 'Administrator'
    : 'Assistant Manager'

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    window.localStorage.setItem('buzzhub-theme', theme)
  }, [theme])

  useEffect(() => {
    const handleThemeChange = (event: Event) => {
      const nextTheme = (event as CustomEvent<Theme>).detail
      if (nextTheme === 'light' || nextTheme === 'dark') setTheme(nextTheme)
    }
    window.addEventListener('buzzhub-theme-change', handleThemeChange)
    return () => window.removeEventListener('buzzhub-theme-change', handleThemeChange)
  }, [])

  useEffect(() => {
    window.localStorage.setItem(
      'buzzhub-sidebar',
      collapsed ? 'collapsed' : 'expanded',
    )
  }, [collapsed])

  useEffect(() => {
    window.requestAnimationFrame(() => {
      window.scrollTo({
        top: 0,
        left: 0,
        behavior: 'auto',
      })

      mainContentRef.current?.focus({
        preventScroll: true,
      })
    })
  }, [location.pathname])

  const handleSignOut = async () => {
    if (isSigningOut) {
      return
    }

    setIsSigningOut(true)
    setSignOutError('')

    try {
      await signOutCurrentUser()

      navigate('/auth/sign-in', {
        replace: true,
      })
    } catch {
      setSignOutError(
        'BuzzHub could not sign you out. Please try again.',
      )
      setIsSigningOut(false)
    }
  }

  return (
    <div
      className={`app-shell ${
        collapsed ? 'sidebar-collapsed' : ''
      }`}
    >
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-symbol" aria-hidden="true">
            <img src="/buzzhub-mark.svg" alt="" />
          </span>

          <span className="brand-name">
            Buzz<strong>Hub</strong>
          </span>
        </div>

        <nav
          className="primary-navigation"
          aria-label="Primary navigation"
        >
          {permittedNavigation.map((item) => {
            const Icon = item.icon

            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `navigation-link ${
                    isActive ? 'is-active' : ''
                  }`
                }
              >
                <Icon size={20} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>

        <button
          type="button"
          className="sidebar-toggle"
          onClick={() =>
            setCollapsed((current) => !current)
          }
          aria-label={
            collapsed
              ? 'Expand sidebar'
              : 'Collapse sidebar'
          }
        >
          {collapsed ? (
            <ChevronRight size={20} />
          ) : (
            <ChevronLeft size={20} />
          )}

          <span>
            {collapsed ? 'Expand' : 'Collapse'}
          </span>
        </button>
      </aside>

      <div className="application-area">
        <header className="top-command-bar">
          <form className="global-search" role="search" onSubmit={(event) => {
            event.preventDefault()
            const query = searchQuery.trim()
            navigate(query ? `/projects?query=${encodeURIComponent(query)}` : '/projects')
          }}>
            <Search size={19} aria-hidden="true" />

            <label className="visually-hidden" htmlFor="global-project-search">
              Search BuzzHub
            </label>

            <input
              id="global-project-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search projects, analyses or keywords..."
            />
          </form>

          <div className="command-actions">
            {signOutError && (
              <span
                className="command-error"
                role="alert"
              >
                {signOutError}
              </span>
            )}

            <button
              type="button"
              className="primary-button"
              onClick={() =>
                navigate('/new-analysis')
              }
            >
              <PlusCircle size={19} />
              <span>New Analysis</span>
            </button>

            <button
              type="button"
              className="icon-button"
              onClick={() => navigate('/help')}
              aria-label="Open help"
              title="Help"
            >
              <HelpCircle size={20} />
            </button>

            <button
              type="button"
              className="theme-button"
              onClick={() =>
                setTheme((current) =>
                  current === 'light'
                    ? 'dark'
                    : 'light',
                )
              }
              aria-label={`Switch to ${
                theme === 'light'
                  ? 'dark'
                  : 'light'
              } mode`}
              title="Change theme"
            >
              <Sun
                size={17}
                className={
                  theme === 'light'
                    ? 'theme-icon-active'
                    : ''
                }
              />

              <span className="theme-thumb" />

              <Moon
                size={17}
                className={
                  theme === 'dark'
                    ? 'theme-icon-active'
                    : ''
                }
              />
            </button>

            <button
              type="button"
              className="profile-button"
              onClick={() => navigate('/settings')}
              aria-label="Open user profile and settings"
              title={fullName}
            >
              <span className="profile-avatar">
                <UserRound size={18} />
              </span>

              <span className="profile-copy">
                <strong>{firstName}</strong>
                <small>{roleLabel}</small>
              </span>
            </button>

            <button
              type="button"
              className="icon-button sign-out-button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              aria-label={
                isSigningOut
                  ? 'Signing out'
                  : 'Sign out'
              }
              title={
                isSigningOut
                  ? 'Signing out...'
                  : 'Sign out'
              }
            >
              <LogOut size={20} />
            </button>
          </div>
        </header>

        <main
          ref={mainContentRef}
          className="main-content"
          tabIndex={-1}
        >
          <div
            className="page-transition"
            key={location.pathname}
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}

export default AppShell
