import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { reportPageView } from '../services/appApi'

export default function NavigationAudit() {
  const { pathname } = useLocation()
  const { status, user, isAdministrator } = useAuth()
  const previous = useRef('')
  useEffect(() => {
    if (status !== 'authenticated' || !user) { previous.current = ''; return }
    if (pathname === '/user-administration' && !isAdministrator) return
    const key = `${user.userId}:${pathname}`
    if (previous.current === key) return
    previous.current = key
    reportPageView(pathname)
  }, [pathname, status, user, isAdministrator])
  return null
}
