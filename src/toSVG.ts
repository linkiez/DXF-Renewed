import { Box2 } from 'vecks'

import applyTransforms from './applyTransforms'
import denormalise from './denormalise'
import getDimensionBlockEntities from './dimensionBlock'
import dimensionToSVG, { getDimensionGeometryBBox } from './dimensionToSVG'
import entityToDashes from './entityToDashes'
import entityToPolyline from './entityToPolyline'
import getRGBForEntity from './getRGBForEntity'
import escapeXmlText from './util/escapeXmlText'
import findClosedLoops from './util/findClosedLoops'
import groupNestedLoops from './util/groupNestedLoops'
import logger from './util/logger'
import rgbToColorAttribute from './util/rgbToColorAttribute'
import rotate from './util/rotate'
import textToSVG, { type TextLayout } from './util/textToSVG'
import { mtextToPlainLines, textToPlainText } from './util/toPlainText'
import toPiecewiseBezier, { multiplicity } from './util/toPiecewiseBezier'
import transformBoundingBoxAndElement from './util/transformBoundingBoxAndElement'

import type {
  ArcEntity,
  AttribEntity,
  CircleEntity,
  DgnUnderlayEntity,
  DimensionEntity,
  DwfUnderlayEntity,
  EllipseEntity,
  Entity,
  HatchEntity,
  ImageEntity,
  LeaderEntity,
  MLineEntity,
  MLeaderEntity,
  MTextEntity,
  Ole2FrameEntity,
  OleFrameEntity,
  ParsedDXF,
  PdfUnderlayEntity,
  ShapeEntity,
  SplineEntity,
  TableEntity,
  TextEntity,
  ToleranceEntity,
  ToSVGOptions,
} from './types'
import type { BoundsAndElement } from './types/svg'

const addFlipXIfApplicable = (
  entity: Entity,
  { bbox, element }: BoundsAndElement,
): BoundsAndElement => {
  if (entity.extrusionZ === -1) {
    return {
      bbox: new Box2()
        .expandByPoint({ x: -bbox.min.x, y: bbox.min.y })
        .expandByPoint({ x: -bbox.max.x, y: bbox.max.y }),
      element: `<g transform="matrix(-1 0 0 1 0 0)">
        ${element}
      </g>`,
    }
  } else {
    return { bbox, element }
  }
}

const isPointEqual = (a: [number, number], b: [number, number]): boolean => {
  return a[0] === b[0] && a[1] === b[1]
}

const buildPolylinePath = (
  vertices: [number, number][],
  closePath = false,
): string => {
  if (vertices.length === 0) return ''

  const normalizedVertices =
    closePath &&
    vertices.length > 1 &&
    isPointEqual(vertices[0], vertices[vertices.length - 1])
      ? vertices.slice(0, -1)
      : vertices

  const d = normalizedVertices.reduce((acc, point, i) => {
    acc += i === 0 ? 'M' : 'L'
    acc += point[0] + ',' + point[1]
    return acc
  }, '')

  return closePath ? `${d}Z` : d
}

export const buildEvenOddPath = (
  rings: Array<Array<[number, number]>>,
): string => {
  return rings
    .filter((ring) => ring.length > 1)
    .map((ring) => buildPolylinePath(ring, true))
    .join(' ')
}

const resolveRotatingColor = (
  colorOption: string | string[] | undefined,
  closedPolygonIndex: number,
): string | undefined => {
  if (!colorOption) {
    return undefined
  }
  if (typeof colorOption === 'string') {
    return colorOption
  }
  if (colorOption.length === 0) {
    return undefined
  }
  return colorOption[closedPolygonIndex % colorOption.length]
}

const buildEntityGroupMarkup = (
  entity: Entity,
  color: string,
  options: ToSVGOptions,
  handleAttr: string,
  element: string,
  closedPolygonIndex: number,
): string => {
  const closedStroke = isClosedPolylineEntity(entity)
    ? resolveRotatingColor(options.closedPolylineStroke, closedPolygonIndex)
    : undefined
  const strokeColor = closedStroke ?? color

  if (
    entity.type === 'SOLID' ||
    entity.type === 'TRACE' ||
    // Without a fill of their own, texts inherit fill="none" and do not show.
    entity.type === 'TEXT' ||
    entity.type === 'MTEXT' ||
    entity.type === 'ATTRIB' ||
    isSolidHatchEntity(entity)
  ) {
    return `<g fill="${color}" stroke="none" ${handleAttr}>${element}</g>`
  }
  if (entity.type === 'MLEADER') {
    return `<g fill="${color}" stroke="${color}" ${handleAttr}>${element}</g>`
  }
  // Closed shapes are filled by the region overlays, so their holes stay empty.
  return `<g stroke="${strokeColor}" ${handleAttr}>${element}</g>`
}

const isSolidHatchEntity = (entity: Entity): entity is HatchEntity => {
  if (entity.type !== 'HATCH') {
    return false
  }

  const hatchEntity = entity as HatchEntity
  return (
    hatchEntity.fillType === 'SOLID' || hatchEntity.solidOrGradient === 'SOLID'
  )
}

/** Whether the entity is a closed shape by itself (circle, full ellipse, closed polyline). */
const isClosedShapeEntity = (entity: Entity): boolean => {
  if (entity.type === 'CIRCLE') return true
  if (entity.type === 'ELLIPSE') {
    const { startAngle, endAngle } = entity as {
      startAngle?: number
      endAngle?: number
    }
    return (
      startAngle === undefined ||
      endAngle === undefined ||
      Math.abs(Math.abs(endAngle - startAngle) - 2 * Math.PI) < 1e-9
    )
  }
  return isClosedPolylineEntity(entity)
}

const isJoinableOpenEntity = (entity: Entity): boolean => {
  if (isClosedShapeEntity(entity)) {
    return false
  }

  return [
    'LINE',
    'ARC',
    'ELLIPSE',
    'SPLINE',
    'POLYLINE',
    'LWPOLYLINE',
  ].includes(entity.type)
}

