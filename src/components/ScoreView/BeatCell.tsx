import { Fragment, memo } from 'react'
import type { ReactElement } from 'react'
import { UNRESOLVED_LABEL, UNRESOLVED_TITLE } from '../../presentation/scoreViewModel.ts'
import type { ViewCell } from '../../presentation/scoreViewModel.ts'
import { UNRESOLVED_MARK, compactBeatTokens, durationSpoken } from '../../presentation/compactNotation.ts'
import { DEFAULT_NOTATION_STYLE } from '../../presentation/compactNotation.ts'
import type { NotationStyle } from '../../presentation/compactNotation.ts'
import { splitRegisterMarks } from '../../music/solfa/register.ts'

interface BeatCellProps {
  cell: ViewCell
  /** True while playback is sounding this beat. */
  active: boolean
  /** Display style only; the cell is the same object in both styles. */
  notation?: NotationStyle
}

// memo: with stable `cell` objects and a boolean `active`, only the two cells that change at a beat re-render.
const BeatCell = memo(function BeatCell({ cell, active, notation = DEFAULT_NOTATION_STYLE }: BeatCellProps): ReactElement {
  if (notation === 'compact') return <CompactBeat cell={cell} active={active} />
  const className = active ? `beat beat--${cell.kind} beat--active` : `beat beat--${cell.kind}`
  const current = active ? 'true' : undefined

  if (cell.kind === 'held') {
    return (
      <li className={className} aria-current={current}>
        <span className="sr-only">held</span>
      </li>
    )
  }
  if (cell.kind === 'rest') {
    return (
      <li className={className} aria-current={current}>
        <span className="sr-only">rest</span>
      </li>
    )
  }
  if (cell.kind === 'unresolved') {
    // D-044: time the file does not establish for this voice. Visibly marked, never shown as a rest.
    return (
      <li className={className} aria-current={current} title={UNRESOLVED_TITLE}>
        <span className="beat__unresolved" aria-hidden="true">?</span>
        <span className="sr-only">{UNRESOLVED_LABEL}</span>
      </li>
    )
  }
  if (cell.kind === 'empty') {
    return (
      <li className={className} aria-current={current}>
        <span className="sr-only">no note</span>
      </li>
    )
  }

  return (
    <li className={className} aria-current={current}>
      {cell.items.map((item, index) => (
        <Fragment key={index}>
          {index > 0 && cell.separator !== '' ? (
            <span className="note__separator" aria-hidden="true">
              {cell.separator}
            </span>
          ) : null}
          {item.kind === 'rest' ? (
            <span className="note note--rest">
              <span className="sr-only">rest</span>
            </span>
          ) : item.kind === 'unresolved' ? (
            <span className="note note--unresolved" title={item.title}>
              <span className="beat__unresolved" aria-hidden="true">?</span>
              <span className="sr-only">{item.ariaLabel}</span>
            </span>
          ) : (
            <span className={item.letter ? 'note note--letter' : 'note'} title={item.title}>
              <span className="note__text" aria-hidden="true">
                <MarkedText text={item.text} />
              </span>
              <span className="sr-only">{item.ariaLabel}</span>
              {item.tied ? (
                <span className="note__tied" aria-hidden="true">
                  tied
                </span>
              ) : null}
              <span className="note__lyric" aria-hidden="true">
                {item.lyric}
              </span>
            </span>
          )}
        </Fragment>
      ))}
    </li>
  )
})

/**
 * Text of one or more tones (joined by '/') with the register marks of each tone drawn as a small suffix (D-058).
 * The marks are real characters (' and ,), so they print, copy and stay in the text of the cell.
 */
function MarkedText({ text }: { text: string }): ReactElement {
  const tones = text.split('/')
  return (
    <>
      {tones.map((tone, index) => {
        const { base, marks } = splitRegisterMarks(tone)
        return (
          <Fragment key={index}>
            {index > 0 ? '/' : null}
            {base}
            {marks === '' ? null : <span className="note__reg">{marks}</span>}
          </Fragment>
        )
      })}
    </>
  )
}

/** A fermata drawn as inline SVG (no fonts or images): an arc over a dot. It is an annotation, never a duration. */
export function FermataGlyph({ side }: { side: 'above' | 'below' }): ReactElement {
  return (
    <svg className={`fermata fermata--${side}`} viewBox="0 0 24 14" width="20" height="12" aria-hidden="true" focusable="false">
      <path d="M2 12.5 C2 -1.5 22 -1.5 22 12.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="9" r="2" fill="currentColor" />
    </svg>
  )
}

