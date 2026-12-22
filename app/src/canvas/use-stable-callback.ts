import { useCallback, useLayoutEffect, useRef } from 'react'

/** One function for the life of the component that runs the latest `callback`, so a memoized child keeps its props. Call it from events, not while rendering. */
export function useStableCallback<Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
): (...args: Args) => Result {
  const latest = useRef(callback)
  useLayoutEffect(() => {
    latest.current = callback
  })
  return useCallback((...args: Args) => latest.current(...args), [])
}
