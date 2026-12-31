import { Box2 } from 'vecks'

import colors from './util/colors'
import round10 from './util/round10'
import textToSVG from './util/textToSVG'
import { mtextToPlainLines } from './util/toPlainText'

import type { DimensionEntity, ToSVGOptions } from './types'
import type { Point2D } from './types/common'
import type { DimStyleTable } from './types/dxf'
import type { BoundsAndElement } from './types/svg'

const DEFAULT_DIMENSION_DECIMALS = 2
const DEFAULT_SCREEN_STROKE_WIDTH_PERCENT = 0.1
const DEFAULT_DIMENSION_LINE_WEIGHT = 0.5

export interface DimensionViewport {
  width: number
  height: number
}

// AutoScale is meant to improve readability of dimension graphics.
// Scale is derived from the drawing viewport (final SVG viewBox size).
// No min/max clamp by design.
const AUTOSCALE_VIEWPORT_REFERENCE = 40

const computeViewportAutoScaleFactor = (
  viewport: DimensionViewport,
  options: ToSVGOptions | undefined,
): number => {
  const viewportMin = Math.min(
    Math.abs(viewport.width),
    Math.abs(viewport.height),
  )
  if (!Number.isFinite(viewportMin) || viewportMin <= 0) return 1

  const reference = options?.dimension?.autoScaleViewportReference
  const safeReference =
    Number.isFinite(reference) && (reference ?? 0) > 0
      ? (reference as number)
      : AUTOSCALE_VIEWPORT_REFERENCE

  return viewportMin / safeReference
}

const getViewportMin = (viewport: DimensionViewport): number => {
  const viewportMin = Math.min(
    Math.abs(viewport.width),
    Math.abs(viewport.height),
  )
  return Number.isFinite(viewportMin) ? viewportMin : Number.NaN
}

const getViewportPercentageSize = (
  viewport: DimensionViewport,
  percent: number | undefined,
): number | undefined => {
  if (!Number.isFinite(percent) || (percent ?? 0) <= 0) return undefined
  const viewportMin = getViewportMin(viewport)
  if (!Number.isFinite(viewportMin) || viewportMin <= 0) return undefined
  return viewportMin * ((percent as number) / 100)
}

export const getDimensionGeometryBBox = (entity: DimensionEntity): Box2 => {
  const bbox = new Box2()
  const isRadial = entity.dimensionType === 3 || entity.dimensionType === 4
  const points = [
    entity.start,
    entity.angleVertex,
    entity.arcPoint,
    entity.textMidpoint,
    // Radius and diameter do not use these points: they stay at the origin.
    ...(isRadial && entity.angleVertex
      ? []
      : [entity.measureStart, entity.measureEnd]),
  ]
  for (const p of points) {
    if (!p) continue
    const x = p.x
    const y = p.y
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    bbox.expandByPoint({ x, y })
  }

  return bbox
}

const getScaledDimensionSizes = (
  dimStyle: DimStyleTable | undefined,
  options: ToSVGOptions | undefined,
  viewport: DimensionViewport | undefined,
): {
  arrowSize: number
  textHeight: number
  extLineOffset: number
  extLineExtension: number
} => {
  const autoScale = options?.dimension?.autoScale === true

  // Zero means that the CAD computes the scale from the layout.
  const dimScale = dimStyle?.dimScale ?? 1
  const styleScale = !autoScale && dimScale > 0 ? dimScale : 1
  const baseArrowSize = (dimStyle?.dimAsz ?? 2.5) * styleScale
  const baseTextHeight = (dimStyle?.dimTxt ?? 2.5) * styleScale
  const baseExtLineOffset = (dimStyle?.dimExo ?? 0.625) * styleScale
  const baseExtLineExtension = (dimStyle?.dimExe ?? 1.25) * styleScale

  if (!autoScale || !viewport) {
    return {
      arrowSize: baseArrowSize,
      textHeight: baseTextHeight,
      extLineOffset: baseExtLineOffset,
      extLineExtension: baseExtLineExtension,
    }
  }

  const scale = computeViewportAutoScaleFactor(viewport, options)

  const perc = options?.dimension?.autoScaleViewportPercentages
  const arrowFromPct = getViewportPercentageSize(viewport, perc?.arrowSize)
  const textFromPct = getViewportPercentageSize(viewport, perc?.textHeight)
  const offsetFromPct = getViewportPercentageSize(viewport, perc?.extLineOffset)
  const extensionFromPct = getViewportPercentageSize(
    viewport,
    perc?.extLineExtension,
  )

  return {
    arrowSize: arrowFromPct ?? baseArrowSize * scale,
    textHeight: textFromPct ?? baseTextHeight * scale,
    extLineOffset: offsetFromPct ?? baseExtLineOffset * scale,
    extLineExtension: extensionFromPct ?? baseExtLineExtension * scale,
  }
}

