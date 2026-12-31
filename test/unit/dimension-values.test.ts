import expect from 'expect'
import fs from 'node:fs'

import { denormalise, parseString, toPolylines, toSVG } from '../../src'
import type { ParsedDXF } from '../../src'
import { getResourcePath } from './test-helpers.ts'

interface ExpectedDimension {
  type: number
  /** Value measured by the CAD (group code 42), angles in degrees. */
  measurement: number
  /** Text drawn by the CAD, without MTEXT formatting codes. */
  label: string
}

const read = (name: string): string =>
  fs.readFileSync(getResourcePath(import.meta.url, name), 'utf-8')

const EXPECTED = JSON.parse(read('dimension-measurements.json')) as Record<
  string,
  Record<string, ExpectedDimension>
>

const unescapeXml = (text: string): string =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

/** Shows full precision, so a comparison is not about rounding. */
const showFourDecimals = (parsed: ParsedDXF): void => {
  for (const style of Object.values(parsed.tables.dimStyles ?? {})) {
    style.dimDec = 4
    style.dimAdec = 4
    style.dimZin = 0
  }
}

/** Texts drawn for each DIMENSION, by entity handle. */
const dimensionTexts = (svg: string): Record<string, string[]> =>
  Object.fromEntries(
    svg
      .split('data-handle="')
      .slice(1)
      .filter((part) => part.includes('data-type="DIMENSION"'))
      .map((part) => [
        part.slice(0, part.indexOf('"')),
        [...part.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map((match) =>
          unescapeXml(match[1]),
        ),
      ]),
  )

const render = (parsed: ParsedDXF): Record<string, string[]> =>
  dimensionTexts(toSVG(parsed, { includeHandles: true } as object))

const editDimensions = (
  parsed: ParsedDXF,
  edit: (dimension: Record<string, unknown>) => void,
): ParsedDXF => {
  const entities = [
    ...parsed.entities,
    ...parsed.blocks.flatMap((block) => block.entities ?? []),
  ]
  for (const entity of entities) {
    if (entity.type === 'DIMENSION') {
      edit(entity as unknown as Record<string, unknown>)
    }
  }
  return parsed
}

const numberIn = (text: string): number =>
  Number.parseFloat(text.replace(/^[^\d.-]+/, ''))

describe('DIMENSION values', () => {
  for (const [file, dimensions] of Object.entries(EXPECTED)) {
    const handles = Object.keys(dimensions)

    it(`${file}: shows the text drawn by the CAD`, () => {
      const texts = render(parseString(read(file)))

      expect(handles.map((handle) => texts[handle])).toEqual(
        handles.map((handle) => [dimensions[handle].label]),
      )
    })

    it(`${file}: shows the stored measurement without the CAD drawing`, () => {
      const parsed = editDimensions(parseString(read(file)), (dimension) => {
        delete dimension.block
        // Points that lead to another value: only the stored one is right.
        dimension.measureStart = { x: 0, y: 0, z: 0 }
        dimension.measureEnd = { x: 123456, y: 654321, z: 0 }
      })
      showFourDecimals(parsed)
      const texts = render(parsed)

      for (const handle of handles) {
        const shown = numberIn(texts[handle][0])
        expect(Math.abs(shown - dimensions[handle].measurement)).toBeLessThan(
          0.001,
        )
      }
    })

    it(`${file}: measures the points without drawing and stored value`, () => {
      const parsed = editDimensions(parseString(read(file)), (dimension) => {
        delete dimension.block
        delete dimension.measurement
      })
      showFourDecimals(parsed)
      const texts = render(parsed)

      for (const handle of handles) {
        const shown = numberIn(texts[handle][0])
        expect(Math.abs(shown - dimensions[handle].measurement)).toBeLessThan(
          0.001,
        )
      }
    })
  }

  it('does not add the CAD drawing to the geometry used for cutting', () => {
    const parsed = parseString(read('alu-profile.dxf'))
    const dimensions = denormalise(parsed).filter(
      (entity) => entity.type === 'DIMENSION',
    )
    const withoutDimensions = {
      ...parsed,
      entities: parsed.entities.filter((entity) => entity.type !== 'DIMENSION'),
    }
    const withVertices = (drawing: ParsedDXF) =>
      toPolylines(drawing).polylines.filter(({ vertices }) => vertices.length)

    expect(dimensions).toHaveLength(7)
    expect(withVertices(parsed)).toHaveLength(
      withVertices(withoutDimensions).length,
    )
  })
})