/** Largest gap between two ends that still close a contour, per metre of drawing (0.05 mm/m). */
const GAP_TOLERANCE_PER_UNIT = 0.05 / 1000
const MIN_GAP_TOLERANCE = 1e-6

/** Gap tolerance proportional to the size of the drawing. */
const gapToleranceFor = (rings: Array<Array<[number, number]>>): number => {
  const bbox = pointsToBox(rings)
  if (!bbox.valid) return MIN_GAP_TOLERANCE
  const diagonal = Math.hypot(bbox.max.x - bbox.min.x, bbox.max.y - bbox.min.y)
  return Math.max(MIN_GAP_TOLERANCE, diagonal * GAP_TOLERANCE_PER_UNIT)
}

type Ring = [number, number][]

/** Closed shapes and open entities grouped by color and layer, with the fill color of each ring. */
interface FillShapes {
  closedShapes: Ring[]
  openGroups: Map<string, { color: string; segments: Ring[] }>
  colorOf: Map<Ring, string>
}

/** The entity as points in drawing coordinates, block transforms applied. */
const entityPoints = (entity: Entity): Ring =>
  applyTransforms(entityToPolyline(entity as never), entity.transforms)

const collectFillShapes = (
  entities: Entity[],
  layers: ParsedDXF['tables']['layers'],
): FillShapes => {
  const shapes: FillShapes = {
    closedShapes: [],
    openGroups: new Map(),
    colorOf: new Map(),
  }

  for (const entity of entities) {
    const isClosed = isClosedShapeEntity(entity)
    const points =
      isClosed || isJoinableOpenEntity(entity) ? entityPoints(entity) : []
    if (points.length < (isClosed ? 3 : 2)) continue

    const color = rgbToColorAttribute(getRGBForEntity(layers, entity))
    if (isClosed) {
      shapes.closedShapes.push(points)
      shapes.colorOf.set(points, color)
      continue
    }

    const key = `${color}|${entity.layer ?? ''}`
    const group = shapes.openGroups.get(key) ?? { color, segments: [] }
    group.segments.push(points)
    shapes.openGroups.set(key, group)
  }

  return shapes
}

/** Closed shapes followed by the loops formed by open entities of the same color and layer. */
const collectLoops = ({
  closedShapes,
  openGroups,
  colorOf,
}: FillShapes): Ring[] => {
  const groups = [...openGroups.values()]
  const tolerance = gapToleranceFor([
    ...closedShapes,
    ...groups.flatMap(({ segments }) => segments),
  ])
  const loops = [...closedShapes]

  for (const { color, segments } of groups) {
    for (const loop of findClosedLoops(segments, tolerance)) {
      loops.push(loop)
      colorOf.set(loop, color)
    }
  }

  return loops
}

/**
 * Fills the regions of the drawing with the even-odd rule: closed shapes (circles, closed
 * polylines, full ellipses) and loops of open entities (lines, arcs, open polylines...) whose ends
 * meet, in any order and with a small drawing gap, are nested; each loop inside a filled region is
 * a hole, and a loop inside a hole is filled again. Open entities only join others of the same
 * color and layer, but holes come from any layer.
 */
const buildFillOverlays = (
  entities: Entity[],
  layers: ParsedDXF['tables']['layers'],
  options: ToSVGOptions,
): string[] => {
  if (!options.fillClosedPolylines && !options.closedPolylineFill) {
    return []
  }

  const shapes = collectFillShapes(entities, layers)

  return groupNestedLoops(collectLoops(shapes)).flatMap((region, index) => {
    const fillColor =
      resolveRotatingColor(options.closedPolylineFill, index) ??
      shapes.colorOf.get(region[0])
    return fillColor
      ? [
          `<g fill="${fillColor}" stroke="none"><path d="${buildEvenOddPath(region)}" fill-rule="evenodd" /></g>`,
        ]
      : []
  })
}

const pointsToBox = (rings: Array<Array<[number, number]>>): Box2 => {
  const bbox = new Box2()

  for (const ring of rings) {
    for (const [x, y] of ring) {
      bbox.expandByPoint({ x, y })
    }
  }

  return bbox
}

const DEFAULT_SCREEN_STROKE_WIDTH_PERCENT = 0.1

const getViewportMinDimension = (viewport: {
  width: number
  height: number
}): number => {
  return Math.min(Math.abs(viewport.width), Math.abs(viewport.height))
}

const getGlobalStrokeWidth = (
  viewport: { width: number; height: number },
  options: ToSVGOptions,
): string => {
  const value =
    Number.isFinite(options.strokeWidth?.value) &&
    (options.strokeWidth?.value ?? 0) > 0
      ? (options.strokeWidth?.value as number)
      : DEFAULT_SCREEN_STROKE_WIDTH_PERCENT

  if (options.strokeWidth?.mode === 'viewport') {
    const viewportMin = getViewportMinDimension(viewport)
    if (!Number.isFinite(viewportMin) || viewportMin <= 0) {
      return '0'
    }

    return String((viewportMin * value) / 100)
  }

  return `${value}%`
}

const hatchLoopToRing = (
  loop: NonNullable<HatchEntity['boundary']>['loops'][number],
): Array<[number, number]> | null => {
  const polylineEntity = loop.entities.find((candidate) => {
    return candidate?.type === 'POLYLINE' && Array.isArray(candidate.points)
  }) as { points: Array<{ x: number; y: number }> } | undefined

  if (polylineEntity) {
    return polylineEntity.points.map((point) => [point.x, point.y])
  }

  if (!loop.entities.every((candidate) => candidate?.type === 'LINE')) {
    return null
  }

  const segments = loop.entities as Array<{
    start: { x: number; y: number }
    end: { x: number; y: number }
  }>

  if (segments.length === 0) {
    return null
  }

  const ring: Array<[number, number]> = []
  for (const segment of segments) {
    if (ring.length === 0) {
      ring.push([segment.start.x, segment.start.y])
    }

    const [currentX, currentY] = ring[ring.length - 1]
    if (segment.start.x === currentX && segment.start.y === currentY) {
      ring.push([segment.end.x, segment.end.y])
      continue
    }

    if (segment.end.x === currentX && segment.end.y === currentY) {
      ring.push([segment.start.x, segment.start.y])
      continue
    }

    return null
  }

  return ring
}