const getDimensionRenderContext = (
  dimStyle: DimStyleTable | undefined,
  options: ToSVGOptions | undefined,
  viewport: DimensionViewport | undefined,
) => ({
  ...getScaledDimensionSizes(dimStyle, options, viewport),
  ...getDimensionColors(dimStyle, options, viewport),
})

const createDimensionRenderState = (
  dimStyle: DimStyleTable | undefined,
  options: ToSVGOptions | undefined,
  viewport: DimensionViewport | undefined,
) => ({
  bbox: new Box2(),
  elements: [] as string[],
  markers: [] as string[],
  ...getDimensionRenderContext(dimStyle, options, viewport),
})

const finishDimensionRender = (
  bbox: Box2,
  elements: string[],
  markers: string[],
): BoundsAndElement => ({
  bbox,
  element: `<defs>${markers.join('')}</defs><g>${elements.join('')}</g>`,
})

const formatDimensionValue = (
  value: number,
  decimals: number | undefined,
  suppressTrailingZeros: boolean,
): string => {
  if (!Number.isFinite(value)) return ''
  const places =
    decimals !== undefined && decimals >= 0 && decimals <= 8
      ? decimals
      : DEFAULT_DIMENSION_DECIMALS
  const text = round10(value, -places).toFixed(places)
  return suppressTrailingZeros && text.includes('.')
    ? text.replace(/\.?0+$/, '')
    : text
}

const getDimensionMeasurementPoints = (entity: DimensionEntity) => ({
  x1: entity.measureStart?.x ?? 0,
  y1: entity.measureStart?.y ?? 0,
  x2: entity.measureEnd?.x ?? 0,
  y2: entity.measureEnd?.y ?? 0,
})

/**
 * Ends of a radius (center and point on the arc) or of a diameter (opposite
 * points): group codes 10 and 15.
 */
const getRadialPoints = (entity: DimensionEntity) =>
  entity.angleVertex
    ? {
        x1: entity.start?.x ?? 0,
        y1: entity.start?.y ?? 0,
        x2: entity.angleVertex.x,
        y2: entity.angleVertex.y,
      }
    : getDimensionMeasurementPoints(entity)

/** The parser leaves the text at the origin when the file does not place it. */
const getTextPosition = (
  entity: DimensionEntity,
  fallback: Point2D,
): Point2D => {
  const { x = 0, y = 0 } = entity.textMidpoint ?? {}
  return x === 0 && y === 0 ? fallback : { x, y }
}

/** Direction of the dimension line, in radians. */
const getLinearDirection = (entity: DimensionEntity): number => {
  if (entity.dimensionType === 0) {
    return ((entity.rotation ?? 0) * Math.PI) / 180
  }
  const { x1, y1, x2, y2 } = getDimensionMeasurementPoints(entity)
  return Math.atan2(y2 - y1, x2 - x1)
}

/** Keeps a text readable from the bottom or from the right, in degrees. */
const toReadableRotation = (radians: number): number => {
  const degrees = ((((radians * 180) / Math.PI) % 180) + 180) % 180
  return degrees > 90 + 1e-9 ? degrees - 180 : degrees
}

const FULL_TURN = Math.PI * 2

/** Counterclockwise turn from one angle to the other, in [0, 2π). */
const turnBetween = (from: number, to: number): number => {
  const turn = (to - from) % FULL_TURN
  return turn < 0 ? turn + FULL_TURN : turn
}

interface AngularGeometry {
  vertex: Point2D
  /** Angle of the first side; the arc runs counterclockwise from it. */
  startAngle: number
  delta: number
  radius: number
  /** Points measured on each side, where the extension lines begin. */
  startPoint: Point2D
  endPoint: Point2D
}

