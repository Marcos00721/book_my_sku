import { Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { savedTheme, saveTheme } from '../../services/theme'

/**
 * Dark / light mode toggle, for the workspace, admin and terms screens only (sign-in
 * and onboarding are always light). Light is the default. A click saves the
 * choice and applies the .dark class to <html>; nothing is saved until the
 * user clicks, so the default can change without being frozen in.
 *
 * @example
 *   <ThemeToggle />
 *   <ThemeToggle className="ml-auto" />
 */
export function ThemeToggle({ className = '' }) {
  const [isDark, setIsDark] = useState(() => savedTheme() === 'dark')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
  }, [isDark])

  function toggle() {
    const next = !isDark
    setIsDark(next)
    saveTheme(next ? 'dark' : 'light')
  }

  return (
    <button
      type="button"
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={toggle}
      className={[
        'theme-toggle inline-flex size-touch items-center justify-center rounded-control',
        'text-text-muted motion-safe:transition-colors',
        'hover:bg-surface-muted hover:text-text-base',
        'focus-visible:shadow-focus focus-visible:outline-none',
        className,
      ].join(' ')}
    >
      {isDark ? (
        <Sun aria-hidden="true" className="size-icon" />
      ) : (
        <Moon aria-hidden="true" className="size-icon" />
      )}
    </button>
  )
}
