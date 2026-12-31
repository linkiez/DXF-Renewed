import type { PointTuple } from '../types/common'

/** Above this number of repetitions the dashes are too small to be told apart. */
const MAX_REPETITIONS = 1000

type Interval = [start: number, end: number]

/** Turns the pattern so it starts with a dash, as linetypes are defined. */
const startWithDash = (pattern: number[]): number[] => {
  const first = pattern.findIndex((length) => length > 0)
  return first > 0
    ? [...pattern.slice(first), ...pattern.slice(0, first)]
    : pattern
}

/** Dashes and dots of one repetition of the pattern, starting at `offset`. */
const repetition = (pattern: number[], offset: number): Interval[] => {
  const intervals: Interval[] = []
  let position = offset
  for (const length of pattern) {
    const end = position + Math.abs(length)
    if (length >= 0) intervals.push([position, end])
    position = end
  }
  return intervals
}

const openIntervals = (
  pattern: number[],
  period: number,
  total: number,
): Interval[] => {
  // The first and the last dash share what is left of the line.
  const count = Math.floor(total / period + 1e-9)
  const isDot = pattern[0] === 0
  const end = (total - count * period + pattern[0]) / 2
  const [, ...middle] = repetition(pattern, 0)

  const intervals: Interval[] = [isDot ? [end, end] : [0, end]]
  for (let i = 0; i < count; i++) {
    const offset = end - pattern[0] + i * period
    intervals.push(
      ...middle.map(([a, b]): Interval => [a + offset, b + offset]),
    )
    const next = offset + period
    const isLast = i === count - 1
    intervals.push([next, isLast && !isDot ? total : next + pattern[0]])
  }
  return intervals
}

const closedIntervals = (
  pattern: number[],
  period: number,
  total: number,
): Interval[] => {
  const count = Math.max(1, Math.round(total / period))
  const scale = total / (count * period)
  const scaled = pattern.map((length) => length * scale)
  return Array.from({ length: count }, (_, i) =>
    repetition(scaled, i * period * scale),
  ).flat()
}

/**
 * Cuts a polyline into the dashes and dots of a linetype.
 *
 * As in CAD programs, an open line starts and ends with a dash, and a closed one
 * takes a whole number of repetitions.
 *
 * @param points - Vertices of the polyline
 * @param pattern - Lengths of the linetype: positive for a dash, negative for a
 *   gap and zero for a dot
 * @param isClosed - Whether the pattern goes around without a beginning
 * @returns One polyline for each dash, or the whole polyline when the pattern
 *   does not fit or is too small to be seen
 */
export default function dashPolyline(
  points: PointTuple[],
  pattern: number[],
  isClosed = false,
): PointTuple[][] {
  const distances = [0]
  for (let i = 1; i < points.length; i++) {
    distances.push(
      distances[i - 1] +
        Math.hypot(
          points[i][0] - points[i - 1][0],
          points[i][1] - points[i - 1][1],
        ),
    )
  }
  const total = distances[distances.length - 1]
  const period = pattern.reduce((sum, length) => sum + Math.abs(length), 0)
  const repetitions = total / period
  const hasGaps = pattern.some((length) => length < 0)
  if (!hasGaps || !(repetitions >= 1 - 1e-9 && repetitions <= MAX_REPETITIONS)) {
    return [points]
  }

  // Intervals and vertices are both in order: one pass is enough.
  let segment = 1
  const pointAt = (distance: number): PointTuple => {
    while (segment < points.length - 1 && distances[segment] < distance) {
      segment++
    }
    const length = distances[segment] - distances[segment - 1]
    const t = length ? (distance - distances[segment - 1]) / length : 0
    const [from, to] = [points[segment - 1], points[segment]]
    if (Math.abs(t - 1) < 1e-9) return to
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
  }

  const lengths = startWithDash(pattern)
  const intervals = isClosed
    ? closedIntervals(lengths, period, total)
    : openIntervals(lengths, period, total)
  return intervals.map(([start, end]) => {
    const dash = [pointAt(start)]
    for (let i = segment; i < points.length && distances[i] < end; i++) {
      if (distances[i] > start) dash.push(points[i])
    }
    dash.push(pointAt(end))
    return dash
  })
}
