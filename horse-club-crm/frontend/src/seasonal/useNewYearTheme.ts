import { useCallback, useEffect, useState } from 'react'

export const NEW_YEAR_THEME_KEY = 'horsecrm.new_year_theme'

export function useNewYearTheme() {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(NEW_YEAR_THEME_KEY) === 'true' } catch { return false }
  })
  const [storageUnavailable, setStorageUnavailable] = useState(false)
  const change = useCallback((value: boolean) => {
    setEnabled(value)
    try {
      localStorage.setItem(NEW_YEAR_THEME_KEY, String(value))
      setStorageUnavailable(false)
    } catch { setStorageUnavailable(true) }
  }, [])

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === NEW_YEAR_THEME_KEY || event.key === null) {
        setEnabled(event.key === NEW_YEAR_THEME_KEY && event.newValue === 'true')
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  return { enabled, change, storageUnavailable }
}
