import {
  Brain,
  Columns3,
  Gauge,
  HardDrive,
  MessageSquare,
  NotebookPen,
  Search,
  Settings2,
  type LucideIcon,
} from 'lucide-react'

import { useI18n } from '../lib/i18n'

export type RailSection =
  | 'sessions'
  | 'compare'
  | 'benchmark'
  | 'models'
  | 'review'
  | 'notes'
  | 'search'
  | 'settings'

interface SideRailProps {
  modelCount: number
  dueCount: number
  active?: RailSection
  onSelect: (section: RailSection) => void
}

interface RailItem {
  id: RailSection
  icon: LucideIcon
  labelKey: string
}

const PRIMARY: RailItem[] = [
  { id: 'sessions', icon: MessageSquare, labelKey: 'rail.sessions' },
  { id: 'search', icon: Search, labelKey: 'rail.search' },
]

const STUDY: RailItem[] = [
  { id: 'review', icon: Brain, labelKey: 'rail.review' },
  { id: 'notes', icon: NotebookPen, labelKey: 'rail.notes' },
]

const MODELS: RailItem[] = [
  { id: 'compare', icon: Columns3, labelKey: 'rail.compare' },
  { id: 'benchmark', icon: Gauge, labelKey: 'rail.benchmark' },
  { id: 'models', icon: HardDrive, labelKey: 'rail.models' },
]

export function SideRail({ modelCount, dueCount, active, onSelect }: SideRailProps) {
  const { t } = useI18n()

  const renderItem = (item: RailItem) => {
    const Icon = item.icon
    const badge = item.id === 'review' && dueCount > 0 ? (dueCount > 99 ? '99+' : String(dueCount)) : null
    return (
      <button
        key={item.id}
        type="button"
        className={`rail-button${active === item.id ? ' rail-button--active' : ''}`}
        title={t(item.labelKey)}
        aria-current={active === item.id ? 'page' : undefined}
        onClick={() => onSelect(item.id)}
      >
        <Icon size={17} />
        <span className="rail-label">{t(item.labelKey)}</span>
        {badge && <span className="rail-badge">{badge}</span>}
      </button>
    )
  }

  return (
    <nav className="side-rail" aria-label="Navigazione principale">
      <div className="rail-group">{PRIMARY.map(renderItem)}</div>
      <div className="rail-separator" />
      <div className="rail-group">{STUDY.map(renderItem)}</div>
      <div className="rail-separator" />
      <div className="rail-group">{MODELS.map(renderItem)}</div>
      <div className="rail-spacer" />
      <div className="rail-group">
        <button
          type="button"
          className={`rail-button${active === 'settings' ? ' rail-button--active' : ''}`}
          title={t('rail.settings')}
          onClick={() => onSelect('settings')}
        >
          <Settings2 size={17} />
          <span className="rail-label">{t('rail.settings')}</span>
        </button>
      </div>
      <div className="rail-status">
        {modelCount} {t('app.models')}
      </div>
    </nav>
  )
}
