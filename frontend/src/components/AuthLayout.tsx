import { useEffect, useState } from 'react'
import {
  LockKeyhole,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react'
import { Outlet, useLocation } from 'react-router'

type Theme = 'light' | 'dark'

function getInitialTheme(): Theme {
  const savedTheme =
    window.localStorage.getItem('buzzhub-theme')

  if (
    savedTheme === 'light' ||
    savedTheme === 'dark'
  ) {
    return savedTheme
  }

  return window.matchMedia(
    '(prefers-color-scheme: dark)',
  ).matches
    ? 'dark'
    : 'light'
}

function AuthLayout() {
  const [theme, setTheme] =
    useState<Theme>(getInitialTheme)

  const location = useLocation()

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme

    window.localStorage.setItem(
      'buzzhub-theme',
      theme,
    )
  }, [theme])

  return (
    <main className="auth-shell">
      <section
        className="auth-brand-panel"
        aria-label="BuzzHub"
      >
        <div
          className="auth-honeycomb auth-honeycomb-top"
          aria-hidden="true"
        >
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>

        <div
          className="auth-honeycomb auth-honeycomb-bottom"
          aria-hidden="true"
        >
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>

        <div className="auth-brand-logo">
          <img
            src="/buzzhub-mark.svg"
            alt=""
          />

          <span>
            Buzz<strong>Hub</strong>
          </span>
        </div>

        <div className="auth-brand-content">
          <div
            className="auth-queen-frame"
            aria-hidden="true"
          >
            <div className="auth-queen-inner">
              <img
                src="/images/queen-bee.webp"
                alt=""
                width="768"
                height="512"
              />
            </div>
          </div>

          <h1>Research with confidence.</h1>

          <p>
            A secure workspace for research analysis,
            validation, collaboration and insight.
          </p>

          <div className="auth-security-message">
            <ShieldCheck size={18} />
            <span>Protected research workspace</span>
          </div>
        </div>

        <div className="auth-forbes-brand">
          <span>created for</span>
          <strong>FORBES MARKETPLACE</strong>
        </div>
      </section>

      <section className="auth-form-panel">
        <button
          type="button"
          className="auth-theme-button"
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
        >
          {theme === 'light' ? (
            <Moon size={19} />
          ) : (
            <Sun size={19} />
          )}
        </button>

        <div className="auth-preview-notice">
          <LockKeyhole
            size={15}
            aria-hidden="true"
          />
          Secure account access is enabled
        </div>

        <div
          className="auth-page-transition"
          key={location.pathname}
        >
          <Outlet />
        </div>

        <footer className="auth-footer">
          <span>BuzzHub</span>
          <span aria-hidden="true">•</span>
          <span>Secure research operations</span>
        </footer>
      </section>
    </main>
  )
}

export default AuthLayout