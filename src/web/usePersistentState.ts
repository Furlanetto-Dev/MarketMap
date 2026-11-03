import { useCallback, useState } from 'react'

function storedValue<T extends string>(key: string, fallback: T, isValid: (value: string) => value is T): T {
  try {
    const stored = localStorage.getItem(key)
    return stored !== null && isValid(stored) ? stored : fallback
  } catch {
    return fallback
  }
}

export function usePersistentState<T extends string>(key: string, fallback: T, isValid: (value: string) => value is T) {
  const [value, setValue] = useState<T>(() => storedValue(key, fallback, isValid))
  const update = useCallback(
    (next: T) => {
      setValue(next)
      try {
        localStorage.setItem(key, next)
      } catch {
        return
      }
    },
    [key],
  )
  return [value, update] as const
}
