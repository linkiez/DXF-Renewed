type Point = [number, number]

/** Even-odd ray casting: whether the point is inside the ring. */
const isInside = (point: Point, ring: Point[]): boolean => {
  const [x, y] = point
  let inside = false

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    const crosses =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (crosses) inside = !inside
  }

  return inside
}

/** Area of the ring's bounding box. */
const boxArea = (ring: Point[]): number => {
  const xs = ring.map(([x]) => x)
  const ys = ring.map(([, y]) => y)
  return (
    (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))
  )
}

/** Index of the deepest region whose outer loop contains the point and none of whose holes do. */
const findInnermostRegion = (
  point: Point,
  regions: Point[][][],
  depths: number[],
): number => {
  let found = -1

  regions.forEach(([outer, ...holes], regionIndex) => {
    const inRegion =
      isInside(point, outer) && !holes.some((hole) => isInside(point, hole))
    if (inRegion && (found < 0 || depths[regionIndex] > depths[found])) {
      found = regionIndex
    }
  })

  return found
}

/**
 * Groups closed loops into regions to fill: each region is an outer loop followed by the loops
 * directly inside it, which are its holes. A loop inside a hole starts a new region.
 *
 * Closed shapes (circles, closed polylines...) only become holes of the innermost region that
 * contains them: they never start a region nor change the nesting of the loops, so a closed
 * frame drawn around a part does not empty it.
 *
 * @param loops - Closed loops that do not cross each other
 * @param closedShapes - Closed shapes that can only be holes (optional)
 * @returns Regions as `[outer, ...holes]`, in the order the outer loops are listed
 * @example
 * ```typescript
 * groupNestedLoops([plate, slot], [hole]); // [[plate, slot, hole]]
 * ```
 */
export default function groupNestedLoops(
  loops: Point[][],
  closedShapes: Point[][] = [],
): Point[][][] {
  const containers = loops.map((loop, loopIndex) =>
    loops.reduce<number[]>((acc, other, otherIndex) => {
      if (otherIndex !== loopIndex && isInside(loop[0], other)) {
        acc.push(otherIndex)
      }
      return acc
    }, []),
  )

  const regions: Point[][][] = []
  const depths: number[] = []

  loops.forEach((loop, loopIndex) => {
    const depth = containers[loopIndex].length
    if (depth % 2 !== 0) return

    const holes = loops.filter(
      (_hole, holeIndex) =>
        containers[holeIndex].length === depth + 1 &&
        containers[holeIndex].includes(loopIndex),
    )
    regions.push([loop, ...holes])
    depths.push(depth)
  })

  // Largest first, so a shape inside a hole already added (a centre mark) does not refill it.
  const byAreaDescending = closedShapes
    .filter((shape) => shape.length >= 3)
    .sort((a, b) => boxArea(b) - boxArea(a))
  for (const shape of byAreaDescending) {
    const regionIndex = findInnermostRegion(shape[0], regions, depths)
    if (regionIndex >= 0) regions[regionIndex].push(shape)
  }

  return regions
}
