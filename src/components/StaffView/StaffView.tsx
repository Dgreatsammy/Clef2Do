import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { BeatPosition } from '../../audio/types.ts'
import type { Score } from '../../music/types.ts'
import { UNRESOLVED_LABEL, UNRESOLVED_TITLE } from '../../presentation/scoreViewModel.ts'
import {
  BASS_CLEF,
  BRACE,
  C_CLEF,
  FERMATA,
  FLAG,
  FLAG_SPACING,
  PERCUSSION_CLEF,
  TREBLE_CLEF,
  accidentalShapes,
  headShape,
  octaveMarkText,
  restShapes,
} from '../../staff/glyphs.ts'
import type { Shape } from '../../staff/glyphs.ts'
import { layoutForPixels } from '../../staff/layoutScore.ts'
import type { MeasureLayout, MeasureStaveLayout, StaffLayout, SystemLayout, TieArc } from '../../staff/layoutScore.ts'
import type { PlacedBeam, PlacedNote, PlacedRest, PlacedUnresolved } from '../../staff/layoutPart.ts'
import { BEAM_SPACING, BEAM_THICKNESS } from '../../staff/layoutPart.ts'
import type { BarKind } from '../../staff/barlines.ts'
import { positionY } from '../../staff/staffGeometry.ts'
import type { StaffClef } from '../../staff/staffGeometry.ts'
import { followSystem, onFollowResume } from '../ScoreView/followScroll.ts'
import './StaffView.css'

interface StaffViewProps {
  score: Score
  /** The score before transposition; clef-less parts take their default clef from it so a key shift cannot change it. */
  clefScore?: Score | null
  /** The beat cell being played; the notes that start in it (or are held over it) are marked. Null when not playing. */
  position?: BeatPosition | null
  /** Indices into score.parts to draw; every part when omitted. */
  partIndices?: number[]
  /** Fixed width in pixels. When omitted the width of the container is observed. */
  width?: number
  /** The measure (index) the user picked in either view; marked with aria-current="location". */
  focusedMeasure?: number | null
  /** Called with the measure index when a measure is clicked or tapped. */
  onMeasureSelect?: (measureIndex: number) => void
  /** Scroll the playing measure into view (unless "Back to top" paused following). Default true. */
  follow?: boolean
}

const DEFAULT_WIDTH = 720
/** Distance between the dots of a double-dotted note or rest, in staff spaces (layoutPart reserves 0.8 per dot). */
const DOT_SPACING = 0.8

/** Enter or Space on the focused measure itself (not on something inside it) picks it, like a click. */
function selectOnKey(e: React.KeyboardEvent, select: () => void): void {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
  e.preventDefault()
  select()
}

function Shapes({ shapes }: { shapes: Shape[] }): ReactElement {
  return (
    <>
      {shapes.map((s, i) =>
        s.stroke === undefined ? (
          <path key={i} d={s.d} fill="currentColor" fillRule={s.evenOdd === true ? 'evenodd' : undefined} />
        ) : (
          <path key={i} d={s.d} fill="none" stroke="currentColor" strokeWidth={s.stroke} strokeLinecap="round" strokeLinejoin="round" />
        ),
      )}
    </>
  )
}

function ClefGlyph({ clef, x, small }: { clef: StaffClef; x: number; small: boolean }): ReactElement | null {
  if (clef.glyph === 'none') return null
  const y = clef.glyph === 'percussion' ? 2 : positionY(2 * (clef.line - 1))
  const shapes = clef.glyph === 'G' ? TREBLE_CLEF : clef.glyph === 'F' ? BASS_CLEF : clef.glyph === 'C' ? C_CLEF : PERCUSSION_CLEF
  const scale = small ? 0.75 : 1
  const mark = clef.octaveChange === 0 || clef.glyph === 'percussion' ? null : octaveMarkText(clef.octaveChange)
  return (
    <g className="staff-clef" data-clef={clef.glyph} data-clef-line={clef.line} data-octave-change={clef.octaveChange} transform={`translate(${x},${y}) scale(${scale})`}>
      <Shapes shapes={shapes} />
      {mark === null ? null : (
        <text x={clef.glyph === 'F' ? 0.4 : 0} y={clef.octaveChange > 0 ? (clef.glyph === 'F' ? -1.9 : -5.3) : clef.glyph === 'F' ? 4.9 : 5.2} fontSize={1.5} textAnchor="middle" fontStyle="italic" fill="currentColor">
          {mark}
        </text>
      )}
    </g>
  )
}

