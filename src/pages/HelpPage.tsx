import type { ReactElement } from 'react'
import OnboardingCard from '../components/OnboardingCard.tsx'
import MusicSourcesHelp from '../components/ScoreImport/MusicSourcesHelp.tsx'
import { IMPORT_LABEL, SUPPORTED_EXTENSIONS } from '../components/ScoreImport/musicSources.ts'

interface HelpPageProps {
  onboardingOpen: boolean
  onDismissOnboarding: () => void
  onReopenOnboarding: () => void
}

/** Concise instructions (D-106). Sol-fa spellings follow solfa-rules.md (D-054, D-058, D-102). */
function HelpPage({ onboardingOpen, onDismissOnboarding, onReopenOnboarding }: HelpPageProps): ReactElement {
  return (
    <>
      <h1 tabIndex={-1} className="page__title">Help</h1>
      {onboardingOpen ? (
        <OnboardingCard onDismiss={onDismissOnboarding} />
      ) : (
        <p>
          <button type="button" className="import__button" onClick={onReopenOnboarding}>
            Show the quick start guide
          </button>
        </p>
      )}
      <ol className="help__list">
        <li className="help__item">
          <h2>1. Upload music</h2>
          <p>
            Open <a href="#/practise">Practise</a> and press “{IMPORT_LABEL}”, or drop a file on the box. Clef2Do opens{' '}
            {SUPPORTED_EXTENSIONS.join(', ')} files. The file stays on this device. A copy is kept in this browser under “Saved scores on this device”, so you can
            open it again.
          </p>
        </li>
        <li className="help__item">
          <h2>2. Convert a PDF or a photo</h2>
          <p>
            Built-in PDF and photo reading is not available yet. Today, convert on a computer with desktop software
            such as MuseScore or Audiveris, then upload the MusicXML file it makes.
          </p>
          <details className="help__more">
            <summary>Steps, and where to find MusicXML</summary>
            <MusicSourcesHelp />
          </details>
        </li>
        <li className="help__item">
          <h2>3. Review and correct recognition results</h2>
          <p>
            Not available yet. Reading PDFs and photos inside Clef2Do is planned, and so is a screen for checking what
            was recognised. Until then, check a converted score in the program that made it before you export it.
          </p>
        </li>
        <li className="help__item">
          <h2>4. Choose Soprano, Alto, Tenor or Bass</h2>
          <p>
            On <a href="#/practise">Practise</a>, under Playback, find “My part” and pick your voice. Only your part
            plays; the other parts are silent until you choose All parts. A practice link with a part plays the
            other parts quietly instead. A part with no voice name in the file, such as Piano, is
            listed under the name the file gives it.
          </p>
        </li>
        <li className="help__item">
          <h2>5. Read tonic sol-fa</h2>
          <p>
            Do is the home note of the key (movable do). Each note is one short letter, in the order of the scale:
          </p>
          <p className="help__example" aria-label="d r m f s l t d-prime">
            <code>d r m f s l t d'</code>
          </p>
          <ul className="help__notes">
            <li>
              <strong>d r m f s l t</strong> are do, re, mi, fa, sol, la, ti.
            </li>
            <li>
              <strong>Raised notes:</strong> de, ri, me, fi, se, le (a semitone up from do, re, mi, fa, sol, la).
            </li>
            <li>
              <strong>Lowered notes:</strong> moh (lowered mi), loh (lowered la), toh (lowered ti).
            </li>
            <li>
              <strong>Octaves:</strong> an apostrophe after a note means one octave higher (<code>d'</code>), a comma
              means one lower (<code>s,</code>). A note with no mark is in your part’s own middle range.
            </li>
            <li>
              <strong>Length:</strong> a mark after the note. <code>:</code> is one crotchet (a quarter note), <code>.</code>{' '}
              is half of that, <code>:-</code> is two, <code>:-:</code> is three, <code>:-:-</code> is four. A rest is{' '}
              <code>_</code> with a mark, such as <code>_:</code>. A <code>?</code> means the file does not say.
            </li>
            <li>
              A note with no approved syllable (for example a lowered re) is shown by its letter name and marked “Not
              yet supported”.
            </li>
          </ul>
        </li>
        <li className="help__item">
          <h2>6. Play and practise a part</h2>
          <p>
            Press Play on <a href="#/practise">Practise</a>. Use Pause, Stop and Tempo to slow down, set a loop to repeat
            a few measures, and change the key with the transpose control. You can also choose the instrument sound,
            including the Choir Voice prototype. A score that states its tempo opens at that tempo, and when it changes tempo
            the Tempo control scales all of the changes together. Written dynamics (p, f, crescendo) shape the loudness
            unless you turn off “Follow written dynamics”. A part plays at normal loudness until its first written dynamic, so a part
            with markings and one without stay in balance, and a dynamic never changes another part. Slurs and staccato change only
            how the notes sound in the Synth and Pipe Organ voices, never their written lengths, and the sol-fa does not show them.
          </p>
        </li>
        <li className="help__item">
          <h2>7. Find a practice score</h2>
          <p>
            <a href="#/find">Find a Score</a> lists the scores that come with Clef2Do. Search, then press “Load into
            Clef2Do”. Nothing loads until you press it, and the page tells you when it replaces your current score.
          </p>
          <p>
            A practice link (a shared address that ends in <code>#sample=…</code> or <code>#library=…</code>) opens its score
            when you open it in a new tab. If you paste one into a tab that is already open, Clef2Do loads it at once when
            no score is on screen. If a score is on screen, it asks first and changes nothing until you press Load.
          </p>
        </li>
        <li className="help__item">
          <h2>8. Find hymns</h2>
          <p>
            <a href="#/hymns">Hymns</a> is a catalogue you can search by title, number, first line or tune. Each hymn says
            whether it has a four-part SATB score, a playable piano or other arrangement, or no score. Hymns without a
            score cannot be opened. You can save a request for a missing hymn on this device.
          </p>
        </li>
        <li className="help__item">
          <h2>9. If an import fails</h2>
          <p>
            Clef2Do names the file, says what went wrong and keeps your previous score, which stays loaded. Then:
          </p>
          <ul className="help__notes">
            <li>Check the file ends in {SUPPORTED_EXTENSIONS.join(', ')}. A PDF, an image, MIDI or a LilyPond file cannot be opened.</li>
            <li>Export the score again from your notation program as MusicXML or MXL, then choose the file again.</li>
            <li>If a bar is too short or too long, complete it with rests in your notation program, then export again.</li>
            <li>If it keeps failing, use the feedback link at the bottom of any page.</li>
          </ul>
        </li>
      </ol>
    </>
  )
}

export default HelpPage
