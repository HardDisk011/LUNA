import { useEffect, useMemo, useRef, useState } from 'react'
import { Command, CornerDownLeft } from 'lucide-react'

import { useI18n } from '../lib/i18n'

export interface PaletteAction {
  id: string
  label: string
  hint?: string
  keywords?: string
  run: () => void
}

interface CommandPaletteProps {
  actions: PaletteAction[]
  onClose: () => void
}

export function CommandPalette({ actions, onClose }: CommandPaletteProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return actions
    return actions.filter((action) =>
      `${action.label} ${action.hint ?? ''} ${action.keywords ?? ''}`.toLowerCase().includes(needle),
    )
  }, [actions, query])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    setActive(0)
  }, [query])

  const run = (action: PaletteAction | undefined) => {
    if (!action) return
    onClose()
    action.run()
  }

  return (
    <div className="palette-backdrop" onPointerDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" onPointerDown={(event) => event.stopPropagation()}>
        <div className="palette-input">
          <Command size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('palette.placeholder')}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose()
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setActive((current) => Math.min(filtered.length - 1, current + 1))
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault()
                setActive((current) => Math.max(0, current - 1))
              }
              if (event.key === 'Enter') {
                event.preventDefault()
                run(filtered[active])
              }
            }}
          />
        </div>
        <div className="palette-list">
          {filtered.length === 0 ? (
            <div className="palette-empty">{t('palette.empty')}</div>
          ) : (
            filtered.map((action, index) => (
              <button
                key={action.id}
                type="button"
                className={`palette-item${index === active ? ' palette-item--active' : ''}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => run(action)}
              >
                <span>{action.label}</span>
                {action.hint && <small>{action.hint}</small>}
                {index === active && <CornerDownLeft size={13} />}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
