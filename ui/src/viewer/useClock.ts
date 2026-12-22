import { useEffect, useMemo, useState } from 'react'
import type { Building } from '../model'

/** Time for closures and temporary objects: it moves only when one of them changes. */
export function useClock(building: Building) {
  const [now, tick] = useState(Date.now)
  const [offline, setOffline] = useState(!navigator.onLine)
  const next = useMemo(() => {
    let time = Infinity
    function consider(value?: string) {
      if (!value) return
      const t = Date.parse(value)
      if (t > now && t < time) time = t
    }
    for (const e of building.edges ?? []) consider(e.until)
    for (const o of building.objects ?? []) {
      consider(o?.props?.visibleFrom)
      consider(o?.props?.visibleUntil)
    }
    return time
  }, [building, now])
  useEffect(() => {
    const update = () => {
      const current = Date.now()
      if (current >= next) tick(current)
      setOffline(!navigator.onLine)
    }
    const timer = Number.isFinite(next)
      ? window.setTimeout(() => tick(Date.now()), Math.min(next - Date.now(), 2_147_483_647))
      : undefined
    const events = ['online', 'offline', 'focus']
    for (const e of events) window.addEventListener(e, update)
    return () => {
      clearTimeout(timer)
      for (const e of events) window.removeEventListener(e, update)
    }
  }, [next, now])
  return { now, offline }
}
