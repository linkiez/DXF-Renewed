import expect from 'expect'

import { parseString, toSVG } from '../../src'

type Tuple = [number, string | number]

const tuplesToDxf = (tuples: Tuple[]): string =>
  tuples.map(([code, value]) => `${code}\n${value}`).join('\n')

const section = (name: string, tuples: Tuple[]): Tuple[] => [
  [0, 'SECTION'],
  [2, name],
  ...tuples,
  [0, 'ENDSEC'],
]

const drawing = (entities: Tuple[], blocks: Tuple[] = []): string =>
  toSVG(
    parseString(
      tuplesToDxf([
        ...section('BLOCKS', blocks),
        ...section('ENTITIES', entities),
        [0, 'EOF'],
      ]),
    ),
  )

const point = (code: number, x: number, y: number): Tuple[] => [
  [code, x],
  [code + 10, y],
]

const dimension = (type: number, ...tuples: Tuple[]): Tuple[] => [
  [0, 'DIMENSION'],
  [8, '0'],
  [70, type],
  ...tuples,
]

const block = (
  name: string,
  base: [number, number],
  entities: Tuple[],
): Tuple[] => [
  [0, 'BLOCK'],
  [8, '0'],
  [2, name],
  ...point(10, ...base),
  ...entities,
  [0, 'ENDBLK'],
]

const texts = (svg: string): string[] =>
  [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map((match) => match[1])

/** Lines drawn, as [x1, y1, x2, y2]. */
const lines = (svg: string): { marked: boolean; at: number[] }[] =>
  [...svg.matchAll(/<line ([^>]*)>/g)].map(([, attributes]) => ({
    marked: attributes.includes('marker-start'),
    at: ['x1', 'y1', 'x2', 'y2'].map((name) =>
      Number(new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1]),
    ),
  }))

const expectClose = (actual: number[], expected: number[]): void => {
  expect(actual).toHaveLength(expected.length)
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 6))
}

describe('DIMENSION without the CAD drawing', () => {
  it('measures a vertical dimension along its own direction', () => {
    const svg = drawing(
      dimension(
        0,
        ...point(10, 50, 40),
        ...point(13, 0, 0),
        ...point(14, 30, 40),
        [50, 90],
      ),
    )

    expect(texts(svg)).toEqual(['40.00'])
  })

  it('draws a vertical dimension line through its definition point', () => {
    const svg = drawing(
      dimension(
        0,
        ...point(10, 50, 40),
        ...point(13, 0, 0),
        ...point(14, 30, 40),
        [50, 90],
      ),
    )
    const line = lines(svg).find(({ marked }) => marked)

    expectClose(line?.at ?? [], [50, 0, 50, 40])
  })

  it('draws an aligned dimension line parallel to the measured points', () => {
    const svg = drawing(
      dimension(
        1,
        ...point(10, 20, 40),
        ...point(13, 0, 0),
        ...point(14, 30, 30),
      ),
    )
    const line = lines(svg).find(({ marked }) => marked)

    // The line crosses (20, 40) with the 45 degree direction of the points.
    expectClose(line?.at ?? [], [-10, 10, 20, 40])
  })

  it('prefers the measurement stored by the CAD', () => {
    const svg = drawing(
      dimension(1, ...point(13, 0, 0), ...point(14, 30, 0), [42, 60]),
    )

    expect(texts(svg)).toEqual(['60.00'])
  })

  it('ignores a stored measurement that is not a value', () => {
    const svg = drawing(
      dimension(1, ...point(13, 0, 0), ...point(14, 30, 0), [42, -1]),
    )

    expect(texts(svg)).toEqual(['30.00'])
  })

  it('applies the factor, decimals and scale of the style', () => {
    const parsed = parseString(
      tuplesToDxf([
        ...section(
          'ENTITIES',
          dimension(1, [3, 'S'], ...point(13, 0, 0), ...point(14, 30.25, 0)),
        ),
        [0, 'EOF'],
      ]),
    )
    parsed.tables.dimStyles = {
      S: {
        name: 'S',
        dimLfac: 2,
        dimDec: 3,
        dimZin: 8,
        dimTxt: 3,
        dimScale: 10,
      },
    }
    const svg = toSVG(parsed)

    expect(texts(svg)).toEqual(['60.5'])
    expect(svg).toContain('font-size="30"')
  })

  it('measures radius from the center to the point on the arc', () => {
    const svg = drawing(
      dimension(4, ...point(10, 100, 100), ...point(15, 115, 100)),
    )

    expect(texts(svg)).toEqual(['R15.00'])
  })

  it('measures diameter between the two opposite points', () => {
    const svg = drawing(
      dimension(3, ...point(10, 85, 100), ...point(15, 115, 100)),
    )

    expect(texts(svg)).toEqual(['⌀30.00'])
  })

  it('does not add a symbol to a text typed by the user', () => {
    const svg = drawing(
      dimension(4, ...point(10, 0, 0), ...point(15, 15, 0), [1, 'see note']),
    )

    expect(texts(svg)).toEqual(['see note'])
  })

  it('measures the angle between two lines on the side of the arc', () => {
    const twoLines = (arc: [number, number]) =>
      drawing(
        dimension(
          2,
          ...point(13, 10, 0),
          ...point(14, 20, 0),
          ...point(15, 10, 10),
          ...point(10, 20, 20),
          ...point(16, ...arc),
        ),
      )

    expect(texts(twoLines([30, 5]))).toEqual(['45.00°'])
    expect(texts(twoLines([0, 30]))).toEqual(['135.00°'])
  })

  it('measures a 3-point angle on the side of the arc', () => {
    const threePoints = (arc: [number, number]) =>
      drawing(
        dimension(
          5,
          ...point(10, ...arc),
          ...point(13, 10, 0),
          ...point(14, 0, 10),
          ...point(15, 0, 0),
        ),
      )

    expect(texts(threePoints([5, 5]))).toEqual(['90.00°'])
    expect(texts(threePoints([-5, -5]))).toEqual(['270.00°'])
  })

  it('measures an ordinate along a single axis', () => {
    const ordinate = (type: number) =>
      drawing(
        dimension(
          type,
          ...point(10, 5, 5),
          ...point(13, 25, 45),
          ...point(14, 25, 60),
        ),
      )

    expect(texts(ordinate(6 + 64))).toEqual(['20.00'])
    expect(texts(ordinate(6))).toEqual(['40.00'])
  })

  it('separates the tolerance from the value', () => {
    const svg = drawing(
      dimension(1, ...point(13, 0, 0), ...point(14, 50, 0), [
        1,
        '\\A1;<>{\\H0.7x;\\S+0.01^ -0.02;}',
      ]),
    )

    expect(texts(svg)).toEqual(['50.00 +0.01/-0.02'])
  })
})