/** The augmentation dots of a head or rest: one at (x, y), a second one DOT_SPACING to its right for a double dot. */
function Dots({ x, y, count }: { x: number; y: number; count: number }): ReactElement {
  return (
    <>
      {Array.from({ length: Math.max(1, count) }, (_, i) => (
        <circle key={i} className="staff-dot" cx={x + i * DOT_SPACING} cy={y} r={0.2} fill="currentColor" />
      ))}
    </>
  )
}

function Head({ kind }: { kind: 'filled' | 'half' | 'whole' }): ReactElement {
  return <Shapes shapes={[headShape(kind)]} />
}

function headKind(type: PlacedNote['durationType']): 'filled' | 'half' | 'whole' {
  return type === 'whole' ? 'whole' : type === 'half' ? 'half' : 'filled'
}

function NoteView({ note, active }: { note: PlacedNote; active: boolean }): ReactElement {
  const kind = headKind(note.durationType)
  return (
    <g
      className={active ? 'staff-note staff-note--active' : 'staff-note'}
      data-measure-index={note.measureIndex}
      data-beat-index={note.beatIndex}
      data-voice={note.voice}
      data-part={note.partIndex}
      data-onset={note.onset}
      data-duration={note.durationType}
      data-dots={note.dotCount}
      aria-current={active ? 'true' : undefined}
    >
      {note.heads.map((h) => (
        <g key={h.id} className="staff-head" data-pitch={`${h.pitch.step}${h.pitch.octave}`} data-position={h.position}>
          {h.ledgers.map((l, i) => (
            <line key={i} className="staff-ledger" x1={note.x + l.x1} x2={note.x + l.x2} y1={l.y} y2={l.y} stroke="currentColor" strokeWidth={0.13} />
          ))}
          <g transform={`translate(${note.x + h.dx},${h.y})`}>
            <Head kind={kind} />
          </g>
          {h.accidental === null ? null : (
            <g className="staff-accidental" data-accidental={h.accidental.kind} data-microtone={h.accidental.microtone ? 'true' : undefined} transform={`translate(${note.x + h.accidental.x},${h.y})`}>
              <Shapes shapes={accidentalShapes(h.accidental.kind)} />
            </g>
          )}
          {h.dot === null ? null : <Dots x={note.x + h.dot.x} y={h.dot.y} count={note.dotCount} />}
        </g>
      ))}
      {note.stem === null ? null : (
        <line className="staff-stem" x1={note.x + note.stem.x} x2={note.x + note.stem.x} y1={note.stem.y1} y2={note.stem.y2} stroke="currentColor" strokeWidth={0.13} />
      )}
      {note.stem !== null && note.flags > 0
        ? Array.from({ length: note.flags }, (_, i) => (
            <g
              key={i}
              className="staff-flag"
              transform={`translate(${note.x + note.stem!.x},${note.stem!.y2 + (note.stem!.dir === 'up' ? 1 : -1) * i * FLAG_SPACING}) scale(1,${note.stem!.dir === 'up' ? 1 : -1})`}
            >
              <Shapes shapes={[FLAG]} />
            </g>
          ))
        : null}
      {note.fermata === undefined ? null : <FermataView x={note.x} y={note.fermataY ?? 0} side={note.fermata} />}
    </g>
  )
}

function FermataView({ x, y, side }: { x: number; y: number; side: 'above' | 'below' }): ReactElement {
  return (
    <g className="staff-fermata" data-side={side} transform={`translate(${x},${y}) scale(1,${side === 'above' ? 1 : -1})`}>
      <Shapes shapes={FERMATA} />
    </g>
  )
}

function restKind(rest: PlacedRest): { kind: 'whole' | 'half' | 'quarter' | 'flags'; flags: number } {
  if (rest.measureRest) return { kind: 'whole', flags: 0 }
  switch (rest.durationType) {
    case 'whole':
      return { kind: 'whole', flags: 0 }
    case 'half':
      return { kind: 'half', flags: 0 }
    case 'quarter':
      return { kind: 'quarter', flags: 0 }
    case 'eighth':
      return { kind: 'flags', flags: 1 }
    case '16th':
      return { kind: 'flags', flags: 2 }
    case '32nd':
      return { kind: 'flags', flags: 3 }
  }
}

