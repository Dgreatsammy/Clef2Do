import { useId } from 'react'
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
  const groupName = useId()
  return (
    <div className="mixer">
      <div className="mixer__parts" role="group" aria-label="Mute and solo">
        {parts.map((part, index) => {
          const name = names[index] ?? `Part ${index + 1}`
          return (
            <div key={index} className="mixer__row">
              <span className="mixer__name">
                {name}
                {incomplete[index] === true ? (
                  <span
                    className="mixer__incomplete"
                    title="The file does not say what this part does in some beats, so nothing is played there."
                  >
                    {' '}(incomplete)
                  </span>
                ) : null}
              </span>
              <button
                type="button"
                className="pb-button pb-button--toggle"
                aria-pressed={part.muted}
                aria-label={`Mute ${name}`}
                onClick={() => dispatch({ type: 'toggleMute', part: index })}
              >
                {part.muted ? (
                  <>
                    <span aria-hidden="true">✓ </span>Muted
                  </>
                ) : (
                  'Mute'
                )}
              </button>
              <button
                type="button"
                className="pb-button pb-button--toggle"
                aria-pressed={part.soloed}
                aria-label={`Solo ${name}`}
                onClick={() => dispatch({ type: 'toggleSolo', part: index })}
              >
                {part.soloed ? (
                  <>
                    <span aria-hidden="true">✓ </span>Solo on
                  </>
                ) : (
                  'Solo'
                )}
              </button>
            </div>
          )
        })}
      </div>
      <fieldset className="mixer__mine">
        <legend>My part</legend>
        <div className="mixer__choices">
          <label className="pb-choice">
            <input
              type="radio"
              name={groupName}
              checked={myPart === null}
              onChange={() => dispatch({ type: 'setMyPart', part: null })}
            />
            All parts
          </label>
          {parts.map((_, index) => (
            <label key={index} className="pb-choice">
              <input
                type="radio"
                name={groupName}
                checked={myPart === index}
                onChange={() => dispatch({ type: 'setMyPart', part: index })}
              />
              {names[index] ?? `Part ${index + 1}`}
              {incomplete[index] === true ? <span className="mixer__incomplete"> (incomplete)</span> : null}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}

export default PartMixer
