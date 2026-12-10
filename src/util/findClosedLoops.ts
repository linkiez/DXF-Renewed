type Point = [number, number]

const DEFAULT_TOLERANCE = 1e-6

const isNear = (a: Point, b: Point, tolerance: number): boolean =>
  Math.abs(a[0] - b[0]) < tolerance && Math.abs(a[1] - b[1]) < tolerance

const cellOf = (value: number, tolerance: number): number =>
  Math.round(value / tolerance)

/** Indexes the segments by the grid cell of each end, so a join is found without scanning them all. */
const indexSegmentEnds = (
  segments: Point[][],
  tolerance: number,
): Map<string, number[]> => {
  const index = new Map<string, number[]>()

  segments.forEach((segment, segmentIndex) => {
    if (segment.length < 2) return

    for (const end of [segment[0], segment[segment.length - 1]]) {
      const key = `${cellOf(end[0], tolerance)}:${cellOf(end[1], tolerance)}`
      const bucket = index.get(key)
      if (bucket) {
        if (!bucket.includes(segmentIndex)) bucket.push(segmentIndex)
      } else {
        index.set(key, [segmentIndex])
      }
    }
  })

  return index
}

/** Unused segments with an end at the point, lowest index first. */
const findSegmentsAt = (
  point: Point,
  index: Map<string, number[]>,
  used: boolean[],
  tolerance: number,
): number[] => {
  const cellX = cellOf(point[0], tolerance)
  const cellY = cellOf(point[1], tolerance)
  const found: number[] = []

  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (const candidate of index.get(`${cellX + dx}:${cellY + dy}`) ?? []) {
        if (!used[candidate] && !found.includes(candidate)) {
          found.push(candidate)
        }
      }
    }
  }

  return found.sort((a, b) => a - b)
}

/**
 * Finds the closed loops formed by open segments (lines, arcs, open polylines...) whose ends meet,
 * whatever the order and the direction in which the segments are listed.
 *
 * A loop needs at least two segments: one segment that closes on itself is not a loop here.
 * Segments of chains that never close are ignored.
 *
 * @param segments - Each segment as its sequence of points
 * @param tolerance - Largest distance, per axis, between two ends that still join
 * @returns The loops in the order their first segment is listed, each ending on its first point
 * @example
 * ```typescript
 * findClosedLoops([
 *   [[0, 0], [10, 0]],
 *   [[0, 10], [0, 0]],
 *   [[10, 0], [0, 10]],
 * ]); // [[[0, 0], [10, 0], [0, 10], [0, 0]]]
 * ```
 */
export default function findClosedLoops(
  segments: Point[][],
  tolerance: number = DEFAULT_TOLERANCE,
): Point[][] {
  const index = indexSegmentEnds(segments, tolerance)
  const used: boolean[] = segments.map((segment) => segment.length < 2)
  const loops: Point[][] = []

  segments.forEach((first, firstIndex) => {
    if (used[firstIndex]) return
    used[firstIndex] = true

    let chain: Point[] = [...first]
    let joined = 1

    while (!isNear(chain[0], chain[chain.length - 1], tolerance)) {
      const tail = chain[chain.length - 1]
      const [next] = findSegmentsAt(tail, index, used, tolerance)
      if (next === undefined) return

      used[next] = true
      const segment = segments[next]
      const forward = isNear(tail, segment[0], tolerance)
      chain = chain.concat(
        (forward ? segment : [...segment].reverse()).slice(1),
      )
      joined += 1
    }

    if (joined > 1 && chain.length > 2) loops.push(chain)
  })

  return loops
}