function RestView({ rest, active }: { rest: PlacedRest; active: boolean }): ReactElement {
  const { kind, flags } = restKind(rest)
  return (
    <g
      className={active ? 'staff-rest staff-note--active' : 'staff-rest'}
      data-measure-index={rest.measureIndex}
      data-beat-index={rest.beatIndex}
      data-voice={rest.voice}
      data-part={rest.partIndex}
      data-onset={rest.onset}
      data-duration={rest.durationType}
      data-dots={rest.dotCount}
      data-measure-rest={rest.measureRest ? 'true' : undefined}
      aria-current={active ? 'true' : undefined}
    >
      <g transform={`translate(${rest.x},${rest.y})`}>
        <Shapes shapes={restShapes(kind, flags)} />
      </g>
      {rest.dot === null ? null : <Dots x={rest.dot.x} y={rest.dot.y} count={rest.dotCount} />}
      {rest.fermata === undefined ? null : <FermataView x={rest.x} y={rest.fermataY ?? 0} side={rest.fermata} />}
    </g>
  )
}

function UnresolvedView({ item, active }: { item: PlacedUnresolved; active: boolean }): ReactElement {
  return (
    <g
      className={active ? 'staff-unresolved staff-note--active' : 'staff-unresolved'}
      data-measure-index={item.measureIndex}
      data-beat-index={item.beatIndex}
      data-voice={item.voice}
      data-part={item.partIndex}
      data-onset={item.onset}
      role="img"
      aria-label={UNRESOLVED_LABEL}
      aria-current={active ? 'true' : undefined}
    >
      <title>{UNRESOLVED_TITLE}</title>
      <rect x={item.x} y={1} width={Math.max(1, item.x2 - item.x)} height={2} fill="none" stroke="currentColor" strokeWidth={0.12} strokeDasharray="0.4 0.3" />
    </g>
  )
}

function BeamView({ beam }: { beam: PlacedBeam }): ReactElement {
  return (
    <g className="staff-beam" data-direction={beam.dir}>
      {beam.segments.map((s, i) => {
        const offset = (s.level - 1) * BEAM_SPACING
        const y = beam.dir === 'up' ? beam.y + offset : beam.y - offset - BEAM_THICKNESS
        return <rect key={i} x={s.x1 - 0.06} y={y} width={s.x2 - s.x1 + 0.12} height={BEAM_THICKNESS} fill="currentColor" data-level={s.level} />
      })}
    </g>
  )
}

function TieView({ tie }: { tie: TieArc }): ReactElement {
  const d = tie.side === 'below' ? 1 : -1
  const mid = (tie.x1 + tie.x2) / 2
  return (
    <path
      className="staff-tie"
      data-open={tie.open ?? undefined}
      d={`M${tie.x1},${tie.y} Q${mid},${tie.y + d * 1.15} ${tie.x2},${tie.y} Q${mid},${tie.y + d * 0.75} ${tie.x1},${tie.y} Z`}
      fill="currentColor"
    />
  )
}

/** A barline spanning from y1 to y2, with repeat dots at each stave's middle. */
function BarView({ kind, x, y1, y2, staveYs }: { kind: BarKind; x: number; y1: number; y2: number; staveYs: number[] }): ReactElement | null {
  if (kind === 'none') return null
  const thin = (px: number, dash?: string): ReactElement => <line x1={px} x2={px} y1={y1} y2={y2} stroke="currentColor" strokeWidth={0.14} strokeDasharray={dash} />
  const thick = (px: number): ReactElement => <rect x={px - 0.25} y={y1} width={0.5} height={y2 - y1} fill="currentColor" />
  const dots = (px: number): ReactElement => (
    <>
      {staveYs.map((y) => (
        <g key={y}>
          <circle cx={px} cy={y + 1.5} r={0.22} fill="currentColor" />
          <circle cx={px} cy={y + 2.5} r={0.22} fill="currentColor" />
        </g>
      ))}
    </>
  )
  let body: ReactElement
  switch (kind) {
    case 'double':
      body = (
        <>
          {thin(x - 0.4)}
          {thin(x)}
        </>
      )
      break
    case 'final':
      body = (
        <>
          {thin(x - 0.75)}
          {thick(x - 0.15)}
        </>
      )
      break
    case 'heavy':
      body = thick(x - 0.15)
      break
    case 'dashed':
      body = thin(x, '0.5 0.35')
      break
    case 'dotted':
      body = thin(x, '0.1 0.3')
      break
    case 'repeat-end':
      body = (
        <>
          {dots(x - 1.55)}
          {thin(x - 0.75)}
          {thick(x - 0.15)}
        </>
      )
      break
    case 'repeat-start':
      body = (
        <>
          {thick(x + 0.15)}
          {thin(x + 0.75)}
          {dots(x + 1.55)}
        </>
      )
      break
    case 'repeat-both':
      body = (
        <>
          {dots(x - 1.55)}
          {thin(x - 0.75)}
          {thick(x)}
          {thin(x + 0.75)}
          {dots(x + 1.55)}
        </>
      )
      break
    default:
      body = thin(x)
  }
  return (
    <g className="staff-barline" data-bar={kind}>
      {body}
    </g>
  )
}

