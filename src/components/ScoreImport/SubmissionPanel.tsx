import { useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import {
  CONSENT_TEXT,
  RIGHTS_LABELS,
  addSubmission,
  deleteSubmission,
  exportJson,
  issueUrl,
  loadSubmissions,
  markExported,
  updateSubmission,
} from '../../catalogue/submissions.ts'
import type { ScoreFile, Submission, SubmissionRights } from '../../catalogue/submissions.ts'
import { SUGGEST_FEATURE_URL } from '../../share/externalLinks.ts'

interface Form {
  number: string
  title: string
  tune: string
  metre: string
  topic: string
  lyricsSource: string
  scoreFile: ScoreFile
  rights: SubmissionRights | ''
  name: string
  contact: string
  consent: boolean
}

const EMPTY: Form = { number: '', title: '', tune: '', metre: '', topic: '', lyricsSource: '', scoreFile: 'unsure', rights: '', name: '', contact: '', consent: false }

const STATUS_TEXT = { saved: 'Saved on this device only', exported: 'Exported or prepared. We cannot tell whether it was sent or received' } as const

function download(name: string, text: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch {
    return false
  }
}

/** A request started from a card: the hymn and tune whose score is missing. `n` changes on every press so the same card can ask twice. */
export interface RequestPrefill {
  n: number
  number: string
  title: string
  tune: string
  metre: string
}

/** The "Request or submit a hymn" form and the list of what this device holds. Local only: nothing is sent by the app. */
function SubmissionPanel({ prefill = null }: { prefill?: RequestPrefill | null }): ReactElement {
  const uid = useId()
  const id = (k: string): string => `${uid}-${k}`
  const [items, setItems] = useState<Submission[]>(() => loadSubmissions())
  const [form, setForm] = useState<Form>(EMPTY)
  const [editing, setEditing] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const issueNote = id('issue-note')
  const panel = useRef<HTMLDetailsElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  // A "Request this score" press fills the form (state set during render, as React advises), then opens the panel and moves focus.
  // If the form holds input the person typed or an edit in progress, it is kept and the person chooses (never replaced silently).
  const [handled, setHandled] = useState(0)
  const [baseline, setBaseline] = useState<Form>(EMPTY)
  const [pending, setPending] = useState<RequestPrefill | null>(null)
  const formFrom = (p: RequestPrefill): Form => ({ ...EMPTY, number: p.number, title: p.title, tune: p.tune, metre: p.metre })
  const fillFrom = (p: RequestPrefill): void => {
    const next = formFrom(p)
    setEditing(null)
    setError('')
    setMessage('')
    setForm(next)
    setBaseline(next)
    setPending(null)
  }
  if (prefill !== null && prefill.n !== handled) {
    setHandled(prefill.n)
    const unsaved = editing !== null || (Object.keys(EMPTY) as (keyof Form)[]).some((k) => form[k] !== baseline[k])
    if (unsaved) setPending(prefill)
    else fillFrom(prefill)
  }
  useEffect(() => {
    if (prefill === null) return
    if (panel.current !== null) panel.current.open = true
    if (pending === null) titleInput.current?.focus()
    panel.current?.scrollIntoView?.({ block: 'start' })
    // Runs when a new request arrives only; `pending` is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill])
  const set = (key: keyof Form) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: event.target.type === 'checkbox' ? (event.target as HTMLInputElement).checked : event.target.value }))

  function submit(event: { preventDefault: () => void }): void {
    event.preventDefault()
    const input = { ...form, rights: form.rights === '' ? undefined : form.rights }
    const result = editing === null ? addSubmission(input) : updateSubmission(editing, input)
    if (!result.ok) {
      setError(result.message)
      setMessage('')
      return
    }
    setError('')
    setItems(result.all)
    setForm(EMPTY)
    setBaseline(EMPTY)
    setMessage(editing === null ? 'Saved on this device. It has not been sent.' : 'Changes saved on this device. It has not been sent.')
    setEditing(null)
  }

  function exportFile(list: readonly Submission[], name: string): void {
    if (!download(name, exportJson(list))) {
      setError('This browser could not make the file. Try another browser.')
      return
    }
    const marked = markExported(list.map((s) => s.id))
    setItems(marked.all)
    if (!marked.ok) {
      setMessage('')
      setError('The file was made, but this device could not record that it was exported.')
      return
    }
    setError('')
    setMessage('File made. Send it to the project yourself; the app does not send anything.')
  }

  return (
    <details className="library__details catalogue__requests" id="request-a-hymn" ref={panel}>
      <summary>Request or submit a hymn</summary>
      <h2 className="sr-only">Request or submit a hymn</h2>
      <p className="guide__note">
        Missing a hymn? Fill in what you know. It is saved in this browser only. Nothing is sent by Clef2Do, and a score file you have is not uploaded or
        attached. When you are ready, export a file or open a prepared message and send it yourself. A request is never an acceptance: the catalogue only
        grows from sources whose rights are checked.
      </p>
      {pending !== null ? (
        <div role="group" aria-label="A new request is waiting" className="catalogue__pending">
          <p role="status">
            You have an unsaved request in the form. Replace it with “{pending.title}”{pending.tune === '' ? '' : `, tune ${pending.tune}`}, or keep what you have typed?
          </p>
          <button type="button" className="import__button" onClick={() => fillFrom(pending)}>
            Replace my draft
          </button>{' '}
          <button type="button" className="import__button" onClick={() => setPending(null)}>
            Keep my draft
          </button>
        </div>
      ) : null}
      <form className="catalogue__form" onSubmit={submit} aria-label={editing === null ? 'New hymn request' : 'Edit hymn request'}>
        <label htmlFor={id('number')}>Hymn number (optional)</label>
        <input id={id('number')} className="library__input" value={form.number} onChange={set('number')} autoComplete="off" inputMode="text" maxLength={8} />
        <label htmlFor={id('title')}>Hymn title</label>
        <input id={id('title')} ref={titleInput} className="library__input" value={form.title} onChange={set('title')} autoComplete="off" />
        <label htmlFor={id('tune')}>Tune name (optional)</label>
        <input id={id('tune')} className="library__input" value={form.tune} onChange={set('tune')} autoComplete="off" />
        <label htmlFor={id('metre')}>Metre (optional, for example 8.7.8.7 or CM)</label>
        <input id={id('metre')} className="library__input" value={form.metre} onChange={set('metre')} autoComplete="off" />
        <label htmlFor={id('topic')}>Topic (optional)</label>
        <input id={id('topic')} className="library__input" value={form.topic} onChange={set('topic')} autoComplete="off" />
        <label htmlFor={id('words')}>Where the words come from, or notes about them (optional)</label>
        <textarea id={id('words')} className="library__input catalogue__text" rows={3} value={form.lyricsSource} onChange={set('lyricsSource')} />
        <fieldset className="catalogue__fieldset">
          <legend>Do you have a MusicXML or MXL file?</legend>
          {(['yes', 'no', 'unsure'] as const).map((v) => (
            <label key={v} className="catalogue__choice">
              <input type="radio" name={id('file')} checked={form.scoreFile === v} onChange={() => setForm((f) => ({ ...f, scoreFile: v }))} />
              {v === 'yes' ? 'Yes' : v === 'no' ? 'No' : 'Not sure'}
            </label>
          ))}
        </fieldset>
        <label htmlFor={id('rights')}>Rights statement</label>
        <select id={id('rights')} className="library__input" value={form.rights} onChange={set('rights')} required>
          <option value="">Choose…</option>
          {(Object.keys(RIGHTS_LABELS) as SubmissionRights[]).map((r) => (
            <option key={r} value={r}>
              {RIGHTS_LABELS[r]}
            </option>
          ))}
        </select>
        <label htmlFor={id('name')}>Your name (optional)</label>
        <input id={id('name')} className="library__input" value={form.name} onChange={set('name')} autoComplete="name" />
        <label htmlFor={id('contact')}>Email or other contact (optional)</label>
        <input id={id('contact')} className="library__input" value={form.contact} onChange={set('contact')} autoComplete="email" />
        <label className="catalogue__choice catalogue__consent">
          <input type="checkbox" checked={form.consent} onChange={set('consent')} />
          <span>{CONSENT_TEXT}</span>
        </label>
        <div className="catalogue__actions">
          <button type="submit" className="import__button">
            {editing === null ? 'Save on this device' : 'Save changes'}
          </button>
          {editing !== null ? (
            <button
              type="button"
              className="import__button"
              onClick={() => {
                setEditing(null)
                setForm(EMPTY)
                setError('')
              }}
            >
              Cancel editing
            </button>
          ) : null}
        </div>
      </form>
      <p role="status" className="library__count">
        {message}
      </p>
      {error !== '' ? (
        <p role="alert" className="library__error">
          {error}
        </p>
      ) : null}
      <h3 className="catalogue__heading">On this device ({items.length})</h3>
      {items.length === 0 ? <p className="library__meta">Nothing saved yet. Your own requests are listed here and are kept separate from the catalogue.</p> : null}
      {items.length > 0 ? (
        <p id={issueNote} className="guide__hint" data-testid="issue-warning">
          “Prepare GitHub issue” makes a public post that includes the title, tune, metre, topic and your notes about the words. Do not put private details or copyrighted text in those fields.
        </p>
      ) : null}
      <ul className="catalogue__list catalogue__submissions" role="list">
        {items.map((s) => {
          const name = s.title !== '' ? s.title : `number ${s.number}`
          return (
            <li key={s.id} className="catalogue__saved" data-testid="submission">
              <span className="catalogue__submission-text">
                <strong>{s.title !== '' ? s.title : 'No title'}</strong>
                {s.number !== '' ? `, No. ${s.number}` : ''}
                <br />
                <span className="library__meta">
                  {STATUS_TEXT[s.status]}. Rights: {RIGHTS_LABELS[s.rights]}.
                </span>
              </span>
              <span className="catalogue__actions">
                <button
                  type="button"
                  className="import__button"
                  aria-label={`Edit ${name}`}
                  onClick={() => {
                    setEditing(s.id)
                    setError('')
                    setMessage('')
                    setForm({ ...s, rights: s.rights, consent: false })
                  }}
                >
                  Edit
                </button>
                <button type="button" className="import__button" aria-label={`Export ${name} as a file`} onClick={() => exportFile([s], 'clef2do-hymn-request.json')}>
                  Export
                </button>
                <a
                  className="import__button catalogue__link"
                  href={issueUrl(s)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Prepare GitHub issue: ${name} (opens a website)`}
                  aria-describedby={issueNote}
                  onClick={() => {
                    const marked = markExported([s.id])
                    setItems(marked.all)
                    if (!marked.ok) setError('The prepared issue was opened, but this device could not record that.')
                  }}
                >
                  Prepare GitHub issue
                </a>
                {confirming === s.id ? (
                  <>
                    <button
                      type="button"
                      className="import__button"
                      aria-label={`Confirm: delete ${name} from this device`}
                      onClick={() => {
                        const result = deleteSubmission(s.id)
                        setItems(result.all)
                        setConfirming(null)
                        if (result.ok) {
                          setError('')
                          setMessage('Deleted from this device.')
                        } else {
                          setMessage('')
                          setError(`Not deleted. ${result.message}`)
                        }
                      }}
                    >
                      Delete for good
                    </button>
                    <button type="button" className="import__button" onClick={() => setConfirming(null)}>
                      Keep it
                    </button>
                  </>
                ) : (
                  <button type="button" className="import__button" aria-label={`Delete ${name}`} onClick={() => setConfirming(s.id)}>
                    Delete
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {items.length > 0 ? (
        <p className="catalogue__actions">
          <button type="button" className="import__button" onClick={() => exportFile(items, 'clef2do-hymn-requests.json')}>
            Export all as a file
          </button>
          <a href={SUGGEST_FEATURE_URL} target="_blank" rel="noopener noreferrer">
            Or use the feedback form
          </a>{' '}
          <span className="guide__hint">(opens a website; needs internet). The prepared GitHub issue is public and leaves out your name and contact.</span>
        </p>
      ) : null}
    </details>
  )
}

export default SubmissionPanel
