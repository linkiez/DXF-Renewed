import expect from 'expect'
import { buildEvenOddPath, parseString, toSVG } from '../../src'

describe('toSVG (closed polylines)', () => {
  it('renders closed LWPOLYLINE with a closed svg path and optional fill', async () => {
    const dxf = `0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
1
0
LAYER
2
0
70
0
62
3
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
0
90
4
70
1
10
0
20
0
10
20
20
0
10
20
20
10
10
0
20
10
0
ENDSEC
0
EOF
`

    const parsed = parseString(dxf)
    const svg = toSVG(parsed, { closedPolylineFill: '#8b5cf6' })

    expect(svg).toContain(
      '<path d="M0,0L20,0L20,10L0,10Z" fill-rule="evenodd" />',
    )
    expect(svg).toContain('fill="#8b5cf6"')
    expect(svg).toContain('fill-rule="evenodd"')
    expect(svg).toContain('stroke="rgb(0, 255, 0)"')
  })

  it('renders closed POLYLINE with a closed svg path and optional fill', async () => {
    const dxf = `0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
1
0
LAYER
2
0
70
0
62
5
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
0
POLYLINE
8
0
70
1
0
VERTEX
10
0
20
0
30
0
0
VERTEX
10
12
20
0
30
0
0
VERTEX
10
12
20
6
30
0
0
VERTEX
10
0
20
6
30
0
0
SEQEND
0
ENDSEC
0
EOF
`

    const parsed = parseString(dxf)
    const svg = toSVG(parsed, { closedPolylineFill: '#f59e0b' })

    expect(svg).toContain(
      '<path d="M0,0L12,0L12,6L0,6Z" fill-rule="evenodd" />',
    )
    expect(svg).toContain('fill="#f59e0b"')
    expect(svg).toContain('fill-rule="evenodd"')
    expect(svg).toContain('stroke="rgb(0, 0, 255)"')
  })

  it('fills closed polylines with entity color when the fill toggle is enabled', async () => {
    const dxf = `0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
1
0
LAYER
2
0
70
0
62
3
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
0
90
4
70
1
10
0
20
0
10
20
20
0
10
20
20
10
10
0
20
10
0
ENDSEC
0
EOF
`

    const parsed = parseString(dxf)
    const svg = toSVG(parsed, { fillClosedPolylines: true })

    expect(svg).toContain(
      '<path d="M0,0L20,0L20,10L0,10Z" fill-rule="evenodd" />',
    )
    expect(svg).toContain('fill="rgb(0, 255, 0)"')
    expect(svg).toContain('stroke="rgb(0, 255, 0)"')
  })

  it('applies closedPolylineStroke only to closed POLYLINE/LWPOLYLINE entities', async () => {
    const dxf = `0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
1
0
LAYER
2
0
70
0
62
3
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
0
90
4
70
1
10
0
20
0
10
20
20
0
10
20
20
10
10
0
20
10
0
LINE
8
0
10
30
20
0
11
40
21
0
0
ENDSEC
0
EOF
`

    const parsed = parseString(dxf)
    const svg = toSVG(parsed, { closedPolylineStroke: '#ef4444' })

    expect(svg).toContain('stroke="#ef4444"')
    expect(svg).toContain('stroke="rgb(0, 255, 0)"')
  })

  it('rotates fill colors across multiple closed polygons when an array is provided', async () => {
    const dxf = `0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
1
0
LAYER
2
0
70
0
62
3
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
0
90
4
70
1
10
0
20
0
10
10
20
0
10
10
20
10
10
0
20
10
0
LWPOLYLINE
8
0
90
4
70
1
10
20
20
0
10
30
20
0
10
30
20
10
10
20
20
10
0
LWPOLYLINE
8
0
90
4
70
1
10
40
20
0
10
50
20
0
10
50
20
10
10
40
20
10
0
LWPOLYLINE
8
0
90
4
70
1
10
60
20
0
10
70
20
0
10
70
20
10
10
60
20
10
0
ENDSEC
0
EOF
`

    const parsed = parseString(dxf)
    const svg = toSVG(parsed, {
      closedPolylineFill: ['#ff0000', '#00ff00', '#0000ff'],
    })

    const fillMatches = [...svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map(
      (match) => match[1],
    )

    expect(fillMatches).toEqual(['#ff0000', '#00ff00', '#0000ff', '#ff0000'])
  })

  it('fills closed loops composed of multiple open LINE entities', async () => {
    const dxf = `0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
1
0
LAYER
2
0
70
0
62
3
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
8
0
10
0
20
0
11
20
21
0
0
LINE
8
0
10
20
20
0
11
20
21
10
0
LINE
8
0
10
20
20
10
11
0
21
10
0
LINE
8
0
10
0
20
10
11
0
21
0
0
ENDSEC
0
EOF
`

    const parsed = parseString(dxf)
    const svg = toSVG(parsed, { fillClosedPolylines: true })

    expect(svg).toContain(
      '<path d="M0,0L20,0L20,10L0,10Z" fill-rule="evenodd" />',
    )
    expect(svg).toContain('fill="rgb(0, 255, 0)"')
  })

  it('fills a region whose LINE entities are out of order and leaves its inner loop as a hole', async () => {
    const line = (x1: number, y1: number, x2: number, y2: number): string =>
      ['0', 'LINE', '8', '0', '10', x1, '20', y1, '11', x2, '21', y2].join('\n')
    // Outer 100x100 square and inner 20..80 square, sides interleaved and with mixed directions.
    const entities = [
      line(0, 0, 100, 0),
      line(20, 20, 80, 20),
      line(0, 100, 0, 0),
      line(80, 80, 80, 20),
      line(100, 100, 100, 0),
      line(80, 80, 20, 80),
      line(100, 100, 0, 100),
      line(20, 80, 20, 20),
    ].join('\n')
    const dxf = `0\nSECTION\n2\nENTITIES\n${entities}\n0\nENDSEC\n0\nEOF\n`

    const svg = toSVG(parseString(dxf), { closedPolylineFill: '#99f6e4' })

    expect(svg.match(/stroke="none"/g)).toHaveLength(1)
    expect(svg).toContain(
      '<g fill="#99f6e4" stroke="none"><path d="M0,0L100,0L100,100L0,100Z M20,20L80,20L80,80L20,80Z" fill-rule="evenodd" /></g>',
    )
  })

  it('leaves a CIRCLE inside a region of LINE and ARC entities as a hole', async () => {
    const line = (x1: number, y1: number, x2: number, y2: number): string =>
      ['0', 'LINE', '8', '0', '10', x1, '20', y1, '11', x2, '21', y2].join('\n')
    const circle = ['0', 'CIRCLE', '8', '0', '10', 10, '20', 90, '40', 4].join(
      '\n',
    )
    const entities = [
      line(0, 0, 100, 0),
      circle,
      line(100, 0, 100, 100),
      line(100, 100, 0, 100),
      line(0, 100, 0, 0),
    ].join('\n')
    const dxf = `0\nSECTION\n2\nENTITIES\n${entities}\n0\nENDSEC\n0\nEOF\n`

    const svg = toSVG(parseString(dxf), { closedPolylineFill: '#99f6e4' })

    const overlay = svg.match(
      /<g fill="#99f6e4" stroke="none"><path d="([^"]+)" fill-rule="evenodd" \/><\/g>/,
    )
    expect(overlay).not.toBeNull()
    expect(overlay![1].split(' M')).toHaveLength(2)
    expect(overlay![1]).toMatch(/^M0,0L100,0L100,100L0,100Z M14,90/)
  })

  describe('holes in filled regions', () => {
    const entitiesDxf = (entities: string[]): string =>
      `0\nSECTION\n2\nENTITIES\n${entities.join('\n')}\n0\nENDSEC\n0\nEOF\n`
    const lwpolyline = (points: number[][], closed: boolean, layer = '0') =>
      [
        '0',
        'LWPOLYLINE',
        '8',
        layer,
        '90',
        points.length,
        '70',
        closed ? 1 : 0,
        ...points.flatMap(([x, y]) => ['10', x, '20', y]),
      ].join('\n')
    const circle = (x: number, y: number, r: number, layer = '0') =>
      ['0', 'CIRCLE', '8', layer, '10', x, '20', y, '40', r].join('\n')
    const line = (a: number[], b: number[], layer = '0') =>
      [
        '0',
        'LINE',
        '8',
        layer,
        '10',
        a[0],
        '20',
        a[1],
        '11',
        b[0],
        '21',
        b[1],
      ].join('\n')
    const square = (min: number, max: number): number[][] => [
      [min, min],
      [max, min],
      [max, max],
      [min, max],
    ]
    /** Rings of each filled region, in order. */
    const filledRegions = (entities: string[]): string[][] => {
      const svg = toSVG(parseString(entitiesDxf(entities)), {
        closedPolylineFill: '#99f6e4',
      })
      return [...svg.matchAll(/<g[^>]*fill="#99f6e4"[^>]*>(.*?)<\/g>/g)].map(
        ([, inner]) => (/ d="([^"]+)"/.exec(inner)?.[1] ?? '').split(' M'),
      )
    }

    it('leaves a CIRCLE inside a closed LWPOLYLINE plate empty', () => {
      const regions = filledRegions([
        lwpolyline(square(0, 100), true),
        circle(50, 50, 10),
      ])

      expect(regions).toHaveLength(1)
      expect(regions[0]).toHaveLength(2)
      expect(regions[0][0]).toBe('M0,0L100,0L100,100L0,100Z')
    })

    it('leaves a closed LWPOLYLINE inside a closed LWPOLYLINE plate empty', () => {
      const regions = filledRegions([
        lwpolyline(square(0, 100), true),
        lwpolyline(square(40, 60), true),
      ])

      expect(regions).toEqual([
        ['M0,0L100,0L100,100L0,100Z', '40,40L60,40L60,60L40,60Z'],
      ])
    })

    it('fills an island inside a hole again', () => {
      const regions = filledRegions([
        lwpolyline(square(0, 100), true),
        lwpolyline(square(20, 80), true),
        lwpolyline(square(40, 60), true),
      ])

      expect(regions.map((rings) => rings.length)).toEqual([2, 1])
    })

    it('leaves a hole drawn on another layer empty', () => {
      const regions = filledRegions([
        line([0, 0], [100, 0]),
        line([100, 0], [100, 100]),
        line([100, 100], [0, 100]),
        line([0, 100], [0, 0]),
        circle(50, 50, 10, 'FUROS'),
      ])

      expect(regions).toHaveLength(1)
      expect(regions[0]).toHaveLength(2)
    })

    it('closes a contour whose ends miss each other by less than 0.05 per 1000 units of drawing', () => {
      const regions = filledRegions([
        line([0, 0], [100, 0]),
        line([100, 0], [100, 100]),
        line([100, 100], [0, 100]),
        line([0, 100], [0, 0.005]),
        circle(50, 50, 10),
      ])

      expect(regions).toHaveLength(1)
      expect(regions[0]).toHaveLength(2)
    })

    it('fills an open LWPOLYLINE that ends where it starts', () => {
      const regions = filledRegions([
        lwpolyline([...square(0, 100), [0, 0]], false),
      ])

      expect(regions).toHaveLength(1)
    })

    it('does not fill the closed polyline element itself, only its region', () => {
      const svg = toSVG(
        parseString(entitiesDxf([lwpolyline(square(0, 100), true)])),
        { closedPolylineFill: '#99f6e4' },
      )

      expect(svg.match(/fill="#99f6e4"/g)).toHaveLength(1)
      expect(svg).toContain('<g fill="#99f6e4" stroke="none">')
    })
  })

  it('orders nested contour rings for evenodd fill', async () => {
    const outer = [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
      [0, 0],
    ] as Array<[number, number]>

    const hole = [
      [20, 20],
      [80, 20],
      [80, 80],
      [20, 80],
      [20, 20],
    ] as Array<[number, number]>

    const inner = [
      [40, 40],
      [60, 40],
      [60, 60],
      [40, 60],
      [40, 40],
    ] as Array<[number, number]>

    const path = buildEvenOddPath([outer, hole, inner])

    expect(path).toBe(
      'M0,0L100,0L100,100L0,100Z M20,20L80,20L80,80L20,80Z M40,40L60,40L60,60L40,60Z',
    )
  })
})