function MeasureView({ measure, system, active, first, focused, onSelect }: { measure: MeasureLayout; system: SystemLayout; active: BeatPosition | null; first: boolean; focused: boolean; onSelect: ((measureIndex: number) => void) | undefined }): ReactElement {
  const staveYs = system.staves.map((s) => s.y)
  const top = staveYs[0] as number
  const bottom = (staveYs[staveYs.length - 1] as number) + 4
  const isActive = (e: { measureIndex: number; beatIndex: number; heldBeats: number[] }): boolean =>
    active !== null && e.measureIndex === active.measureIndex && (e.beatIndex === active.beatIndex || e.heldBeats.includes(active.beatIndex))
  const span = measure.ending
  return (
    <g
      className="staff-measure"
      role="group"
      aria-label={`Measure ${measure.number}`}
      data-measure-index={measure.index}
      data-measure-number={measure.number}
      data-playing={active !== null && active.measureIndex === measure.index ? 'true' : undefined}
      data-focused={focused ? 'true' : undefined}
      aria-current={focused ? 'location' : undefined}
      onClick={onSelect === undefined ? undefined : () => onSelect(measure.index)}
      tabIndex={onSelect === undefined ? undefined : 0}
      onKeyDown={onSelect === undefined ? undefined : (e) => selectOnKey(e, () => onSelect(measure.index))}
    >
      {measure.staves.map((ms: MeasureStaveLayout, k) => {
        const stave = system.staves[k]!
        return (
          <g key={k} className="staff-stave-content" transform={`translate(0,${stave.y})`} data-stave-index={k}>
            {ms.prefix.clef === null ? null : <ClefGlyph clef={ms.prefix.clef.clef} x={ms.prefix.clef.x} small={ms.prefix.clef.small} />}
            {ms.prefix.key === null ? null : (
              <g className="staff-key-signature" data-count={ms.prefix.key.marks.length}>
                {ms.prefix.key.marks.map((mk, i) => (
                  <g key={i} data-accidental={mk.kind} transform={`translate(${mk.x},${positionY(mk.position)})`}>
                    <Shapes shapes={accidentalShapes(mk.kind === 'natural' ? 'natural' : mk.kind === 'sharp' ? 'sharp' : 'flat')} />
                  </g>
                ))}
              </g>
            )}
            {ms.prefix.time === null ? null : (
              <g className="staff-time-signature" data-beats={ms.prefix.time.beats} data-beat-type={ms.prefix.time.beatType} fill="currentColor" fontFamily="Georgia, 'Times New Roman', serif" fontWeight={700} fontSize={2.9} textAnchor="middle">
                {ms.prefix.time.pairs === undefined ? (
                  <>
                    <text x={ms.prefix.time.x} y={2.05}>
                      {ms.prefix.time.numerator ?? ms.prefix.time.beats}
                    </text>
                    <text x={ms.prefix.time.x} y={4.05}>
                      {ms.prefix.time.beatType}
                    </text>
                  </>
                ) : (
                  <>
                    {ms.prefix.time.pairs.map((p, i) => (
                      <g key={i}>
                        <text x={p.x} y={2.05}>
                          {p.numerator}
                        </text>
                        <text x={p.x} y={4.05}>
                          {p.beatType}
                        </text>
                      </g>
                    ))}
                    {(ms.prefix.time.pluses ?? []).map((x, i) => (
                      <text key={`plus${i}`} x={x} y={3.5}>
                        +
                      </text>
                    ))}
                  </>
                )}
              </g>
            )}
            {ms.clefChanges.map((c, i) => (
              <ClefGlyph key={i} clef={c.clef} x={c.x} small />
            ))}
            {ms.beams.map((b, i) => (
              <BeamView key={i} beam={b} />
            ))}
            {ms.events.map((e, i) =>
              e.kind === 'note' ? (
                <NoteView key={i} note={e} active={isActive(e)} />
              ) : e.kind === 'rest' ? (
                <RestView key={i} rest={e} active={isActive(e)} />
              ) : (
                <UnresolvedView key={i} item={e} active={isActive(e)} />
              ),
            )}
            {stave.lyricY === null
              ? null
              : ms.lyrics.map((l, i) => (
                  <text key={i} className="staff-lyric" x={l.x} y={stave.lyricY! - stave.y} fontSize={1.5} textAnchor="middle" fill="currentColor">
                    {l.text}
                  </text>
                ))}
          </g>
        )
      })}
      <BarView kind={measure.endBar} x={measure.right} y1={top} y2={bottom} staveYs={staveYs} />
      {first && measure.showNumber ? (
        <text className="staff-measure-number" x={measure.x + 0.4} y={system.numberY} fontSize={1.3} fontStyle="italic" fill="currentColor">
          {measure.number}
        </text>
      ) : null}
      {measure.length === undefined ? null : (
        <text className="staff-measure-length" x={measure.x + 0.4 + (first && measure.showNumber ? 2.4 : 0)} y={system.numberY} fontSize={1.1} fontStyle="italic" fill="currentColor">
          <title>{measure.length.title}</title>
          {measure.length.text}
        </text>
      )}
      {span === undefined ? null : (
        <g className="staff-ending" data-position={span.position}>
          <path
            d={`M${span.position === 'start' || span.position === 'only' ? measure.x + 0.4 : measure.x},${system.endingY + 1.3} V${system.endingY} H${measure.right - 0.1}${span.position === 'end' || span.position === 'only' ? ` v1.3` : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={0.12}
          />
          {span.position === 'start' || span.position === 'only' || first ? (
            <text x={measure.x + 0.9} y={system.endingY + 1.2} fontSize={1.3} fill="currentColor">
              {span.position === 'start' || span.position === 'only' ? span.label : ''}
            </text>
          ) : null}
        </g>
      )}
      {measure.nav.map((n, i) => (
        <text key={i} className="staff-navigation" x={n.x} y={system.numberY} fontSize={1.4} fontStyle="italic" textAnchor={n.anchor} fill="currentColor">
          {n.text}
        </text>
      ))}
    </g>
  )
}

interface SystemViewProps {
  system: SystemLayout
  layout: StaffLayout
  active: BeatPosition | null
  focused: number | null
  onSelect: ((measureIndex: number) => void) | undefined
}

const SystemView = memo(function SystemView({ system, layout, active, focused, onSelect }: SystemViewProps): ReactElement {
  const staveYs = system.staves.map((s) => s.y)
  const top = staveYs[0] as number
  const bottom = (staveYs[staveYs.length - 1] as number) + 4
  const right = system.x + system.width
  return (
    <g className="staff-system" data-system-index={system.index} transform={`translate(0,${system.y})`}>
      {system.staves.map((s, k) => (
        <g key={k} className="staff-lines" data-stave-index={k}>
          {[0, 1, 2, 3, 4].map((i) => (
            <line key={i} x1={system.x} x2={right} y1={s.y + i} y2={s.y + i} stroke="currentColor" strokeWidth={0.1} />
          ))}
        </g>
      ))}
      {layout.group === 'bracket' ? (
        <g className="staff-bracket">
          <rect x={system.x - 0.9} y={top} width={0.45} height={bottom - top} fill="currentColor" />
          <path d={`M${system.x - 0.45},${top} h0.9 M${system.x - 0.45},${bottom} h0.9`} stroke="currentColor" strokeWidth={0.3} fill="none" />
        </g>
      ) : null}
      {layout.group === 'brace' ? (
        <g className="staff-brace" transform={`translate(${system.x - 1.9},${top}) scale(1.4,${bottom - top})`}>
          <path d={BRACE.d} fill="currentColor" />
        </g>
      ) : null}
      {layout.staves.length > 1
        ? layout.staves.map((stave, k) => (
            <text key={k} className="staff-label" x={system.x - (layout.group === 'none' ? 0.5 : 2.2)} y={(staveYs[k] as number) + 2.5} fontSize={1.4} textAnchor="end" fill="currentColor">
              {stave.label}
            </text>
          ))
        : null}
      <BarView kind={system.startBar ?? 'single'} x={system.startBar === null ? system.x : system.x + 0.1} y1={top} y2={bottom} staveYs={staveYs} />
      {system.measures.map((m, i) => (
        <MeasureView key={m.index} measure={m} system={system} active={active} first={i === 0} focused={focused === m.index} onSelect={onSelect} />
      ))}
      {system.staves.map((s, k) => (
        <g key={k} className="staff-ties" transform={`translate(0,${s.y})`}>
          {s.ties.map((t, i) => (
            <TieView key={i} tie={t} />
          ))}
        </g>
      ))}
    </g>
  )
})

function useContainerWidth(fixed: number | undefined): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [observed, setObserved] = useState(DEFAULT_WIDTH)
  useEffect(() => {
    const el = ref.current
    if (fixed !== undefined || el === null) return
    const measure = (): void => {
      const w = el.clientWidth
      if (w > 0) setObserved(w)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [fixed])
  return [ref, fixed ?? observed]
}

function StaffView({ score, clefScore = null, position = null, partIndices, width, focusedMeasure = null, onMeasureSelect, follow = true }: StaffViewProps): ReactElement {
  const [ref, containerWidth] = useContainerWidth(width)
  const indicesKey = partIndices === undefined ? 'all' : partIndices.join(',')
  const { layout, sp } = useMemo(
    () => layoutForPixels(score, containerWidth, partIndices, clefScore ?? undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- partIndices is compared by value through indicesKey
    [score, clefScore, containerWidth, indicesKey],
  )
  const measureIndex = position === null ? null : position.measureIndex
  const beatIndex = position === null ? null : position.beatIndex
  // Follow playback by system (D-108): the staff system that holds the playing measure (all four parts) is brought into view
  // as a whole, once, when it is not already in view, and the staff view scrolls sideways when the sounding notes near its right edge
  // (beat by beat, so the dependency includes the beat); never while the singer scrolls by hand.
  // The measure element and its system are looked up once per measure, not once per beat: the cache is used while that element is
  // still in the document and still carries the index (a layout change re-creates the svg, so the lookup then runs again).
  const followTarget = useRef<{ index: number; measure: Element; system: Element | null } | null>(null)
  useEffect(() => {
    if (!follow || measureIndex === null) return
    let target = followTarget.current
    if (target === null || target.index !== measureIndex || !target.measure.isConnected || target.measure.getAttribute('data-measure-index') !== String(measureIndex)) {
      const found = ref.current?.querySelector(`.staff-measure[data-measure-index="${measureIndex}"]`)
      target = found === null || found === undefined ? null : { index: measureIndex, measure: found, system: found.closest('svg') }
      followTarget.current = target
    }
    if (target === null) return
    const { measure, system } = target
    const run = (): void => followSystem(system ?? measure, system?.nextElementSibling ?? null)
    run()
    // When a pause after scrolling by hand ends, follow the current system once (it scrolls only if that system is out of view).
    return onFollowResume(run)
  }, [measureIndex, beatIndex, follow, ref])
  const tuplets = score.skippedNotes?.tuplets ?? 0
  const crowded = layout.staves.some((s) => s.voices.length > 2)
  return (
    <div className="staff-view" ref={ref}>
      {tuplets > 0 || crowded ? (
        <p className="staff-view__note" role="note">
          {tuplets > 0
            ? `${tuplets} ${tuplets === 1 ? 'note or rest is' : 'notes and rests are'} in a tuplet. The staff shows no tuplet bracket or number, so those rhythms look wrong; the sol-fa view and playback keep their true lengths. `
            : ''}
          {crowded ? 'A staff with three or four voices is drawn approximately: voices 3 and 4 may overlap voices 1 and 2.' : ''}
        </p>
      ) : null}
      {/* One svg per system, so a printed page break falls between systems and never through one (D-086). */}
      <div className="staff-systems" role="group" aria-label="Staff notation" data-systems={layout.systems.length}>
        {layout.systems.map((system, i) => {
          const from = system.measures[0]?.index ?? 0
          const to = system.measures[system.measures.length - 1]?.index ?? 0
          const here = position !== null && position.measureIndex >= from && position.measureIndex <= to ? position : null
          const next = layout.systems[i + 1]
          const gap = next === undefined ? 0 : Math.max(0, next.y - system.y - system.height)
          return (
            <svg
              key={system.index}
              className="staff-svg"
              viewBox={`0 ${system.y} ${layout.width} ${Math.max(1, system.height)}`}
              width={Math.round(layout.width * sp)}
              height={Math.round(Math.max(1, system.height) * sp)}
              style={{ marginBottom: `${Math.round(gap * sp)}px` }}
            >
              <SystemView system={system} layout={layout} active={here} focused={focusedMeasure} onSelect={onMeasureSelect} />
            </svg>
          )
        })}
      </div>
    </div>
  )
}

export default StaffView
