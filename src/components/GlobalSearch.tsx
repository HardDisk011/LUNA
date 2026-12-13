import { useMemo, useState } from 'react'
import { FileText, MessageSquare, NotebookPen, Search, StickyNote } from 'lucide-react'

import { useI18n } from '../lib/i18n'
import type { Note } from '../lib/notes'
import { searchAll, type SearchHit } from '../lib/search'
import type { ChatSession } from '../lib/sessions'
import { Modal } from './Modal'

interface GlobalSearchProps {
  sessions: ChatSession[]
  notes: Note[]
  files?: { name: string; text: string }[]
  onOpenSession: (sessionId: string) => void
  onOpenNote: (noteId: string) => void
  onClose: () => void
}

const ICONS = {
  message: MessageSquare,
  summary: NotebookPen,
  file: FileText,
  note: StickyNote,
} as const

export function GlobalSearch({ sessions, notes, files, onOpenSession, onOpenNote, onClose }: GlobalSearchProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')

  const hits = useMemo(
    () => (query.trim().length >= 2 ? searchAll(query, { sessions, notes, files }) : []),
    [query, sessions, notes, files],
  )

  const open = (hit: SearchHit) => {
    if (hit.type === 'note' && hit.noteId) {
      onOpenNote(hit.noteId)
      return
    }
    if (hit.sessionId) {
      onOpenSession(hit.sessionId)
    }
  }

  return (
    <Modal title={t('search.title')} subtitle={t('search.subtitle')} onClose={onClose} wide>
      <label className="search-field global-search-field">
        <Search size={16} />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('search.placeholder')}
        />
      </label>

      {query.trim().length < 2 ? (
        <p className="settings-hint">{t('search.hint')}</p>
      ) : hits.length === 0 ? (
        <div className="empty-state">{t('search.empty')}</div>
      ) : (
        <div className="search-hits">
          {hits.map((hit) => {
            const Icon = ICONS[hit.type]
            return (
              <button key={hit.id} type="button" className="search-hit" onClick={() => open(hit)}>
                <span className={`search-hit-type search-hit-type--${hit.type}`}>
                  <Icon size={13} />
                </span>
                <span className="search-hit-body">
                  <span className="search-hit-title">
                    {hit.title}
                    {hit.page !== undefined && <span className="tag">pag. {hit.page}</span>}
                  </span>
                  <span className="search-hit-snippet">{hit.snippet}</span>
                </span>
                <span className="search-hit-score">{hit.score}</span>
              </button>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