describe('DIMENSION with the CAD drawing', () => {
  const cadBlock = block(
    '*D1',
    [0, 0],
    [
      [0, 'LINE'],
      [8, '0'],
      [62, 0],
      ...point(10, 0, 5),
      ...point(11, 22, 5),
      [0, 'MTEXT'],
      [8, '0'],
      [62, 7],
      ...point(10, 11, 6),
      [40, 2],
      [71, 5],
      [1, '\\A1;22{\\S+0.1^-0.2;}'],
    ],
  )
  // Points that would measure another value.
  const cadDimension = dimension(
    0,
    [2, '*D1'],
    ...point(10, 0, 5),
    ...point(13, 0, 0),
    ...point(14, 70, 70),
  )

  it('shows the drawing instead of measuring again', () => {
    const svg = drawing(cadDimension, cadBlock)

    expect(texts(svg)).toEqual(['22 +0.1/-0.2'])
    expect(svg).toContain('M0,5L22,5')
    expect(svg).not.toContain('<marker')
  })

  it('paints the number with a visible color', () => {
    const svg = drawing(cadDimension, cadBlock)

    // White (color 7) is drawn black, and the text does not inherit fill="none".
    expect(svg).toMatch(/<g fill="rgb\(0, 0, 0\)" stroke="none"\s*>\s*<text/)
  })

  it('outlines the arrows, so a translucent fill does not hide them', () => {
    const arrow = block(
      '*D1',
      [0, 0],
      [
        [0, 'SOLID'],
        [8, '0'],
        [62, 1],
        ...point(10, 0, 5),
        ...point(11, 2, 5.5),
        ...point(12, 2, 4.5),
        ...point(13, 2, 4.5),
      ],
    )

    expect(drawing(cadDimension, arrow)).toContain(
      '<g fill="rgb(0, 0, 0)" stroke="rgb(0, 0, 0)">',
    )
  })

  it('centers the text on its insertion point', () => {
    expect(drawing(cadDimension, cadBlock)).toMatch(
      /<text x="11"[^>]*text-anchor="middle"/,
    )
  })

  it('moves the drawing with the block that contains the dimension', () => {
    const svg = drawing(
      [[0, 'INSERT'], [8, '0'], [2, 'PART'], ...point(10, 100, 200)],
      [...cadBlock, ...block('PART', [10, 0], cadDimension)],
    )

    // The line starts at 0 - 10 (base point) + 100 (insertion).
    expect(svg).toMatch(/viewBox="90 -20[5-9]/)
  })

  it('measures again when auto-scaling is requested', () => {
    const parsed = parseString(
      tuplesToDxf([
        ...section('BLOCKS', cadBlock),
        ...section('ENTITIES', cadDimension),
        [0, 'EOF'],
      ]),
    )

    expect(toSVG(parsed, { dimension: { autoScale: true } })).toContain(
      '<marker',
    )
  })
})

describe('TEXT and MTEXT', () => {
  it('rotates TEXT by degrees, counterclockwise', () => {
    const svg = drawing([
      [0, 'TEXT'],
      [8, '0'],
      ...point(10, 1, 2),
      [40, 3],
      [50, 90],
      [1, '%%c10%%d'],
    ])

    expect(svg).toContain('rotate(90 1 2)')
    expect(texts(svg)).toEqual(['⌀10°'])
  })

  it('keeps the MTEXT size when the file embeds its column data', () => {
    // AutoCAD 2018 repeats group codes with another meaning after code 101.
    const svg = drawing([
      [0, 'MTEXT'],
      [8, '0'],
      ...point(10, 1, 2),
      [40, 3],
      [71, 5],
      [1, '60.5'],
      [101, 'Embedded Object'],
      [70, 1],
      ...point(10, 9, 9),
      [40, 0],
      [71, 0],
    ])

    expect(svg).toMatch(/<text x="1"[^>]*font-size="3"[^>]*"middle"/)
  })

  it('splits MTEXT paragraphs into lines', () => {
    const svg = drawing([
      [0, 'MTEXT'],
      [8, '0'],
      ...point(10, 1, 2),
      [40, 3],
      [1, 'first\\Psecond'],
    ])

    expect(svg.match(/<tspan[^>]*>[^<]*<\/tspan>/g)).toHaveLength(2)
  })
})
