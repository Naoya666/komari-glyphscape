/**
 * How one block of a latency strip is drawn (CardPing.tsx), in two parts.
 *
 * The colour says how fast the line is outright: green under 100 ms, amber to
 * 250, red past it or for a timeout. A person reads those at a glance, and a
 * route that is slow all day should look slow.
 *
 * The depth says how this block compares with the line's own usual latency:
 * faint where it is the line's normal, deeper where it runs slower than that.
 * Colour alone left a line that sits at 105 ms amber end to end, with its slow
 * hours no different from the rest -- and "which hours were slowest" is what
 * the strip is for (issue #2). Slower counts only by a margin a person would
 * feel as well as by share: on a 1 ms line, 2 ms is twice the usual and still
 * nothing.
 *
 * A block far enough above the usual also moves up a colour, as a spike on a
 * fast line is worth seeing even while it stays under 100 ms.
 */
export const MID_MS = 100
export const SLOW_MS = 250

/** Blocks drawn when the probe interval isn't known (the old fixed count). */
export const DEFAULT_SLOTS = 30
/** Keep the strip readable: too few blocks lose the trend, too many go hairline-thin on a card. */
const MIN_SLOTS = 8
/** The card is only a couple hundred pixels wide, so 30 blocks is as fine as it reads. */
const MAX_SLOTS = 30

/**
 * How many blocks the strip should have, from the probe interval and window.
 * One block per interval puts one reading in each: a 300 s probe over an hour
 * is 12 blocks, not 30 blocks with 18 empty. The count is capped at 30 -- on a
 * card that is already fine-grained, and it is the natural ceiling for the 6 h
 * and 24 h ranges too, where the raw count would run into the hundreds. Clamped
 * so a very fast or very slow probe still gives a readable strip; defaults to
 * 30 when no step came back. `hours` and `step` are both seconds.
 */
export function slotCount(step: number | undefined, hours: number): number {
  if (!step || !Number.isFinite(step) || step <= 0 || !Number.isFinite(hours) || hours <= 0) return DEFAULT_SLOTS
  return Math.max(MIN_SLOTS, Math.min(MAX_SLOTS, Math.round((hours * 3600) / step)))
}

export type Tone = "none" | "ok" | "warn" | "hot" | "timeout"
/** 0 the line's normal, 1 somewhat slower than it, 2 clearly slower. */
export type Depth = 0 | 1 | 2

/**
 * Fill the empty slots of a latency strip by holding the last measured value.
 * A slot is `undefined` when no sample landed in its time bucket; with a probe
 * interval wider than a bucket (e.g. 300 s probes in 120 s slots) that would
 * leave most of the strip as grey holes. Carrying the previous reading forward
 * keeps it a continuous trend. `filled[i]` marks a carried value so a tooltip
 * can say "延续" instead of implying a sample was taken at that time.
 * Slots before the first sample have nothing to hold and stay empty.
 */
export function carryForward(values: readonly (number | null | undefined)[]): {
  slots: (number | null | undefined)[]
  filled: boolean[]
} {
  const slots: (number | null | undefined)[] = []
  const filled: boolean[] = []
  let held: number | null | undefined = undefined
  for (const v of values) {
    if (v === undefined) {
      slots.push(held)
      filled.push(held !== undefined)
    } else {
      held = v
      slots.push(v)
      filled.push(false)
    }
  }
  return { slots, filled }
}

export function blockTier(v: number | null | undefined, typical: number | null): { tone: Tone; depth: Depth } {
  if (v === undefined) return { tone: "none", depth: 0 }
  if (v === null) return { tone: "timeout", depth: 2 }
  const over = typical ? v - typical : 0
  const share = typical ? v / typical : 1
  const depth: Depth = share >= 1.25 && over >= 12 ? 2 : share >= 1.1 && over >= 5 ? 1 : 0
  if (v >= SLOW_MS) return { tone: "hot", depth }
  if (v >= MID_MS) return share >= 1.5 && over >= 50 ? { tone: "hot", depth: 2 } : { tone: "warn", depth }
  return share >= 1.8 && over >= 30 ? { tone: "warn", depth: 2 } : { tone: "ok", depth }
}