function fermataSides(item: { fermata?: 'above' | 'below'; fermataAlso?: 'above' | 'below' }): ('above' | 'below')[] {
  return [item.fermata, item.fermataAlso].filter((f): f is 'above' | 'below' => f !== undefined)
}

// Compact style (D-053): the same cell, kinds, labels and lyrics, drawn with Curwen symbols. A token
// (note letter plus the duration symbols of that note) is drawn in the cell where its event starts.
// The symbols come from compactNotation.ts. Each note keeps its lyric directly under it.
function CompactBeat({ cell, active }: { cell: ViewCell; active: boolean }): ReactElement {
  const className = active ? `beat beat--${cell.kind} beat--active beat--compact` : `beat beat--${cell.kind} beat--compact`
  const current = active ? 'true' : undefined

  if (cell.kind === 'held' || cell.kind === 'empty') {
    // A held cell draws nothing: the duration is already on the token of the note that began earlier.
    return (
      <li className={className} aria-current={current}>
        <span className="sr-only">{cell.kind === 'held' ? 'held' : 'no note'}</span>
      </li>
    )
  }
  if (cell.kind === 'unresolved') {
    return (
      <li className={className} aria-current={current} title={UNRESOLVED_TITLE}>
        <span className="beat__unresolved" aria-hidden="true">
          {UNRESOLVED_MARK}
        </span>
        <span className="sr-only">{UNRESOLVED_LABEL}</span>
      </li>
    )
  }

  const tokens = compactBeatTokens(cell)
  if (tokens.length === 0) {
    // A rest that began in an earlier beat: nothing starts here.
    return (
      <li className={className} aria-current={current}>
        <span className="sr-only">rest</span>
      </li>
    )
  }
  return (
    <li className={className} aria-current={current}>
      {tokens.map((token) => {
        const item = cell.items[token.itemIndex]
        if (item === undefined) return null
        const spoken = durationSpoken(token.crotchets)
        const unsupported = token.supported ? '' : ' note--unsupported'
        const duration = (
          <span className="note__dur">{token.duration}</span>
        )
        if (token.kind === 'unresolved') {
          return (
            <span className="note note--unresolved" key={token.itemIndex} title={item.title}>
              <span className="note__text beat__unresolved" aria-hidden="true">
                {token.letter}
              </span>
              <span className="sr-only">{item.ariaLabel}</span>
            </span>
          )
        }
        if (token.kind === 'rest') {
          return (
            <span className={`note note--rest${unsupported}`} key={token.itemIndex} title={token.supported ? undefined : spoken}>
              {fermataSides(item).map((side) => (
                <FermataGlyph key={side} side={side} />
              ))}
              <span className="note__text" aria-hidden="true">
                {token.letter}
                {duration}
              </span>
              <span className="sr-only">{`rest, ${spoken}`}</span>
              {fermataSides(item).map((side) => (
                <span className="sr-only" key={side}>{`fermata ${side}`}</span>
              ))}
            </span>
          )
        }
        const title = [item.compactTitle, token.supported ? undefined : spoken].filter((t) => t !== undefined).join('; ')
        // A tie is drawn as a CSS arc beside the token, never as text: the text of the token stays letter plus duration.
        const noteClass = token.pitchUnsupported ? 'note note--pitch-unsupported' : item.compactLetter ? 'note note--letter' : 'note'
        return (
          <span className={`${noteClass}${unsupported}`} key={token.itemIndex} title={title === '' ? undefined : title}>
            {fermataSides(item).map((side) => (
              <FermataGlyph key={side} side={side} />
            ))}
            <span className="note__text" aria-hidden="true">
              {token.tieStop ? <span className="note__tie note__tie--stop" aria-hidden="true" /> : null}
              <MarkedText text={token.letter} />
              {duration}
              {token.tieStart ? <span className="note__tie note__tie--start" aria-hidden="true" /> : null}
            </span>
            <span className="sr-only">{`${item.compactAriaLabel}, ${spoken}`}</span>
            {fermataSides(item).map((side) => (
              <span className="sr-only" key={side}>{`fermata ${side}`}</span>
            ))}
            <span className="note__lyric" aria-hidden="true">
              {item.lyric}
            </span>
          </span>
        )
      })}
    </li>
  )
}

export default BeatCell
