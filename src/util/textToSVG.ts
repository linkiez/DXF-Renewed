import { Box2 } from 'vecks'

import escapeXmlText from './escapeXmlText'

import type { BoundsAndElement } from '../types/svg'

/** Height of a capital letter relative to the SVG font size. */
const CAP_HEIGHT = 0.72
const LINE_HEIGHT = 1.4
const CHARACTER_WIDTH = 0.6

export interface TextLayout {
  x: number
  y: number
  height: number
  /** Counterclockwise, in degrees. */
  rotation: number
  lines: string[]
  anchor?: 'start' | 'middle' | 'end'
  /** Position of the insertion point; `baseline` is the default. */
  vertical?: 'top' | 'middle' | 'bottom' | 'baseline'
}

/** Distance from the insertion point down to the first baseline. */
const firstBaselineOffset = (
  vertical: TextLayout['vertical'],
  height: number,
  extraLines: number,
): number => {
  switch (vertical) {
    case 'top':
      return CAP_HEIGHT * height
    case 'middle':
      return (CAP_HEIGHT * height - extraLines) / 2
    case 'bottom':
      return -extraLines
    default:
      return 0
  }
}

/**
 * Draws a text in the Y-up coordinates of the drawing. The fill is inherited, so
 * the caller has to place it in a filled group.
 *
 * @param layout - Position, size and content
 * @returns The `<text>` element and its estimated bounds
 */
export default function textToSVG(layout: TextLayout): BoundsAndElement {
  const { x, y, height, rotation, lines, anchor = 'start', vertical } = layout
  const lineHeight = height * LINE_HEIGHT
  const extraLines = (lines.length - 1) * lineHeight
  const offset = firstBaselineOffset(vertical, height, extraLines)

  const width =
    Math.max(...lines.map((line) => line.length)) * height * CHARACTER_WIDTH
  const left = { start: 0, middle: -width / 2, end: -width }[anchor]
  const cos = Math.cos((rotation * Math.PI) / 180)
  const sin = Math.sin((rotation * Math.PI) / 180)
  const bbox = new Box2()
  for (const dx of [left, left + width]) {
    for (const dy of [height - offset, -offset - extraLines]) {
      bbox.expandByPoint({
        x: x + dx * cos - dy * sin,
        y: y + dx * sin + dy * cos,
      })
    }
  }

  const content =
    lines.length === 1
      ? escapeXmlText(lines[0])
      : lines
          .map(
            (line, i) =>
              `<tspan x="${x}" y="${y + offset + i * lineHeight}">${escapeXmlText(line)}</tspan>`,
          )
          .join('')
  const anchorAttribute = anchor === 'start' ? '' : ` text-anchor="${anchor}"`
  return {
    bbox,
    element: `<text x="${x}" y="${y + offset}" font-size="${height}" stroke="none"${anchorAttribute} transform="rotate(${rotation} ${x} ${y}) scale(1,-1) translate(0 ${-2 * y})">${content}</text>`,
  }
}
