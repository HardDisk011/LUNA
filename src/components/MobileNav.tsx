import { Brain, Clock, MessageSquare, NotebookPen, Settings2 } from 'lucide-react'

import { useI18n } from '../lib/i18n'

export type MobileSection = 'chat' | 'sessions' | 'review' | 'notes' | 'settings'

interface MobileNavProps {
  active?: MobileSection
  dueCount: number
  onSelect: (section: MobileSection) => void
}

export function MobileNav({ active, dueCount, onSelect }: MobileNavProps) {
  const { t } = useI18n()
  const items: { id: MobileSection; icon: typeof MessageSquare; label: string }[] = [
    { id: 'chat', icon: MessageSquare, label: 'Chat' },
    { id: 'sessions', icon: Clock, label: t('rail.sessions') },
    { id: 'review', icon: Brain, label: t('rail.review') },
    { id: 'notes', icon: NotebookPen, label: t('rail.notes') },
    { id: 'settings', icon: Settings2, label: t('rail.settings') },
  ]

  return (
    <nav className="mobile-nav" aria-label="Navigazione mobile">
      {items.map((item) => {
        const Icon = item.icon
        const badge = item.id === 'review' && dueCount > 0 ? (dueCount > 99 ? '99+' : String(dueCount)) : null
        return (
          <button
            key={item.id}
            type="button"
            className={`mobile-nav-btn${active === item.id ? ' mobile-nav-btn--active' : ''}`}
            onClick={() => onSelect(item.id)}
            aria-current={active === item.id ? 'page' : undefined}
          >
            <Icon size={18} />
            <span>{item.label}</span>
            {badge && <span className="mobile-nav-badge">{badge}</span>}
          </button>
        )
      })}
    </nav>
  )
}
