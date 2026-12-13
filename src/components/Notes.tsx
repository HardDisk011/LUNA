import { useMemo, useState } from 'react'
import { FileText, Plus, Save, Search, Trash2 } from 'lucide-react'

import { useI18n } from '../lib/i18n'
import { createNote, upsertNote, type Note } from '../lib/notes'
import { Modal } from './Modal'

interface NotesProps {
  notes: Note[]
  onChange: (notes: Note[]) => void
  sessionId?: string
  onClose: () => void
}

export function Notes({ notes, onChange, sessionId, onClose }: NotesProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<Note | null>(null)
  const [tagText, setTagText] = useState('')

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return notes
    return notes.filter(
      (note) =>
        note.title.toLowerCase().includes(needle) ||
        note.body.toLowerCase().includes(needle) ||
        note.tags.some((tag) => tag.toLowerCase().includes(needle)),
    )
  }, [notes, query])

  const startNew = () => {
    const note = createNote({ sessionId })
    setDraft(note)
    setTagText('')
  }

  const open = (note: Note) => {
    setDraft(note)
    setTagText(note.tags.join(', '))
  }

  const save = () => {
    if (!draft) return
    const tags = tagText.split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 20)
    const next = { ...draft, tags, title: draft.title.trim() || 'Senza titolo' }
    onChange(upsertNote(notes, next))
    setDraft(next)
  }

  const remove = (id: string) => {
    onChange(notes.filter((note) => note.id !== id))
    if (draft?.id === id) setDraft(null)
  }

  return (
    <Modal title={t('notes.title')} subtitle={t('notes.subtitle')} onClose={onClose} wide>
      <div className="notes-layout">
        <div className="notes-list">
          <div className="notes-toolbar">
            <label className="search-field">
              <Search size={14} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('notes.searchPlaceholder')} />
            </label>
            <button type="button" className="ghost-button" onClick={startNew}>
              <Plus size={14} /> {t('notes.new')}
            </button>
          </div>
          {filtered.length === 0 ? (
            <div className="empty-state">{t('notes.empty')}</div>
          ) : (
            <div className="notes-items">
              {filtered.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  className={`note-item${draft?.id === note.id ? ' note-item--active' : ''}`}
                  onClick={() => open(note)}
                >
                  <strong>{note.title}</strong>
                  <span>{note.body.slice(0, 90) || '—'}</span>
                  {note.tags.length > 0 && (
                    <div className="note-tags">
                      {note.tags.map((tag) => (
                        <span key={tag} className="tag">{tag}</span>
                      ))}
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="notes-editor">
          {draft ? (
            <>
              <input
                className="note-title-input"
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                placeholder={t('notes.titleField')}
              />
              <input
                className="note-tags-input"
                value={tagText}
                onChange={(event) => setTagText(event.target.value)}
                placeholder={t('notes.tagsField')}
              />
              <textarea
                className="settings-textarea note-body"
                value={draft.body}
                onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                rows={14}
                placeholder={t('notes.bodyField')}
              />
              <div className="notes-editor-actions">
                <button type="button" className="primary-button" onClick={save}>
                  <Save size={14} /> {t('common.save')}
                </button>
                {notes.some((note) => note.id === draft.id) && (
                  <button type="button" className="ghost-button danger-text" onClick={() => remove(draft.id)}>
                    <Trash2 size={14} /> {t('common.delete')}
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="notes-placeholder">
              <FileText size={28} />
              <p>{t('notes.empty')}</p>
              <button type="button" className="ghost-button" onClick={startNew}>
                <Plus size={14} /> {t('notes.new')}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
