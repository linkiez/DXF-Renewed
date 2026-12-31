import applyTransforms from './applyTransforms'
import entityToPolyline from './entityToPolyline'
import dashPolyline from './util/dashPolyline'

import type { Entity, ParsedDXF } from './types'
import type { PointTuple } from './types/common'
import type { LTypeInternal } from './types/tables'

const DASHED_TYPES = new Set([
  'LINE',
  'LWPOLYLINE',
  'POLYLINE',
  'CIRCLE',
  'ARC',
  'ELLIPSE',
  'SPLINE',
])

interface PolylineLike {
  vertices: unknown[]
  closed?: boolean
  continuousLinetype?: boolean
  polyfaceMesh?: boolean
  polygonMesh?: boolean
}

/** Lengths of the linetype of the entity in drawing units, or null when solid. */
const getPattern = (entity: Entity, parsed: ParsedDXF): number[] | null => {
  const own = entity.lineTypeName
  const name =
    own && own.toUpperCase() !== 'BYLAYER'
      ? own
      : parsed.tables.layers[entity.layer ?? '0']?.lineTypeName
  if (name === undefined) return null

  const linetypes = (parsed.tables.ltypes ?? {}) as Record<
    string,
    LTypeInternal
  >
  const wanted = String(name).toUpperCase()
  const linetype =
    linetypes[String(name)] ??
    Object.values(linetypes).find(
      (candidate) => String(candidate.name).toUpperCase() === wanted,
    )
  if (!linetype?.pattern?.length) return null

  const scale =
    (Number(parsed.header?.ltScale) || 1) * (entity.lineTypeScale || 1)
  const pattern = linetype.pattern.map(({ length }) => Number(length) * scale)
  return pattern.every(Number.isFinite) ? pattern : null
}

const isClosedCurve = (points: PointTuple[]): boolean => {
  const [first, last] = [points[0], points[points.length - 1]]
  return Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9
}

/** The polyline as one piece, or one for each side when the pattern restarts there. */
const getPieces = (entity: Entity): PointTuple[][] => {
  if (entity.type !== 'LWPOLYLINE' && entity.type !== 'POLYLINE') {
    return [entityToPolyline(entity as never)]
  }

  const { vertices, closed, continuousLinetype } =
    entity as unknown as PolylineLike
  let pieces = [entityToPolyline(entity as never)]
  if (!continuousLinetype) {
    const path = closed ? [...vertices, vertices[0]] : vertices
    pieces = path
      .slice(1)
      .map((vertex, i) =>
        entityToPolyline({
          type: entity.type,
          vertices: [path[i], vertex],
        } as never),
      )
  }
  // The other mirrored entities are already flipped by entityToPolyline.
  return entity.type === 'LWPOLYLINE' && entity.extrusionZ === -1
    ? pieces.map((piece) => piece.map(([x, y]): PointTuple => [-x, y]))
    : pieces
}

/**
 * Cuts the entity into the dashes and dots of its linetype.
 *
 * The dashes are measured in the drawing, after the block transforms, because
 * CAD programs do not scale linetypes with the blocks.
 *
 * @param entity - Denormalised entity
 * @param parsed - Drawing, with the linetypes, the layers and `$LTSCALE`
 * @returns The dashes in drawing coordinates, or null when the entity is solid
 */
export default function entityToDashes(
  entity: Entity,
  parsed: ParsedDXF,
): PointTuple[][] | null {
  if (!DASHED_TYPES.has(entity.type)) return null
  const { polyfaceMesh, polygonMesh } = entity as unknown as PolylineLike
  if (polyfaceMesh || polygonMesh) return null
  const pattern = getPattern(entity, parsed)
  if (!pattern) return null

  const pieces = getPieces(entity)
    .filter((piece) => piece.length > 1)
    .map((piece) => applyTransforms(piece, entity.transforms))
  const isWhole = pieces.length === 1
  const dashes = pieces.flatMap((piece) =>
    dashPolyline(piece, pattern, isWhole && isClosedCurve(piece)),
  )
  // Nothing was cut: keep the native SVG shape.
  return dashes.length > pieces.length ? dashes : null
}
