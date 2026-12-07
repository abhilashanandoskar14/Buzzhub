import { createContext, useContext } from 'react'
import type { ConfidenceSummary } from '../engines/confidence/index.ts'

export type InMemoryConfidenceRun = { summary: ConfidenceSummary; projectName: string; calculatedAt: string; userId: string }
export type ConfidenceSessionValue = { latestRun: InMemoryConfidenceRun | null; saveRun: (run: Omit<InMemoryConfidenceRun,'userId'>)=>void; clearRun: ()=>void }
export const ConfidenceSessionContext = createContext<ConfidenceSessionValue|null>(null)
export function useConfidenceSession() { const value=useContext(ConfidenceSessionContext); if(!value) throw new Error('useConfidenceSession must be used inside ConfidenceSessionProvider.'); return value }
