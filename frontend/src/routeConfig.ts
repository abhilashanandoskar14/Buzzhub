import {
  BarChart3, BookOpen, Database, FolderClock, Home, PlusCircle,
  Settings, ShieldCheck, Sparkles, Users, type LucideIcon,
} from 'lucide-react'

export type NavigationItem = {
  label: string
  to: string
  icon: LucideIcon
  administratorOnly?: boolean
}

export const navigationItems: NavigationItem[] = [
  { label: 'Home', to: '/', icon: Home },
  { label: 'New Analysis', to: '/new-analysis', icon: PlusCircle },
  { label: 'Projects and History', to: '/projects', icon: FolderClock },
  { label: 'Analytics', to: '/analytics', icon: BarChart3 },
  { label: 'AI Output Converter', to: '/ai-output-converter', icon: Sparkles },
  { label: 'Confidence Review', to: '/confidence-review', icon: ShieldCheck },
  { label: 'Master Data', to: '/master-data', icon: Database },
  { label: 'User Administration', to: '/user-administration', icon: Users, administratorOnly: true },
  { label: 'Settings', to: '/settings', icon: Settings },
  { label: 'Help and Guides', to: '/help', icon: BookOpen },
]
