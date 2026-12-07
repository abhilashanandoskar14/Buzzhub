import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import { AccuracySessionContext, type InMemoryAccuracyRun } from './accuracySessionStore'

export function AccuracySessionProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [latestRun, setLatestRun] = useState<InMemoryAccuracyRun | null>(null)
  useEffect(() => {
    if (!latestRun || latestRun.userId === user?.userId) return
    const timeout = window.setTimeout(() => setLatestRun((current) => current?.userId === user?.userId ? current : null), 0)
    return () => window.clearTimeout(timeout)
  }, [latestRun, user?.userId])
  const saveRun = useCallback((run: Omit<InMemoryAccuracyRun, 'userId'>) => {
    if (!user) return
    setLatestRun({ ...run, userId: user.userId })
  }, [user])
  const clearRun = useCallback(() => setLatestRun(null), [])
  const visibleRun = latestRun?.userId === user?.userId ? latestRun : null
  const value = useMemo(() => ({ latestRun: visibleRun, saveRun, clearRun }), [visibleRun, saveRun, clearRun])
  return <AccuracySessionContext.Provider value={value}>{children}</AccuracySessionContext.Provider>
}
