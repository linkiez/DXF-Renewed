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

/**
 * Groups closed loops into regions to fill: each region is an outer loop followed by the loops
 * directly inside it, which are its holes. A loop inside a hole starts a new region.
 *
 * @param loops - Closed loops that do not cross each other
 * @returns Regions as `[outer, ...holes]`, in the order the outer loops are listed
 * @example
 * ```typescript
 * groupNestedLoops([plate, slot]); // [[plate, slot]]
 * ```
 */
export default function groupNestedLoops(loops: Point[][]): Point[][][] {
  const containers = loops.map((loop, loopIndex) =>
    loops.reduce<number[]>((acc, other, otherIndex) => {
      if (otherIndex !== loopIndex && isInside(loop[0], other)) {
        acc.push(otherIndex)
      }
      return acc
    }, []),
  )

  const regions: Point[][][] = []

  loops.forEach((loop, loopIndex) => {
    const depth = containers[loopIndex].length
    if (depth % 2 !== 0) return

    const holes = loops.filter(
      (_hole, holeIndex) =>
        containers[holeIndex].length === depth + 1 &&
        containers[holeIndex].includes(loopIndex),
    )
    regions.push([loop, ...holes])
  })

  return regions
}
