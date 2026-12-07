import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import { ConfidenceSessionContext, type InMemoryConfidenceRun } from './confidenceSessionStore'

export function ConfidenceSessionProvider({children}:{children:ReactNode}) {
  const {user}=useAuth()
  return <ConfidenceSessionState key={user?.userId??'signed-out'} userId={user?.userId??null}>{children}</ConfidenceSessionState>
}

function ConfidenceSessionState({children,userId}:{children:ReactNode;userId:string|null}) {
  const [latestRun,setLatestRun]=useState<InMemoryConfidenceRun|null>(null)
  const saveRun=useCallback((run:Omit<InMemoryConfidenceRun,'userId'>)=>{if(userId)setLatestRun({...run,userId})},[userId])
  const clearRun=useCallback(()=>setLatestRun(null),[])
  const visible=latestRun?.userId===userId?latestRun:null
  const value=useMemo(()=>({latestRun:visible,saveRun,clearRun}),[visible,saveRun,clearRun])
  return <ConfidenceSessionContext.Provider value={value}>{children}</ConfidenceSessionContext.Provider>
}