const hatch = (entity: HatchEntity): BoundsAndElement | null => {
  if (!isSolidHatchEntity(entity)) {
    return null
  }

  const rings =
    entity.boundary?.loops
      .map(hatchLoopToRing)
      .filter((ring): ring is Array<[number, number]> => ring !== null) ?? []

  if (rings.length === 0) {
    return null
  }

  return transformBoundingBoxAndElement(
    pointsToBox(rings),
    `<path d="${buildEvenOddPath(rings)}" fill-rule="evenodd" />`,
    entity.transforms ?? [],
  )
}

const isClosedPolylineEntity = (entity: Entity): boolean => {
  if (entity.type !== 'POLYLINE' && entity.type !== 'LWPOLYLINE') {
    return false
  }

  return Boolean((entity as { closed?: boolean }).closed)
}

/**
 * Create a <path /> element. Interpolates curved entities.
 */
const polyline = (entity: Entity): BoundsAndElement => {
  const vertices = entityToPolyline(entity as any)
  const bbox = vertices.reduce(
    (acc, [x, y]) => acc.expandByPoint({ x, y }),
    new Box2(),
  )
  const d = buildPolylinePath(vertices, isClosedPolylineEntity(entity))
  // Empirically it appears that flipping horizontally does not apply to polyline
  return transformBoundingBoxAndElement(
    bbox,
    isClosedPolylineEntity(entity)
      ? `<path d="${d}" fill-rule="evenodd" />`
      : `<path d="${d}" />`,
    entity.transforms ?? [],
  )
}

/**
 * Create a <path /> element. Interpolates curved entities.
 * lwpolyline is the same as polyline but addFlipXIfApplicable does apply
 */
