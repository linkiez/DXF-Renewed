import expect from 'expect'

import parseString from '../../src/parseString'
import toSVG from '../../src/toSVG'

const table = (name: string, ...entries: Array<Array<string | number>>) => [
  0, 'TABLE', 2, name, ...entries.flat(), 0, 'ENDTAB',
]

const linetype = (name: string, ...lengths: number[]) => [
  0, 'LTYPE', 2, name, 70, 0, 72, 65, 73, lengths.length,
  40, lengths.reduce((sum, length) => sum + Math.abs(length), 0),
  ...lengths.flatMap((length) => [49, length, 74, 0]),
]

const layer = (name: string, linetypeName: string) => [
  0, 'LAYER', 2, name, 70, 0, 62, 7, 6, linetypeName,
]

const drawing = (
  entities: Array<string | number>,
  { ltscale = 1, blocks = [] as Array<string | number> } = {},
) =>
  parseString(
    [
      0, 'SECTION', 2, 'HEADER', 9, '$LTSCALE', 40, ltscale, 0, 'ENDSEC',
      0, 'SECTION', 2, 'TABLES',
      ...table(
        'LTYPE',
        linetype('Continuous'),
        linetype('DASHED', 6, -4),
        linetype('CENTER', 6, -2, 0, -2),
      ),
      ...table('LAYER', layer('0', 'Continuous'), layer('HIDDEN', 'DASHED')),
      0, 'ENDSEC',
      0, 'SECTION', 2, 'BLOCKS', ...blocks, 0, 'ENDSEC',
      0, 'SECTION', 2, 'ENTITIES', ...entities, 0, 'ENDSEC', 0, 'EOF',
    ].join('\n'),
  )

const line = (length: number, ...extra: Array<string | number>) => [
  0, 'LINE', 8, '0', ...extra, 10, 0, 20, 0, 11, length, 21, 0,
]

/** Start and end of each stroke of the paths of the drawing. */
const strokes = (svg: string): number[][] =>
  [...svg.matchAll(/ d="([^"]*)"/g)].flatMap(([, d]) =>
    d
      .split('M')
      .slice(1)
      .map((stroke) => {
        const points = stroke.split('L').map((p) => p.split(',').map(Number))
        return [...points[0], ...points[points.length - 1]]
      }),
  )

