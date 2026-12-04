import type { Dispatch, ReactElement } from 'react'
import type { PartMixState } from '../../audio/types.ts'
import type { PlaybackAction } from '../../state/playbackState.ts'

interface PartMixerProps {
  /** Display names in score order, e.g. Soprano. */
  names: string[]
  /** True for a part whose playback leaves out unresolved time (D-044); flagged in its row. */
  incomplete?: boolean[]
  parts: PartMixState[]
  myPart: number | null
  dispatch: Dispatch<PlaybackAction>
}

function PartMixer({ names, incomplete = [], parts, myPart, dispatch }: PartMixerProps): ReactElement {
  const choices: { name: string; part: number | null }[] = [
    { name: 'All parts', part: null },
    ...parts.map((_, index) => ({ name: names[index] ?? `Part ${index + 1}`, part: index })),
  ]
  return (
    <div className="mixer">
      <div className="mixer__parts" role="group" aria-label="Solo">
        {parts.map((part, index) => {
          const name = names[index] ?? `Part ${index + 1}`
          return (
            <div key={index} className="mixer__row">
              <button
                type="button"
                className="pb-button pb-button--toggle"
                aria-pressed={part.soloed}
                aria-label={`Solo ${name}`}
                onClick={() => dispatch({ type: 'toggleSolo', part: index })}
              >
                {part.soloed ? (
                  <>
                    <span aria-hidden="true">✓ </span>
                    {name}
                  </>
                ) : (
                  name
                )}
              </button>
              {incomplete[index] === true ? (
                <span
                  className="mixer__incomplete"
                  title="The file does not say what this part does in some beats, so nothing is played there."
                >
                  (incomplete)
                </span>
              ) : null}
            </div>
          )
        })}
      </div>
      <div className="mixer__mine">
        <span className="mixer__mine-label" aria-hidden="true">
          My part
        </span>
        <div className="mixer__choices" role="group" aria-label="My part">
          {choices.map((choice) => {
            const pressed = choice.part === null ? myPart === null && !parts.some((p) => p.soloed) : myPart === choice.part
            return (
              <button
                key={choice.name}
                type="button"
                className="pb-button pb-button--toggle"
                aria-pressed={pressed}
                onClick={() => dispatch({ type: 'setMyPart', part: choice.part })}
              >
                {pressed ? <span aria-hidden="true">✓ </span> : null}
                {choice.name}
                {choice.part !== null && incomplete[choice.part] === true ? (
                  <span className="mixer__incomplete"> (incomplete)</span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default PartMixer