const lwpolyline = (entity: Entity): BoundsAndElement => {
  const vertices = entityToPolyline(entity as any)
  const bbox0 = vertices.reduce(
    (acc, [x, y]) => acc.expandByPoint({ x, y }),
    new Box2(),
  )
  const d = buildPolylinePath(vertices, isClosedPolylineEntity(entity))
  const element0 = isClosedPolylineEntity(entity)
    ? `<path d="${d}" fill-rule="evenodd" />`
    : `<path d="${d}" />`
  const { bbox, element } = addFlipXIfApplicable(entity, {
    bbox: bbox0,
    element: element0,
  })
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

const leader = (entity: LeaderEntity): BoundsAndElement | null => {
  if (!entity.vertices || entity.vertices.length < 2) return null

  const bbox0 = entity.vertices.reduce(
    (acc, p) => acc.expandByPoint({ x: p.x, y: p.y }),
    new Box2(),
  )
  const d = entity.vertices.reduce((acc, p, i) => {
    acc += i === 0 ? 'M' : 'L'
    acc += p.x + ',' + p.y
    return acc
  }, '')

  return transformBoundingBoxAndElement(
    bbox0,
    `<path d="${d}" />`,
    entity.transforms ?? [],
  )
}

/** Half of the width of an arrowhead relative to its length. */
const ARROW_HALF_WIDTH = 1 / 6

/**
 * A line of an MLEADER, from the base of its closed arrowhead.
 * ponytail: every arrowhead is drawn as the default one and a spline leader as
 * straight lines; the arrow blocks need the handles of the block records.
 */
const leaderLineToSVG = (
  points: Array<{ x: number; y: number }>,
  arrowSize: number,
): string => {
  const [tip, next, ...rest] = points
  const length = Math.hypot(next.x - tip.x, next.y - tip.y)
  const hasArrow = arrowSize > 0 && length > arrowSize
  const base = hasArrow
    ? {
        x: tip.x + ((next.x - tip.x) / length) * arrowSize,
        y: tip.y + ((next.y - tip.y) / length) * arrowSize,
      }
    : tip
  // One stroke for each segment: a bent line has no area, even if a style fills it.
  const vertices = [base, next, ...rest]
  const d = vertices
    .slice(1)
    .map(({ x, y }, i) => `M${vertices[i].x},${vertices[i].y}L${x},${y}`)
    .join('')
  const line = `<path d="${d}" fill="none" />`
  if (!hasArrow) return line

  const dx = (base.y - tip.y) * ARROW_HALF_WIDTH
  const dy = (tip.x - base.x) * ARROW_HALF_WIDTH
  const arrow = buildPolylinePath(
    [
      [tip.x, tip.y],
      [base.x + dx, base.y + dy],
      [base.x - dx, base.y - dy],
    ],
    true,
  )
  return `${line}<path d="${arrow}" />`
}

/** Draws the text, the leader lines and the arrowheads of an MLEADER. */
const mleader = (entity: MLeaderEntity): BoundsAndElement => {
  const { textDirection, leaderLines } = entity
  const bbox = new Box2()
  const elements: string[] = []

  for (const points of leaderLines ?? []) {
    if (points.length < 2) continue
    for (const { x, y } of points) bbox.expandByPoint({ x, y })
    elements.push(leaderLineToSVG(points, entity.arrowSize ?? 0))
  }

  if (entity.text) {
    const drawn = textToSVG({
      x: entity.insertionPoint?.x ?? 0,
      y: entity.insertionPoint?.y ?? 0,
      height: entity.textHeight ?? 1,
      rotation: textDirection
        ? (Math.atan2(textDirection.y, textDirection.x) * 180) / Math.PI
        : 0,
      lines: mtextToPlainLines(entity.text),
      anchor: (['start', 'middle', 'end'] as const)[
        (entity.textAlignment ?? 1) - 1
      ],
      vertical: leaderLines ? 'top' : 'baseline',
    })
    bbox.expandByPoint(drawn.bbox.min).expandByPoint(drawn.bbox.max)
    elements.push(drawn.element)
  }

  return transformBoundingBoxAndElement(
    bbox,
    elements.join(''),
    entity.transforms ?? [],
  )
}

/**
 * Minimal TABLE fallback: render extracted cell text as stacked SVG text.
 * ponytail: TABLE cell geometry and TABLESTYLE formatting are not retained;
 * preserve the parser's cell order until the full layout model exists.
 */
const table = (entity: TableEntity): BoundsAndElement | null => {
  const cells = entity.cellText ?? []
  if (cells.length === 0) return null

  const height = 1
  const lineHeight = height * 1.5
  const width = Math.max(...cells.map((cell) => cell.length * 0.6), 0)
  const bbox = new Box2()
    .expandByPoint({ x: 0, y: 0 })
    .expandByPoint({ x: width, y: cells.length * lineHeight })
  const element = cells
    .map(
      (cell, index) =>
        `<text x="0" y="${index * lineHeight}" font-size="${height}" stroke="none" transform="scale(1,-1) translate(0 0)">${escapeXmlText(cell)}</text>`,
    )
    .join('')

  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

/**
 * Minimal MLINE render: draws the axis segment between the parsed start point
 * and the last parsed vertex.
 * ponytail: MLINE group 11/21/31 repeats per vertex and the parser overwrites
 * on each repeat, so a multi-segment MLINE collapses to a chord. Upgrade:
 * retain the vertex list plus group 12/22/32 segment directions, then emit a
 * per-vertex parallel-offset path driven by the MLINESTYLE element profile.
 */
const mline = (entity: MLineEntity): BoundsAndElement | null => {
  const start = entity.startPoint
  const end = entity.endPoint

  if (start?.x === undefined || start?.y === undefined) return null
  if (end?.x === undefined || end?.y === undefined) return null

  const bbox = new Box2()
    .expandByPoint({ x: start.x, y: start.y })
    .expandByPoint({ x: end.x, y: end.y })

  return transformBoundingBoxAndElement(
    bbox,
    `<path d="M${start.x},${start.y}L${end.x},${end.y}" />`,
    entity.transforms ?? [],
  )
}

/**
 * Placeholder for OLEFRAME / OLE2FRAME: draws the frame rectangle from the
 * parsed corner points.
 * ponytail: the payload is an embedded OLE object carried as 310 binary
 * chunks; embedding it is out of scope. Upgrade: emit <image href> once the
 * OLE object is extracted to a renderable asset.
 */
const oleFrame = (
  entity: OleFrameEntity | Ole2FrameEntity,
): BoundsAndElement | null => {
  const x1 = Number(entity.upperLeftX)
  const y1 = Number(entity.upperLeftY)
  const x2 = Number(entity.lowerRightX)
  const y2 = Number(entity.lowerRightY)

  if (![x1, y1, x2, y2].every(Number.isFinite)) return null

  const minX = Math.min(x1, x2)
  const minY = Math.min(y1, y2)
  const maxX = Math.max(x1, x2)
  const maxY = Math.max(y1, y2)

  const bbox = new Box2()
    .expandByPoint({ x: minX, y: minY })
    .expandByPoint({ x: maxX, y: maxY })

  return transformBoundingBoxAndElement(
    bbox,
    `<path d="M${minX},${minY}L${maxX},${minY}L${maxX},${maxY}L${minX},${maxY}Z" fill="none" stroke-dasharray="6 3" />`,
    entity.transforms ?? [],
  )
}

/**
 * Create a <circle /> element for the CIRCLE entity.
 */
const circle = (entity: CircleEntity): BoundsAndElement => {
  const bbox0 = new Box2()
    .expandByPoint({
      x: entity.x + entity.r,
      y: entity.y + entity.r,
    })
    .expandByPoint({
      x: entity.x - entity.r,
      y: entity.y - entity.r,
    })
  const element0 = `<circle cx="${entity.x}" cy="${entity.y}" r="${entity.r}" />`
  const { bbox, element } = addFlipXIfApplicable(entity, {
    bbox: bbox0,
    element: element0,
  })
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

interface EllipticArcParams {
  cx: number
  cy: number
  majorX: number
  majorY: number
  axisRatio: number
  startAngle: number
  endAngle: number
  flipX?: boolean
}

/**
 * Create a a <path d="A..." /> or <ellipse /> element for the ARC or ELLIPSE
 * DXF entity (<ellipse /> if start and end point are the same).
 */
const ellipseOrArc = (params: EllipticArcParams): BoundsAndElement => {
  const { cx, cy, majorX, majorY, axisRatio, startAngle, endAngle } = params
  const rx = Math.hypot(majorX, majorY)
  const ry = axisRatio * rx
  const rotationAngle = -Math.atan2(-majorY, majorX)

  const bbox = bboxEllipseOrArc(params)

  if (
    Math.abs(startAngle - endAngle) < 1e-9 ||
    Math.abs(startAngle - endAngle + Math.PI * 2) < 1e-9
  ) {
    // Use a native <ellipse> when start and end angles are the same, and
    // arc paths with same start and end points don't render (at least on Safari)
    const element = `<g transform="rotate(${
      (rotationAngle / Math.PI) * 180
    } ${cx}, ${cy})">
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" />
    </g>`
    return { bbox, element }
  } else {
    const startOffset = rotate(
      {
        x: Math.cos(startAngle) * rx,
        y: Math.sin(startAngle) * ry,
      },
      rotationAngle,
    )
    const startPoint = {
      x: cx + startOffset.x,
      y: cy + startOffset.y,
    }
    const endOffset = rotate(
      {
        x: Math.cos(endAngle) * rx,
        y: Math.sin(endAngle) * ry,
      },
      rotationAngle,
    )
    const endPoint = {
      x: cx + endOffset.x,
      y: cy + endOffset.y,
    }
    const adjustedEndAngle =
      endAngle < startAngle ? endAngle + Math.PI * 2 : endAngle
    const largeArcFlag = adjustedEndAngle - startAngle < Math.PI ? 0 : 1
    const d = `M ${startPoint.x} ${startPoint.y} A ${rx} ${ry} ${
      (rotationAngle / Math.PI) * 180
    } ${largeArcFlag} 1 ${endPoint.x} ${endPoint.y}`
    const element = `<path d="${d}" />`
    return { bbox, element }
  }
}

/**
 * Compute the bounding box of an elliptical arc, given the DXF entity parameters
 */

const bboxEllipseOrArc = (params: EllipticArcParams): Box2 => {
  const { cx, cy, majorX, majorY, axisRatio } = params
  let { startAngle, endAngle } = params

  // The bounding box will be defined by the starting point of the ellipse, and ending point,
  // and any extrema on the ellipse that are between startAngle and endAngle.
  // The extrema are found by setting either the x or y component of the ellipse's
  // tangent vector to zero and solving for the angle.

  // Ensure start and end angles are > 0 and well-ordered
  while (startAngle < 0) startAngle += Math.PI * 2
  while (endAngle <= startAngle) endAngle += Math.PI * 2

  // When rotated, the extrema of the ellipse will be found at these angles
  const angles = []

  if (Math.abs(majorX) < 1e-12 || Math.abs(majorY) < 1e-12) {
    // Special case for majorX or majorY = 0
    for (let i = 0; i < 4; i++) {
      angles.push((i / 2) * Math.PI)
    }
  } else {
    // reference https://github.com/bjnortier/dxf/issues/47#issuecomment-545915042
    angles[0] = Math.atan((-majorY * axisRatio) / majorX) - Math.PI // Ensure angles < 0
    angles[1] = Math.atan((majorX * axisRatio) / majorY) - Math.PI
    angles[2] = angles[0] - Math.PI
    angles[3] = angles[1] - Math.PI
  }

  // Remove angles not falling between start and end
  for (let i = 4; i >= 0; i--) {
    while (angles[i] < startAngle) angles[i] += Math.PI * 2
    if (angles[i] > endAngle) {
      angles.splice(i, 1)
    }
  }

  // Also to consider are the starting and ending points:
  angles.push(startAngle, endAngle)

  // Compute points lying on the unit circle at these angles
  const pts = angles.map((a) => ({
    x: Math.cos(a),
    y: Math.sin(a),
  }))

  // Transformation matrix, formed by the major and minor axes
  const M = [
    [majorX, -majorY * axisRatio],
    [majorY, majorX * axisRatio],
  ]

  // Rotate, scale, and translate points
  const rotatedPts = pts.map((p) => ({
    x: p.x * M[0][0] + p.y * M[0][1] + cx,
    y: p.x * M[1][0] + p.y * M[1][1] + cy,
  }))

  // Compute extents of bounding box
  const bbox = rotatedPts.reduce((acc, p) => {
    acc.expandByPoint(p)
    return acc
  }, new Box2())

  return bbox
}

/**
 * An ELLIPSE is defined by the major axis, convert to X and Y radius with
 * a rotation angle
 */
const ellipse = (entity: EllipseEntity): BoundsAndElement => {
  const { bbox: bbox0, element: element0 } = ellipseOrArc({
    cx: entity.x,
    cy: entity.y,
    majorX: entity.majorX,
    majorY: entity.majorY,
    axisRatio: entity.axisRatio,
    startAngle: entity.startAngle,
    endAngle: entity.endAngle,
  })
  const { bbox, element } = addFlipXIfApplicable(entity, {
    bbox: bbox0,
    element: element0,
  })
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

/**
 * An ARC is an ellipse with equal radii
 */
const arc = (entity: ArcEntity): BoundsAndElement => {
  const { bbox: bbox0, element: element0 } = ellipseOrArc({
    cx: entity.x,
    cy: entity.y,
    majorX: entity.r,
    majorY: 0,
    axisRatio: 1,
    startAngle: entity.startAngle,
    endAngle: entity.endAngle,
    flipX: entity.extrusionZ === -1,
  })
  const { bbox, element } = addFlipXIfApplicable(entity, {
    bbox: bbox0,
    element: element0,
  })
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

/**
 * Create a <text /> element for TEXT entity
 */
const text = (entity: TextEntity): BoundsAndElement => {
  const { bbox, element } = addFlipXIfApplicable(
    entity,
    textToSVG({
      ...getTextPlacement(entity),
      height: entity.textHeight ?? 1,
      rotation: entity.rotation ?? 0,
      lines: [textToPlainText(String(entity.string ?? ''))],
    }),
  )
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

/**
 * Point and alignment of a TEXT. The first point is the left end of the baseline;
 * an aligned text is placed by its second point, so it stays aligned with any font.
 */
const getTextPlacement = (
  entity: TextEntity,
): Pick<TextLayout, 'x' | 'y' | 'anchor' | 'vertical'> => {
  const { x = 0, y = 0, x2, y2, hAlign = 0, vAlign = 0 } = entity
  // 3 (aligned) and 5 (fit) stretch the text between both points.
  const isStretched = hAlign === 3 || hAlign === 5
  const isAligned = hAlign !== 0 || vAlign !== 0
  if (isStretched || !isAligned || x2 === undefined || y2 === undefined) {
    return { x, y }
  }
  if (hAlign === 4) return { x: x2, y: y2, anchor: 'middle', vertical: 'middle' }
  return {
    x: x2,
    y: y2,
    anchor: (['start', 'middle', 'end'] as const)[hAlign],
    vertical: (['baseline', 'bottom', 'middle', 'top'] as const)[vAlign],
  }
}

/** Value of a block attribute, such as the fields of a title block. */
const attribute = (entity: AttribEntity): BoundsAndElement | null => {
  const isInvisible = ((entity.attributeFlags ?? 0) & 1) === 1
  if (isInvisible) return null

  const { transforms, extrusionZ } = entity
  return entity.mtext.string
    ? mtext({ ...entity.mtext, type: 'MTEXT', transforms, extrusionZ } as MTextEntity)
    : text({ ...entity.text, type: 'TEXT', transforms, extrusionZ } as TextEntity)
}

/**
 * Create a <text /> element for MTEXT entity
 */
const mtext = (entity: MTextEntity): BoundsAndElement => {
  // Attachment points 1 to 9 run left to right, then top to bottom.
  const attachment = (entity.attachmentPoint ?? 1) - 1
  const { bbox, element } = addFlipXIfApplicable(
    entity,
    textToSVG({
      x: entity.x ?? 0,
      y: entity.y ?? 0,
      height: entity.nominalTextHeight ?? entity.textHeight ?? 1,
      rotation: getMTextRotation(entity),
      lines: mtextToPlainLines(String(entity.string ?? '')),
      anchor: (['start', 'middle', 'end'] as const)[attachment % 3],
      vertical: (['top', 'middle', 'bottom'] as const)[
        Math.floor(attachment / 3)
      ],
    }),
  )
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

/** Rotation in degrees, from the text direction or from group code 50. */
const getMTextRotation = (entity: MTextEntity): number => {
  if (entity.xAxisX !== undefined && entity.xAxisY !== undefined) {
    return (Math.atan2(entity.xAxisY, entity.xAxisX) * 180) / Math.PI
  }
  // Group code 50 is the column height in texts with columns.
  return entity.columnType ? 0 : (entity.columnHeights ?? 0)
}

/**
 * Minimal <text /> fallback for TOLERANCE entities.
 * DXF uses special control codes; we preserve the raw string.
 */
const tolerance = (entity: ToleranceEntity): BoundsAndElement => {
  const x = entity.insertionPoint?.x ?? 0
  const y = entity.insertionPoint?.y ?? 0
  const height = 1
  const content = entity.text ?? ''

  const rotation = entity.xAxisDirection
    ? Math.atan2(entity.xAxisDirection.y, entity.xAxisDirection.x)
    : 0
  const rotationDegrees = (rotation * 180) / Math.PI

  const textWidth = content.length * height * 0.6
  const bbox0 = new Box2()
    .expandByPoint({ x, y })
    .expandByPoint({ x: x + textWidth, y: y + height })

  const element0 = `<text x="${x}" y="${y}" font-size="${height}" stroke="none" transform="rotate(${-rotationDegrees} ${x} ${y}) scale(1,-1) translate(0 ${-2 * y})">${escapeXmlText(content)}</text>`

  const { bbox, element } = addFlipXIfApplicable(entity, {
    bbox: bbox0,
    element: element0,
  })
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

/**
 * Minimal <text /> fallback for SHAPE entities.
 * Rendering SHX-based shapes is out of scope; we render the name as text.
 */
const shape = (entity: ShapeEntity): BoundsAndElement => {
  const x = entity.insertionPoint?.x ?? 0
  const y = entity.insertionPoint?.y ?? 0
  const height = entity.size ?? 1
  const rotation = entity.rotation ?? 0
  const content = entity.name ?? ''

  const textWidth = content.length * height * 0.6
  const bbox0 = new Box2()
    .expandByPoint({ x, y })
    .expandByPoint({ x: x + textWidth, y: y + height })

  const rotationDegrees = (rotation * 180) / Math.PI
  const element0 = `<text x="${x}" y="${y}" font-size="${height}" stroke="none" transform="rotate(${-rotationDegrees} ${x} ${y}) scale(1,-1) translate(0 ${-2 * y})">${escapeXmlText(content)}</text>`

  const { bbox, element } = addFlipXIfApplicable(entity, {
    bbox: bbox0,
    element: element0,
  })
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

/**
 * Placeholder for IMAGE: draws the raster extent quad derived from the
 * insertion point and the U/V single-pixel vectors.
 * ponytail: no bitmap embedded and no clipping boundary; add <image href>
 * plus a clipPath once IMAGEDEF fileName resolution reaches the renderer.
 */
const image = (entity: ImageEntity): BoundsAndElement | null => {
  const insert = {
    x: entity.insertionPoint?.x ?? 0,
    y: entity.insertionPoint?.y ?? 0,
  }
  const spanX = entity.pixelSizeX || 0
  const spanY = entity.pixelSizeY || 0

  if (spanX === 0 && spanY === 0) return null

  const u = {
    x: (entity.uVector?.x ?? 0) * spanX,
    y: (entity.uVector?.y ?? 0) * spanX,
  }
  const v = {
    x: (entity.vVector?.x ?? 0) * spanY,
    y: (entity.vVector?.y ?? 0) * spanY,
  }

  const p1 = { x: insert.x + u.x, y: insert.y + u.y }
  const p2 = { x: insert.x + u.x + v.x, y: insert.y + u.y + v.y }
  const p3 = { x: insert.x + v.x, y: insert.y + v.y }

  const d = `M ${insert.x} ${insert.y} L ${p1.x} ${p1.y} L ${p2.x} ${p2.y} L ${p3.x} ${p3.y} Z`
  const bbox = new Box2()
    .expandByPoint(insert)
    .expandByPoint(p1)
    .expandByPoint(p2)
    .expandByPoint(p3)

  return transformBoundingBoxAndElement(
    bbox,
    `<path d="${d}" fill="none" stroke-dasharray="2 2" />`,
    entity.transforms ?? [],
  )
}

/**
 * Placeholder for DWF/DGN/PDF UNDERLAY: draws a dashed unit-square quad
 * scaled and rotated per the entity, anchored at its insertion point.
 * ponytail: the real extent lives in the external file, which is not read;
 * swap for definition extents once UNDERLAYDEFINITION carries them.
 */
const underlay = (
  entity: DwfUnderlayEntity | DgnUnderlayEntity | PdfUnderlayEntity,
): BoundsAndElement | null => {
  const x = entity.insertionPoint?.x ?? 0
  const y = entity.insertionPoint?.y ?? 0
  const scaleX = entity.scale?.x ?? 1
  const scaleY = entity.scale?.y ?? 1

  if (scaleX === 0 || scaleY === 0) return null

  const rotation = ((entity.rotation ?? 0) * Math.PI) / 180
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)

  const corner = (u: number, v: number) => ({
    x: x + u * scaleX * cos - v * scaleY * sin,
    y: y + u * scaleX * sin + v * scaleY * cos,
  })

  const p1 = corner(1, 0)
  const p2 = corner(1, 1)
  const p3 = corner(0, 1)

  const d = `M ${x} ${y} L ${p1.x} ${p1.y} L ${p2.x} ${p2.y} L ${p3.x} ${p3.y} Z`
  const bbox = new Box2()
    .expandByPoint({ x, y })
    .expandByPoint(p1)
    .expandByPoint(p2)
    .expandByPoint(p3)

  return transformBoundingBoxAndElement(
    bbox,
    `<path d="${d}" fill="none" stroke-dasharray="4 2" />`,
    entity.transforms ?? [],
  )
}

/**
 * Create dimension visualization with DIMSTYLE support
 */
const dimension = (
  entity: DimensionEntity,
  dimStyle?: any,
  options?: ToSVGOptions,
  viewport?: { width: number; height: number },
): BoundsAndElement => {
  const result = dimensionToSVG(entity, dimStyle, options, viewport)
  return transformBoundingBoxAndElement(
    result.bbox,
    result.element,
    entity.transforms ?? [],
  )
}

export const piecewiseToPaths = (
  k: number,
  knots: number[],
  controlPoints: Array<{ x: number; y: number }>,
): string[] => {
  const paths: string[] = []
  let controlPointIndex = 0
  let knotIndex = k
  while (knotIndex < knots.length - k + 1) {
    const m = multiplicity(knots, knotIndex)
    const cp = controlPoints.slice(controlPointIndex, controlPointIndex + k)
    if (k === 4) {
      paths.push(
        `<path d="M ${cp[0].x} ${cp[0].y} C ${cp[1].x} ${cp[1].y} ${cp[2].x} ${cp[2].y} ${cp[3].x} ${cp[3].y}" />`,
      )
    } else if (k === 3) {
      paths.push(
        `<path d="M ${cp[0].x} ${cp[0].y} Q ${cp[1].x} ${cp[1].y} ${cp[2].x} ${cp[2].y}" />`,
      )
    }
    controlPointIndex += m
    knotIndex += m
  }
  return paths
}

const bezier = (entity: SplineEntity): BoundsAndElement => {
  let bbox = new Box2()
  for (const p of entity.controlPoints) {
    bbox = bbox.expandByPoint(p)
  }
  const k = entity.degree + 1
  const piecewise = toPiecewiseBezier(k, entity.controlPoints, entity.knots)
  const paths = piecewiseToPaths(k, piecewise.knots, piecewise.controlPoints)
  const element = `<g>${paths.join('')}</g>`
  return transformBoundingBoxAndElement(bbox, element, entity.transforms ?? [])
}

/**
 * Switch the appropriate function on entity type. CIRCLE, ARC and ELLIPSE
 * produce native SVG elements, the rest produce interpolated polylines.
 */
const entityToBoundsAndElement = (
  entity: Entity,
  dimStyles?: { [name: string]: any },
  options?: ToSVGOptions,
  viewport?: { width: number; height: number },
): BoundsAndElement | null => {
  switch (entity.type) {
    case 'CIRCLE':
      return circle(entity as CircleEntity)
    case 'ELLIPSE':
      return ellipse(entity as EllipseEntity)
    case 'ARC':
      return arc(entity as ArcEntity)
    case 'TEXT':
      return text(entity as TextEntity)
    case 'MTEXT':
      return mtext(entity as MTextEntity)
    case 'ATTRIB':
      return attribute(entity as AttribEntity)
    case 'ATTDEF':
      // Only the value of the attribute is part of the drawing.
      return null
    case 'DIMENSION': {
      const dimEntity = entity as DimensionEntity
      const styleName =
        typeof dimEntity.styleName === 'string'
          ? dimEntity.styleName
          : undefined
      const dimStyle = styleName && dimStyles ? dimStyles[styleName] : undefined
      return dimension(dimEntity, dimStyle, options, viewport)
    }
    case 'SPLINE': {
      const splineEntity = entity as SplineEntity
      const hasWeights = splineEntity.weights?.some((w: number) => w !== 1)
      if (
        (splineEntity.degree === 2 || splineEntity.degree === 3) &&
        !hasWeights
      ) {
        try {
          return bezier(splineEntity)
        } catch (err) {
          const error = err as Error
          logger.warn(
            'bezier conversion failed, using polyline:',
            error.message,
          )
          return polyline(entity)
        }
      } else {
        return polyline(entity)
      }
    }
    case 'LINE':
    case 'RAY':
    case 'XLINE':
    case 'POLYLINE': {
      return polyline(entity)
    }
    case 'SOLID':
    case 'TRACE': {
      return polyline(entity)
    }
    case 'LWPOLYLINE': {
      return lwpolyline(entity)
    }
    case 'WIPEOUT': {
      return polyline(entity)
    }
    case 'LEADER': {
      return leader(entity as LeaderEntity)
    }
    case 'MLINE': {
      return mline(entity as MLineEntity)
    }
    case 'MLEADER': {
      return mleader(entity as MLeaderEntity)
    }
    case 'TABLE': {
      return table(entity as TableEntity)
    }
    case 'TOLERANCE': {
      return tolerance(entity as ToleranceEntity)
    }
    case 'SHAPE': {
      return shape(entity as ShapeEntity)
    }
    case 'HATCH': {
      return hatch(entity as HatchEntity)
    }
    case 'IMAGE': {
      return image(entity as ImageEntity)
    }
    case 'DWFUNDERLAY':
    case 'DGNUNDERLAY':
    case 'PDFUNDERLAY': {
      return underlay(
        entity as DwfUnderlayEntity | DgnUnderlayEntity | PdfUnderlayEntity,
      )
    }
    case 'OLEFRAME':
    case 'OLE2FRAME': {
      return oleFrame(entity as OleFrameEntity | Ole2FrameEntity)
    }
    default:
      logger.warn('entity type not supported in SVG rendering:', entity.type)
      return null
  }
}

/** Replaces the solid drawing of an entity by the dashes of its linetype. */
const applyLinetype = (
  entity: Entity,
  parsed: ParsedDXF,
  drawn: BoundsAndElement | null,
): BoundsAndElement | null => {
  const dashes = drawn && entityToDashes(entity, parsed)
  if (!dashes) return drawn
  const d = dashes.map((dash) => buildPolylinePath(dash)).join('')
  return { bbox: drawn.bbox, element: `<path d="${d}" />` }
}

/** Draws the dimension as the CAD did, from the entities of its block. */
const dimensionBlockToSVG = (
  blockEntities: Entity[],
  parsed: ParsedDXF,
  options: ToSVGOptions,
): BoundsAndElement => {
  const { layers, dimStyles } = parsed.tables
  const bbox = new Box2()
  const elements: string[] = []
  for (const entity of blockEntities) {
    const drawn = applyLinetype(
      entity,
      parsed,
      entityToBoundsAndElement(entity, dimStyles, options),
    )
    if (!drawn) continue
    if (drawn.bbox.valid) {
      bbox.expandByPoint(drawn.bbox.min)
      bbox.expandByPoint(drawn.bbox.max)
    }
    const color = rgbToColorAttribute(getRGBForEntity(layers, entity))
    elements.push(
      entity.type === 'SOLID'
        ? `<g fill="${color}" stroke="${color}">${drawn.element}</g>`
        : buildEntityGroupMarkup(entity, color, {}, '', drawn.element, 0),
    )
  }
  return { bbox, element: elements.join('') }
}

export default function toSVG(
  parsed: ParsedDXF,
  options: ToSVGOptions = {},
): string {
  const entities = denormalise(parsed)
  const dimStyles = parsed.tables.dimStyles
  const dimensionDrawings = new Map<Entity, BoundsAndElement>()
  // Auto-scaled dimensions are measured and drawn again, with other sizes.
  if (!options.dimension?.autoScale) {
    for (const [entity, blockEntities] of getDimensionBlockEntities(
      parsed,
      entities,
    )) {
      dimensionDrawings.set(
        entity,
        dimensionBlockToSVG(blockEntities, parsed, options),
      )
    }
  }
  const fillOverlays = buildFillOverlays(
    entities,
    parsed.tables.layers,
    options,
  )

  const geometryBBox = entities.reduce((acc: Box2, entity: Entity): Box2 => {
    if (entity.type === 'DIMENSION') {
      const bbox =
        dimensionDrawings.get(entity)?.bbox ??
        getDimensionGeometryBBox(entity as DimensionEntity)
      if (bbox.valid) {
        acc.expandByPoint(bbox.min)
        acc.expandByPoint(bbox.max)
      }
      return acc
    }

    const boundsAndElement = entityToBoundsAndElement(
      entity,
      dimStyles,
      options,
    )
    if (boundsAndElement?.bbox.valid) {
      acc.expandByPoint(boundsAndElement.bbox.min)
      acc.expandByPoint(boundsAndElement.bbox.max)
    }
    return acc
  }, new Box2())

  const viewport = geometryBBox.valid
    ? {
        width: geometryBBox.max.x - geometryBBox.min.x,
        height: geometryBBox.max.y - geometryBBox.min.y,
      }
    : {
        width: 0,
        height: 0,
      }

  const { bbox, elements } = entities.reduce(
    (
      acc: { bbox: Box2; elements: string[]; closedPolygonIndex: number },
      entity: Entity,
    ): { bbox: Box2; elements: string[]; closedPolygonIndex: number } => {
      const rgb = getRGBForEntity(parsed.tables.layers, entity)
      const boundsAndElement =
        dimensionDrawings.get(entity) ??
        applyLinetype(
          entity,
          parsed,
          entityToBoundsAndElement(entity, dimStyles, options, viewport),
        )
      // Ignore entities that don't produce SVG elements or have unsupported types
      if (boundsAndElement) {
        const { bbox, element } = boundsAndElement
        // Ignore invalid bounding boxes
        if (bbox.valid) {
          acc.bbox.expandByPoint(bbox.min)
          acc.bbox.expandByPoint(bbox.max)
        }
        const color = rgbToColorAttribute(rgb)
        const handleAttr = options?.includeHandles
          ? ` data-handle="${entity.handle}" data-type="${entity.type}" data-layer="${entity.layer}" `
          : ''
        acc.elements.push(
          buildEntityGroupMarkup(
            entity,
            color,
            options,
            handleAttr,
            element,
            acc.closedPolygonIndex,
          ),
        )
        if (isClosedPolylineEntity(entity)) {
          acc.closedPolygonIndex += 1
        }
      }
      return acc
    },
    {
      bbox: new Box2(),
      elements: [],
      closedPolygonIndex: 0,
    },
  )

  const viewBox = bbox.valid
    ? {
        x: bbox.min.x,
        y: -bbox.max.y,
        width: bbox.max.x - bbox.min.x,
        height: bbox.max.y - bbox.min.y,
      }
    : {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      }
  const globalStrokeWidth = getGlobalStrokeWidth(viewport, options)
  return `<?xml version="1.0"?>
<svg
  xmlns="http://www.w3.org/2000/svg"
  xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1"
  preserveAspectRatio="xMinYMin meet"
  viewBox="${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}"
  width="100%" height="100%"
>
  <g stroke="#000000" stroke-width="${globalStrokeWidth}" fill="none" transform="matrix(1,0,0,-1,0,0)">
    ${fillOverlays.concat(elements).join('\n')}
  </g>
</svg>`
}
