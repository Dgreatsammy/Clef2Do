import type { ReactElement } from 'react'

type Syllable = 'Do' | 'Re' | 'Mi' | 'Fa' | 'La' | 'Ti'

interface VoiceLine {
  id: 'S' | 'A' | 'T' | 'B'
  name: string
  // Each measure holds exactly four beats, one syllable per beat.
  measures: readonly (readonly Syllable[])[]
}

// Illustrative static sample data only. Not parsed from MusicXML.
const SAMPLE_VOICES: readonly VoiceLine[] = [
  {
    id: 'S',
    name: 'Soprano',
    measures: [
      ['Mi', 'Mi', 'Fa', 'Mi'],
      ['La', 'Fa', 'Mi', 'Re'],
      ['Fa', 'Mi', 'Re', 'Do'],
    ],
  },
  {
    id: 'A',
    name: 'Alto',
    measures: [
      ['Do', 'Do', 'Re', 'Do'],
      ['Fa', 'Re', 'Do', 'Ti'],
      ['La', 'Do', 'Ti', 'Do'],
    ],
  },
  {
    id: 'T',
    name: 'Tenor',
    measures: [
      ['La', 'La', 'Ti', 'La'],
      ['La', 'Fa', 'La', 'La'],
      ['Fa', 'La', 'Fa', 'Mi'],
    ],
  },
  {
    id: 'B',
    name: 'Bass',
    measures: [
      ['Do', 'Do', 'Fa', 'Do'],
      ['Fa', 'Fa', 'La', 'Fa'],
      ['La', 'Fa', 'Fa', 'Do'],
    ],
  },
]

function ScorePreview(): ReactElement {
  return (
    <section className="score-preview" aria-labelledby="score-preview-title">
      <div className="score-preview__head">
        <h2 id="score-preview-title">Score preview</h2>
        <p className="score-preview__notice" role="note">
          <strong>Static sample.</strong> Illustrative data only. This is not
          an imported score. Do = tonic.
        </p>
      </div>

      <ul className="score-preview__voices" aria-label="Voice parts">
        {SAMPLE_VOICES.map((voice) => (
          <li
            key={voice.id}
            className={`voice voice--${voice.id.toLowerCase()}`}
            aria-label={`${voice.name} part`}
          >
            <div className="voice__label">
              <abbr className="voice__abbr" title={voice.name}>
                {voice.id}
              </abbr>
              <span className="voice__name">{voice.name}</span>
            </div>
            <ol className="voice__measures">
              {voice.measures.map((beats, m) => (
                <li
                  key={m}
                  className="measure"
                  aria-label={`${voice.name}, measure ${m + 1}`}
                >
                  <span className="measure__number" aria-hidden="true">
                    {m + 1}
                  </span>
                  <ol className="measure__beats">
                    {beats.map((syllable, b) => (
                      <li
                        key={b}
                        className="beat"
                        aria-label={`Beat ${b + 1}: ${syllable}`}
                      >
                        {syllable}
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default ScorePreview