const lengths = (svg: string) =>
  strokes(svg).map(([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1))

describe('Linetypes', () => {
  it('parses the global linetype scale', () => {
    expect(drawing(line(10), { ltscale: 0.5 }).header?.ltScale).toEqual(0.5)
  })

  it('draws a dashed line starting and ending with a dash', () => {
    expect(strokes(toSVG(drawing(line(26, 6, 'DASHED'))))).toEqual([
      [0, 0, 6, 0],
      [10, 0, 16, 0],
      [20, 0, 26, 0],
    ])
  })

  it('shares the remainder between the first and the last dash', () => {
    expect(strokes(toSVG(drawing(line(28, 6, 'DASHED'))))).toEqual([
      [0, 0, 7, 0],
      [11, 0, 17, 0],
      [21, 0, 28, 0],
    ])
  })

  it('draws the dots of the pattern', () => {
    expect(strokes(toSVG(drawing(line(16, 6, 'CENTER'))))).toEqual([
      [0, 0, 6, 0],
      [8, 0, 8, 0],
      [10, 0, 16, 0],
    ])
  })

  it('uses the linetype of the layer', () => {
    for (const byLayer of [[], [6, 'ByLayer']]) {
      const parsed = drawing([
        0, 'LINE', 8, 'HIDDEN', ...byLayer, 10, 0, 20, 0, 11, 26, 21, 0,
      ])
      expect(strokes(toSVG(parsed))).toHaveLength(3)
    }
  })

  it('multiplies the global scale by the scale of the entity', () => {
    const parsed = drawing(line(52, 6, 'DASHED', 48, 4), { ltscale: 0.5 })
    expect(lengths(toSVG(parsed))).toEqual([12, 12, 12])
  })

  it('keeps solid a continuous line and one shorter than the pattern', () => {
    for (const entity of [
      line(26),
      line(26, 6, 'Continuous'),
      line(26, 6, 'UNKNOWN'),
      line(9, 6, 'DASHED'),
    ]) {
      expect(strokes(toSVG(drawing(entity)))).toHaveLength(1)
    }
  })

  it('keeps solid a line whose dashes are too small to be seen', () => {
    const parsed = drawing(line(100000, 6, 'DASHED'))
    expect(strokes(toSVG(parsed))).toEqual([[0, 0, 100000, 0]])
  })

  it('starts the pattern again at each vertex of a polyline', () => {
    const square = (flags: number) => [
      0, 'LWPOLYLINE', 8, '0', 6, 'DASHED', 90, 4, 70, flags,
      10, 0, 20, 0, 10, 26, 20, 0, 10, 26, 20, 26, 10, 0, 20, 26,
    ]
    const perSide = strokes(toSVG(drawing(square(1))))
    expect(perSide).toHaveLength(12)
    expect(perSide.slice(0, 4)).toEqual([
      [0, 0, 6, 0],
      [10, 0, 16, 0],
      [20, 0, 26, 0],
      [26, 0, 26, 6],
    ])
    // Flag 128: the pattern goes around the vertices, 10 times in 104 units.
    expect(strokes(toSVG(drawing(square(129))))).toHaveLength(10)
  })

  it('fits a whole number of patterns in a circle', () => {
    const parsed = drawing([
      0, 'CIRCLE', 8, '0', 6, 'DASHED', 10, 50, 20, 50, 40, 10,
    ])
    const svg = toSVG(parsed)
    expect(svg).not.toContain('<circle')
    expect(strokes(svg)).toHaveLength(6)
  })

  it('dashes arcs, ellipses and mirrored polylines in place', () => {
    const arc = strokes(
      toSVG(
        drawing([
          0, 'ARC', 8, '0', 6, 'DASHED', 10, 0, 20, 0, 40, 20, 50, 0, 51, 180,
        ]),
      ),
    )
    expect(arc.length).toBeGreaterThan(4)
    expect(arc[0].slice(0, 2)).toEqual([20, 0])
    expect(arc[arc.length - 1][2]).toBeCloseTo(-20)

    const mirrored = strokes(
      toSVG(
        drawing([
          0, 'LWPOLYLINE', 8, '0', 6, 'DASHED', 90, 2, 70, 0, 230, -1,
          10, 0, 20, 0, 10, 26, 20, 0,
        ]),
      ),
    )
    expect(mirrored[2]).toEqual([-20, 0, -26, 0])
  })

  it('keeps the linetype of the block entities inserted in another layer', () => {
    const blocks = [
      0, 'BLOCK', 8, '0', 2, 'PART', 70, 0, 10, 0, 20, 0, 30, 0, 3, 'PART',
      0, 'LINE', 8, 'HIDDEN', 10, 0, 20, 0, 11, 13, 21, 0,
      0, 'LINE', 8, '0', 6, 'ByBlock', 10, 0, 20, 5, 11, 13, 21, 5,
      0, 'LINE', 8, '0', 10, 0, 20, 9, 11, 13, 21, 9,
      0, 'ENDBLK',
    ]
    const insert = (...extra: Array<string | number>) => [
      0, 'INSERT', 8, '0', ...extra, 2, 'PART', 10, 100, 20, 0, 41, 2, 42, 2,
    ]
    const plain = strokes(toSVG(drawing(insert(), { blocks })))
    // The dashes keep their size in a scaled block.
    expect(plain.slice(0, 3)).toEqual([
      [100, 0, 106, 0],
      [110, 0, 116, 0],
      [120, 0, 126, 0],
    ])
    expect(plain).toHaveLength(5)
    const dashed = drawing(insert(6, 'DASHED'), { blocks })
    expect(strokes(toSVG(dashed))).toHaveLength(7)
  })
})