const intersectLines = (
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
): Point2D | null => {
  const abX = b.x - a.x
  const abY = b.y - a.y
  const cdX = d.x - c.x
  const cdY = d.y - c.y
  const cross = abX * cdY - abY * cdX
  if (Math.abs(cross) <= 1e-9 * Math.hypot(abX, abY) * Math.hypot(cdX, cdY)) {
    return null
  }
  const t = ((c.x - a.x) * cdY - (c.y - a.y) * cdX) / cross
  return { x: a.x + t * abX, y: a.y + t * abY }
}

const distance = (a: Point2D, b: Point2D): number =>
  Math.hypot(b.x - a.x, b.y - a.y)

const angleFrom = (vertex: Point2D, point: Point2D): number =>
  Math.atan2(point.y - vertex.y, point.x - vertex.x)

/** Type 5: vertex (15), one point on each side (13, 14) and the arc location. */
const getThreePointGeometry = (
  entity: DimensionEntity,
): AngularGeometry | null => {
  const vertex = entity.angleVertex ?? { x: 0, y: 0 }
  // The arc location is group code 10; some writers also provide 16.
  const location =
    [entity.arcPoint, entity.start, entity.textMidpoint].find(
      (point) => point && distance(vertex, point) > 1e-9,
    ) ?? entity.measureStart
  const radius = distance(vertex, location)
  if (!(radius > 0)) return null

  const first = angleFrom(vertex, entity.measureStart)
  const second = angleFrom(vertex, entity.measureEnd)
  const delta = turnBetween(first, second)
  return turnBetween(first, angleFrom(vertex, location)) <= delta
    ? {
        vertex,
        radius,
        startAngle: first,
        delta,
        startPoint: entity.measureStart,
        endPoint: entity.measureEnd,
      }
    : {
        vertex,
        radius,
        startAngle: second,
        delta: FULL_TURN - delta,
        startPoint: entity.measureEnd,
        endPoint: entity.measureStart,
      }
}

/** Type 2: lines 13-14 and 15-10; the arc (16) tells which of the 4 angles. */
const getTwoLineGeometry = (
  entity: DimensionEntity,
): AngularGeometry | null => {
  const lines = [
    [entity.measureStart, entity.measureEnd],
    [entity.angleVertex ?? { x: 0, y: 0 }, entity.start],
  ]
  const vertex = intersectLines(
    lines[0][0],
    lines[0][1],
    lines[1][0],
    lines[1][1],
  )
  const location = entity.arcPoint ?? entity.textMidpoint
  if (!vertex || distance(vertex, location) <= 1e-9) return null

  const locationAngle = angleFrom(vertex, location)
  const sides = lines.flatMap(([a, b]) => {
    const angle = Math.atan2(b.y - a.y, b.x - a.x)
    return [angle, angle + Math.PI].map((side) => {
      // The extension line begins at the end of the line on this side.
      const reach = (point: Point2D) =>
        (point.x - vertex.x) * Math.cos(side) +
        (point.y - vertex.y) * Math.sin(side)
      return { side, point: reach(a) > reach(b) ? a : b }
    })
  })
  const closest = (turn: (side: number) => number) =>
    sides.reduce((best, item) =>
      turn(item.side) < turn(best.side) ? item : best,
    )
  const before = closest((side) => turnBetween(side, locationAngle))
  const after = closest((side) => turnBetween(locationAngle, side))

  return {
    vertex,
    radius: distance(vertex, location),
    startAngle: before.side,
    delta: turnBetween(before.side, after.side),
    startPoint: before.point,
    endPoint: after.point,
  }
}

const getAngularGeometry = (entity: DimensionEntity): AngularGeometry | null =>
  entity.dimensionType === 5
    ? getThreePointGeometry(entity)
    : getTwoLineGeometry(entity)

/** Measures the points of the entity (angles in radians). */
const measureDimension = (entity: DimensionEntity): number => {
  const { x1, y1, x2, y2 } = getDimensionMeasurementPoints(entity)
  switch (entity.dimensionType) {
    case 0:
    case 1: {
      const direction = getLinearDirection(entity)
      return Math.abs(
        (x2 - x1) * Math.cos(direction) + (y2 - y1) * Math.sin(direction),
      )
    }
    case 2:
    case 5:
      return getAngularGeometry(entity)?.delta ?? Number.NaN
    case 3:
    case 4: {
      const points = getRadialPoints(entity)
      return Math.hypot(points.x2 - points.x1, points.y2 - points.y1)
    }
    case 6:
      return entity.ordinateType
        ? Math.abs(x1 - (entity.start?.x ?? 0))
        : Math.abs(y1 - (entity.start?.y ?? 0))
    default:
      return Number.NaN
  }
}

