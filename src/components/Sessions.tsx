import { useMemo, useRef, useState, type ChangeEvent } from 'react'

import { useI18n } from '../lib/i18n'
import type { ChatSession } from '../lib/sessions'
import { Modal } from './Modal'

interface SessionsProps {
  sessions: ChatSession[]
  activeId: string
  onSelect: (session: ChatSession) => void
  onNew: () => void
  onDelete: (id: string) => void
  onRename: (id: string, title: string) => void
  onUpdateTags: (id: string, tags: string[]) => void
  onExport: (session: ChatSession, format: 'json' | 'md') => void
  onExportAll: () => void
  onImport: (file: File) => void
  onClose: () => void
}

const formatDate = (value: number) =>
  new Date(value).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export function Sessions({
  sessions,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onRename,
  onUpdateTags,
  onExport,
  onExportAll,
  onImport,
  onClose,
}: SessionsProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [tagDraft, setTagDraft] = useState<Record<string, string>>({})
  const fileRef = useRef<HTMLInputElement>(null)

  const allTags = useMemo(() => Array.from(new Set(sessions.flatMap((s) => s.tags))).sort(), [sessions])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return sessions.filter((session) => {
      if (tagFilter && !session.tags.includes(tagFilter)) return false
      if (!needle) return true
      return (
        session.title.toLowerCase().includes(needle) ||
        session.model.toLowerCase().includes(needle) ||
        session.tags.some((tag) => tag.toLowerCase().includes(needle)) ||
        session.summary.toLowerCase().includes(needle) ||
        session.messages.some((message) => message.content.toLowerCase().includes(needle))
      )
    })
  }, [sessions, query, tagFilter])

  const commitRename = () => {
    if (!renamingId) return
    const title = renameValue.trim()
    if (title) onRename(renamingId, title)
    setRenamingId(null)
  }

  const commitTags = (session: ChatSession) => {
    const raw = tagDraft[session.id] ?? session.tags.join(', ')
    const tags = raw.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 12)
    onUpdateTags(session.id, tags)
  }

  const handleImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) onImport(file)
    event.target.value = ''
  }

  return (
    <Modal title={t('sessions.title')} subtitle={t('sessions.subtitle')} onClose={onClose} wide>
      <div className="sessions-toolbar">
        <label className="search-field">
          <span>{t('sessions.search')}</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('sessions.searchPlaceholder')} />
        </label>
        <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label={t('sessions.filterTag')}>
          <option value="">{t('sessions.allTags')}</option>
          {allTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
        </select>
        <button type="button" className="ghost-button" onClick={onNew}>{t('sessions.new')}</button>
        <button type="button" className="ghost-button" onClick={onExportAll} disabled={sessions.length === 0}>{t('sessions.exportAll')}</button>
        <button type="button" className="ghost-button" onClick={() => fileRef.current?.click()}>{t('sessions.import')}</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={handleImport} />
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">{sessions.length ? t('sessions.noResults') : t('sessions.none')}</div>
      ) : (
        <div className="session-list">
          {filtered.map((session) => (
            <div key={session.id} className={`session-row${session.id === activeId ? ' session-row--active' : ''}`}>
              <div className="session-main">
                {renamingId === session.id ? (
                  <input
                    className="session-rename"
                    value={renameValue}
                    autoFocus
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenamingId(null) }}
                  />
                ) : (
                  <button type="button" className="session-open" onClick={() => onSelect(session)}>
                    <strong>{session.title}</strong>
                    <span>{formatDate(session.updatedAt)} · {session.messages.length} {t('sessions.messagesShort')}{session.model ? ` · ${session.model}` : ''}</span>
                  </button>
                )}
                <div className="session-tags">
                  <input
                    value={tagDraft[session.id] ?? session.tags.join(', ')}
                    onChange={(e) => setTagDraft((c) => ({ ...c, [session.id]: e.target.value }))}
                    onBlur={() => commitTags(session)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { commitTags(session); (e.target as HTMLInputElement).blur() } }}
                    placeholder={t('sessions.tagsPlaceholder')}
                    aria-label={t('sessions.tagAria', { title: session.title })}
                  />
                </div>
              </div>
              <div className="session-actions">
                <button type="button" onClick={() => { setRenamingId(session.id); setRenameValue(session.title) }}>{t('sessions.rename')}</button>
                <button type="button" onClick={() => onExport(session, 'json')}>JSON</button>
                <button type="button" onClick={() => onExport(session, 'md')}>MD</button>
                <button type="button" className="danger-text" onClick={() => { if (window.confirm(t('sessions.deleteConfirm', { title: session.title }))) onDelete(session.id) }}>{t('common.delete')}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
