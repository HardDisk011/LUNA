import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Check, Download, FilePlus2, Pencil, Search, Trash2, Upload } from 'lucide-react'

import type { ChatSession } from '../lib/sessions'
import { Modal } from './Modal'

interface SessionsProps {
  sessions: ChatSession[]
  activeId: string
  onSelect: (session: ChatSession) => void
  onNew: () => void
  onDelete: (id: string) => void
  onRename: (id: string, title: string) => void
  onExport: (session: ChatSession) => void
  onImport: (file: File) => void
  onClose: () => void
}

const formatDate = (value: number) =>
  new Date(value).toLocaleString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

export function Sessions({
  sessions,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onRename,
  onExport,
  onImport,
  onClose,
}: SessionsProps) {
  const [query, setQuery] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return sessions
    return sessions.filter(
      (session) =>
        session.title.toLowerCase().includes(needle) ||
        session.summary.toLowerCase().includes(needle) ||
        session.facts.some((fact) => fact.toLowerCase().includes(needle)) ||
        session.messages.some((message) => message.content.toLowerCase().includes(needle)),
    )
  }, [sessions, query])

  const startRename = (session: ChatSession) => {
    setRenamingId(session.id)
    setRenameValue(session.title)
  }

  const commitRename = () => {
    if (!renamingId) return
    const title = renameValue.trim()
    if (title) onRename(renamingId, title)
    setRenamingId(null)
  }

  const handleImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) onImport(file)
    event.target.value = ''
  }

  return (
    <Modal
      title="Sessioni di chat"
      subtitle="Le conversazioni vengono salvate automaticamente in questo browser."
      onClose={onClose}
      wide
    >
      <div className="sessions-toolbar">
        <label className="search-field">
          <Search size={14} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cerca nelle sessioni…"
            aria-label="Cerca nelle sessioni"
          />
        </label>
        <button type="button" className="ghost-button" onClick={onNew}>
          <FilePlus2 size={14} /> Nuova
        </button>
        <button type="button" className="ghost-button" onClick={() => fileRef.current?.click()}>
          <Upload size={14} /> Importa
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={handleImport} />
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          {sessions.length ? 'Nessuna sessione corrisponde alla ricerca.' : 'Nessuna sessione salvata.'}
        </div>
      ) : (
        <div className="session-list">
          {filtered.map((session) => (
            <div key={session.id} className={`session-row${session.id === activeId ? ' session-row--active' : ''}`}>
              {renamingId === session.id ? (
                <input
                  className="session-rename"
                  value={renameValue}
                  autoFocus
                  onChange={(event) => setRenameValue(event.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commitRename()
                    if (event.key === 'Escape') setRenamingId(null)
                  }}
                  aria-label="Nuovo titolo sessione"
                />
              ) : (
                <button type="button" className="session-open" onClick={() => onSelect(session)}>
                  <strong>{session.title}</strong>
                  <span>
                    {formatDate(session.updatedAt)} · {session.messages.length} messaggi
                    {session.model ? ` · ${session.model}` : ''}
                  </span>
                </button>
              )}
              <div className="session-actions">
                <button type="button" title="Rinomina" onClick={() => startRename(session)}>
                  <Pencil size={13} />
                </button>
                <button type="button" title="Esporta JSON" onClick={() => onExport(session)}>
                  <Download size={13} />
                </button>
                <button
                  type="button"
                  title="Elimina"
                  onClick={() => {
                    if (window.confirm(`Eliminare "${session.title}"?`)) onDelete(session.id)
                  }}
                >
                  <Trash2 size={13} />
                </button>
                {session.id === activeId && <Check size={14} className="session-active-mark" />}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