/**
 * Text of the measured value. The value stored by the CAD wins over the points,
 * which some writers leave incomplete.
 */
const computeDimensionMeasurement = (
  entity: DimensionEntity,
  dimStyle: DimStyleTable | undefined,
): string => {
  const stored = entity.measurement
  const measured =
    stored !== undefined && stored > 0 ? stored : measureDimension(entity)

  if (entity.dimensionType === 2 || entity.dimensionType === 5) {
    const degrees = formatDimensionValue(
      (measured * 180) / Math.PI,
      dimStyle?.dimAdec,
      ((dimStyle?.dimAzin ?? 0) & 2) !== 0,
    )
    return degrees ? `${degrees}°` : ''
  }

  // A negative factor only applies to dimensions in paper space.
  const factor = dimStyle?.dimLfac ?? 1
  const value = formatDimensionValue(
    measured * (factor > 0 ? factor : 1),
    dimStyle?.dimDec,
    ((dimStyle?.dimZin ?? 0) & 8) !== 0,
  )
  if (!value) return ''
  if (entity.dimensionType === 3) return `⌀${value}`
  if (entity.dimensionType === 4) return `R${value}`
  return value
}

/** Lines of the dimension text; `<>` stands for the measured value. */
const resolveDimensionText = (
  entity: DimensionEntity,
  dimStyle: DimStyleTable | undefined,
): string[] => {
  const typed = typeof entity.text === 'string' ? entity.text : ''
  // A single space is how the CAD hides the text.
  if (typed !== '' && typed.trim() === '') return []
  const measured = computeDimensionMeasurement(entity, dimStyle)
  const content = typed.trim()
    ? typed.trim().split('<>').join(measured)
    : measured
  return content ? mtextToPlainLines(content) : []
}

const expandBBoxForMarker = (
  bbox: Box2,
  x: number,
  y: number,
  size: number,
) => {
  bbox.expandByPoint({ x: x - size, y: y - size })
  bbox.expandByPoint({ x: x + size, y: y + size })
}

const appendDimensionText = (
  bbox: Box2,
  elements: string[],
  text: {
    x: number
    y: number
    height: number
    color: string
    lines: string[]
    rotation: number
  },
): void => {
  if (text.lines.length === 0) return
  const { x, y, height, color, lines, rotation } = text
  const result = textToSVG({
    x,
    y,
    height,
    lines,
    rotation,
    anchor: 'middle',
    vertical: 'middle',
  })
  bbox.expandByPoint(result.bbox.min)
  bbox.expandByPoint(result.bbox.max)
  elements.push(`<g fill="${color}">${result.element}</g>`)
}

