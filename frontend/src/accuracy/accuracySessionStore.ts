import { createContext, useContext } from 'react'
import type { AccuracyCalculationResult } from '../engines/accuracy/index.ts'

export type InMemoryAccuracyRun = {
  result: AccuracyCalculationResult
  projectName: string
  team: string
  calculatedAt: string
  userId: string
}

export type AccuracySessionValue = {
  latestRun: InMemoryAccuracyRun | null
  saveRun: (run: Omit<InMemoryAccuracyRun, 'userId'>) => void
  clearRun: () => void
}

export const AccuracySessionContext = createContext<AccuracySessionValue | null>(null)

export function useAccuracySession() {
  const value = useContext(AccuracySessionContext)
  if (!value) throw new Error('useAccuracySession must be used inside AccuracySessionProvider.')
  return value
}