const appendRadialArrow = (
  bbox: Box2,
  elements: string[],
  markers: string[],
  geometry: { x1: number; y1: number; x2: number; y2: number },
  style: { size: number; color: string; weight: string; prefix: string },
): void => {
  const { x1, y1, x2, y2 } = geometry
  const { size, color, weight, prefix } = style
  const markerId = `dim-${prefix}-arrow-${Date.now()}`
  markers.push(createArrowMarker(markerId, size, color, 'backward'))
  elements.push(
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${weight}" marker-end="url(#${markerId})" />`,
  )
  expandBBoxForMarker(bbox, x2, y2, size)
}

const appendDimensionMarkers = (
  markers: string[],
  size: number,
  color: string,
  prefix: string,
): [string, string] => {
  const markerId1 = `dim-${prefix}-start-${Date.now()}`
  const markerId2 = `dim-${prefix}-end-${Date.now()}`
  markers.push(
    createArrowMarker(markerId1, size, color, 'backward'),
    createArrowMarker(markerId2, size, color, 'forward'),
  )
  return [markerId1, markerId2]
}

/**
 * Convert DXF color number to SVG color string
 */
function colorNumberToSVG(colorNumber?: number): string {
  if (colorNumber === undefined || colorNumber < 0) {
    return 'currentColor'
  }

  // DXF color 0 is ByBlock, 256 is ByLayer, 7 is white/black (depends on bg)
  if (colorNumber === 0 || colorNumber === 256) {
    return 'currentColor'
  }
  // White (or black) in the CAD, whichever contrasts with the background.
  if (colorNumber === 7) {
    return 'rgb(0,0,0)'
  }

  // Get RGB from color table
  const rgb = colors[colorNumber]
  if (!rgb) {
    return 'currentColor'
  }

  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
}

const getScaledStrokeWidth = (
  baseWeight: number,
  viewport: DimensionViewport | undefined,
  options: ToSVGOptions | undefined,
): string => {
  if (!options?.strokeWidth) {
    return String(baseWeight)
  }

  const ratio = baseWeight / DEFAULT_DIMENSION_LINE_WEIGHT
  const value =
    Number.isFinite(options.strokeWidth.value) &&
    (options.strokeWidth.value ?? 0) > 0
      ? (options.strokeWidth.value as number)
      : DEFAULT_SCREEN_STROKE_WIDTH_PERCENT

  if (options.strokeWidth.mode === 'viewport') {
    if (!viewport) {
      return String(baseWeight)
    }

    const viewportMin = getViewportMin(viewport)
    if (!Number.isFinite(viewportMin) || viewportMin <= 0) {
      return String(baseWeight)
    }

    return String((viewportMin * value * ratio) / 100)
  }

  return `${value * ratio}%`
}

const normalizeDimensionLineWeight = (weight: number | undefined): number => {
  return Number.isFinite(weight) && (weight ?? 0) > 0
    ? (weight as number)
    : DEFAULT_DIMENSION_LINE_WEIGHT
}

/**
 * Get dimension colors and weights from DIMSTYLE with defaults
 */
function getDimensionColors(
  dimStyle: DimStyleTable | undefined,
  options: ToSVGOptions | undefined,
  viewport: DimensionViewport | undefined,
): {
  dimLineColor: string
  extLineColor: string
  textColor: string
  dimLineWeight: string
  extLineWeight: string
} {
  const dimLineWeight = normalizeDimensionLineWeight(dimStyle?.dimLwd)
  const extLineWeight = normalizeDimensionLineWeight(dimStyle?.dimLwe)

  return {
    dimLineColor: colorNumberToSVG(dimStyle?.dimClrd),
    extLineColor: colorNumberToSVG(dimStyle?.dimClre),
    textColor: colorNumberToSVG(dimStyle?.dimClrt),
    dimLineWeight: getScaledStrokeWidth(dimLineWeight, viewport, options),
    extLineWeight: getScaledStrokeWidth(extLineWeight, viewport, options),
  }
}

/**
 * Render DIMENSION entity to SVG with proper DIMSTYLE support
 */
export default function dimensionToSVG(
  entity: DimensionEntity,
  dimStyle?: DimStyleTable,
  options?: ToSVGOptions,
  viewport?: DimensionViewport,
): BoundsAndElement {
  // Dispatch to appropriate renderer based on dimension type
  switch (entity.dimensionType) {
    case 0: // Rotated, horizontal, or vertical
    case 1: // Aligned
      return renderLinearDimension(entity, dimStyle, options, viewport)
    case 2: // Angular
    case 5: // Angular 3-point
      return renderAngularDimension(entity, dimStyle, options, viewport)
    case 3: // Diameter
    case 4: // Radius
      return renderRadialDimension(entity, dimStyle, options, viewport)
    case 6: // Ordinate
      return renderOrdinateDimension(entity, dimStyle, options, viewport)
    default:
      // Fallback to simple line rendering
      return renderFallbackDimension(entity, dimStyle)
  }
}

/**
 * Create SVG marker definition for dimension arrows
 */
export function createArrowMarker(
  id: string,
  size: number,
  color: string,
  direction: 'forward' | 'backward' = 'forward',
): string {
  const arrowPath =
    direction === 'forward'
      ? `M 0 0 L ${size} ${size / 2} L 0 ${size} z`
      : `M ${size} 0 L 0 ${size / 2} L ${size} ${size} z`
  const refX = direction === 'forward' ? size : 0

  return `<marker id="${id}" markerWidth="${size}" markerHeight="${size}" refX="${refX}" refY="${size / 2}" orient="auto" markerUnits="userSpaceOnUse">
    <path d="${arrowPath}" fill="${color}" />
  </marker>`
}

/**
 * Render linear or aligned dimension: the line crosses the definition point
 * (group code 10) and the measured points are projected onto it.
 */
function renderLinearDimension(
  entity: DimensionEntity,
  dimStyle?: DimStyleTable,
  options?: ToSVGOptions,
  viewport?: DimensionViewport,
): BoundsAndElement {
  const {
    bbox,
    elements,
    markers,
    arrowSize,
    textHeight,
    extLineOffset,
    extLineExtension,
    dimLineColor,
    extLineColor,
    textColor,
    dimLineWeight,
    extLineWeight,
  } = createDimensionRenderState(dimStyle, options, viewport)
  const { x1, y1, x2, y2 } = getDimensionMeasurementPoints(entity)
  const direction = getLinearDirection(entity)
  const cos = Math.cos(direction)
  const sin = Math.sin(direction)
  const lineX = entity.start?.x ?? 0
  const lineY = entity.start?.y ?? 0

  const projectOnLine = (x: number, y: number): Point2D => {
    const along = (x - lineX) * cos + (y - lineY) * sin
    return { x: lineX + along * cos, y: lineY + along * sin }
  }

  const ends = [
    { x: x1, y: y1 },
    { x: x2, y: y2 },
  ].map((from) => ({ from, to: projectOnLine(from.x, from.y) }))

  for (const { from, to } of ends) {
    bbox.expandByPoint(from)
    expandBBoxForMarker(bbox, to.x, to.y, arrowSize)
    appendExtensionLine(bbox, elements, from, to, {
      offset: extLineOffset,
      extension: extLineExtension,
      color: extLineColor,
      weight: extLineWeight,
    })
  }

  // Drawn along the direction, so both arrows point outwards.
  const [start, end] = ends.map(({ to }) => to)
  const [markerId1, markerId2] = appendDimensionMarkers(
    markers,
    arrowSize,
    dimLineColor,
    'arrow',
  )
  elements.push(
    `<line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${dimLineColor}" stroke-width="${dimLineWeight}" marker-start="url(#${markerId1})" marker-end="url(#${markerId2})" />`,
  )

  appendDimensionText(bbox, elements, {
    ...getTextPosition(entity, {
      x: (start.x + end.x) / 2,
      y: (start.y + end.y) / 2,
    }),
    height: textHeight,
    color: textColor,
    lines: resolveDimensionText(entity, dimStyle),
    rotation: toReadableRotation(direction),
  })

  return finishDimensionRender(bbox, elements, markers)
}

/** Line from a measured point to the dimension line, and a little beyond it. */
function appendExtensionLine(
  bbox: Box2,
  elements: string[],
  from: Point2D,
  to: Point2D,
  style: { offset: number; extension: number; color: string; weight: string },
): void {
  const length = distance(from, to)
  if (length <= style.offset) return
  const ux = (to.x - from.x) / length
  const uy = (to.y - from.y) / length
  const start = { x: from.x + ux * style.offset, y: from.y + uy * style.offset }
  const end = { x: to.x + ux * style.extension, y: to.y + uy * style.extension }
  bbox.expandByPoint(start)
  bbox.expandByPoint(end)
  elements.push(
    `<line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${style.color}" stroke-width="${style.weight}" />`,
  )
}

/**
 * Render angular dimension, between two lines (type 2) or from 3 points (type 5).
 */
function renderAngularDimension(
  entity: DimensionEntity,
  dimStyle?: DimStyleTable,
  options?: ToSVGOptions,
  viewport?: DimensionViewport,
): BoundsAndElement {
  const geometry = getAngularGeometry(entity)
  if (!geometry) return renderFallbackDimension(entity, dimStyle)

  const {
    bbox,
    elements,
    markers,
    arrowSize,
    textHeight,
    extLineOffset,
    extLineExtension,
    dimLineColor,
    extLineColor,
    textColor,
    dimLineWeight,
    extLineWeight,
  } = createDimensionRenderState(dimStyle, options, viewport)
  const { vertex, startAngle, delta, radius } = geometry
  const pointAt = (angle: number): Point2D => ({
    x: vertex.x + radius * Math.cos(angle),
    y: vertex.y + radius * Math.sin(angle),
  })
  const start = pointAt(startAngle)
  const end = pointAt(startAngle + delta)
  const middle = pointAt(startAngle + delta / 2)

  for (const [from, to] of [
    [geometry.startPoint, start],
    [geometry.endPoint, end],
  ]) {
    bbox.expandByPoint({ x: from.x, y: from.y })
    expandBBoxForMarker(bbox, to.x, to.y, arrowSize)
    appendExtensionLine(bbox, elements, from, to, {
      offset: extLineOffset,
      extension: extLineExtension,
      color: extLineColor,
      weight: extLineWeight,
    })
  }
  bbox.expandByPoint(middle)

  const [markerId1, markerId2] = appendDimensionMarkers(
    markers,
    arrowSize,
    dimLineColor,
    'angular-arrow',
  )
  const largeArcFlag = delta > Math.PI ? 1 : 0
  elements.push(
    `<path d="M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x} ${end.y}" fill="none" stroke="${dimLineColor}" stroke-width="${dimLineWeight}" marker-start="url(#${markerId1})" marker-end="url(#${markerId2})" />`,
  )

  appendDimensionText(bbox, elements, {
    ...getTextPosition(entity, { x: middle.x, y: middle.y }),
    height: textHeight,
    color: textColor,
    lines: resolveDimensionText(entity, dimStyle),
    rotation: toReadableRotation(startAngle + delta / 2 - Math.PI / 2),
  })

  return finishDimensionRender(bbox, elements, markers)
}

/**
 * Render radius (center to arc) or diameter (between opposite points).
 */
function renderRadialDimension(
  entity: DimensionEntity,
  dimStyle?: DimStyleTable,
  options?: ToSVGOptions,
  viewport?: DimensionViewport,
): BoundsAndElement {
  const {
    bbox,
    elements,
    markers,
    arrowSize,
    textHeight,
    dimLineColor,
    textColor,
    dimLineWeight,
  } = createDimensionRenderState(dimStyle, options, viewport)
  const { x1, y1, x2, y2 } = getRadialPoints(entity)
  bbox.expandByPoint({ x: x1, y: y1 })
  bbox.expandByPoint({ x: x2, y: y2 })

  const len = Math.hypot(x2 - x1, y2 - y1)
  if (Number.isFinite(len) && len > 1e-6) {
    appendRadialArrow(
      bbox,
      elements,
      markers,
      { x1, y1, x2, y2 },
      {
        size: arrowSize,
        color: dimLineColor,
        weight: dimLineWeight,
        prefix: entity.dimensionType === 3 ? 'diameter' : 'radius',
      },
    )
  }

  appendDimensionText(bbox, elements, {
    ...getTextPosition(entity, { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }),
    height: textHeight,
    color: textColor,
    lines: resolveDimensionText(entity, dimStyle),
    rotation: toReadableRotation(Math.atan2(y2 - y1, x2 - x1)),
  })

  return finishDimensionRender(bbox, elements, markers)
}

/**
 * Render ordinate dimension: leader from the feature (13) to its end (14).
 */
function renderOrdinateDimension(
  entity: DimensionEntity,
  dimStyle?: DimStyleTable,
  options?: ToSVGOptions,
  viewport?: DimensionViewport,
): BoundsAndElement {
  const {
    bbox,
    elements,
    markers,
    textHeight,
    dimLineColor,
    textColor,
    dimLineWeight,
  } = createDimensionRenderState(dimStyle, options, viewport)
  const { x1, y1, x2, y2 } = getDimensionMeasurementPoints(entity)
  bbox.expandByPoint({ x: x1, y: y1 })
  bbox.expandByPoint({ x: x2, y: y2 })

  elements.push(
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${dimLineColor}" stroke-width="${dimLineWeight}" />`,
  )

  appendDimensionText(bbox, elements, {
    ...getTextPosition(entity, { x: x2, y: y2 }),
    height: textHeight,
    color: textColor,
    lines: resolveDimensionText(entity, dimStyle),
    // The text of an X ordinate runs along its vertical leader.
    rotation: entity.ordinateType ? 90 : 0,
  })

  return finishDimensionRender(bbox, elements, markers)
}

/**
 * Fallback rendering for unsupported dimension types: only the text.
 */
function renderFallbackDimension(
  entity: DimensionEntity,
  dimStyle?: DimStyleTable,
): BoundsAndElement {
  const bbox = new Box2()
  const elements: string[] = []
  if (entity.textMidpoint) {
    appendDimensionText(bbox, elements, {
      x: entity.textMidpoint.x ?? 0,
      y: entity.textMidpoint.y ?? 0,
      height: dimStyle?.dimTxt ?? 2.5,
      color: 'currentColor',
      lines: resolveDimensionText(entity, dimStyle),
      rotation: 0,
    })
  }
  return { bbox, element: `<g>${elements.join('')}</g>` }
}
