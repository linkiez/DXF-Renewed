import expect from 'expect'
import fs from 'node:fs'
import parseString from '../../src/parseString'
import toPolylines from '../../src/toPolylines'
import toSVG from '../../src/toSVG'
describe('MLEADER', () => {
  it('parses MLEADER entity and renders its text', async () => {
    const dxfContent = `0
SECTION
2
ENTITIES
0
MLEADER
5
MLD1
8
0
100
AcDbEntity
100
AcDbMLeader
2
MLEADER_STYLE
90
1
1
LEADER_TEXT
10
10
20
20
30
0
40
2
0
ENDSEC
0
EOF`
    const parsed = parseString(dxfContent)
    expect(parsed.entities).toHaveLength(1)
    const entity = parsed.entities[0]
    expect(entity.type).toEqual('MLEADER')
    expect(entity.handle).toEqual('MLD1')
    expect(entity.layer).toEqual('0')
    // Minimal payload
    expect(entity.styleName).toEqual('MLEADER_STYLE')
    expect(entity.text).toEqual('LEADER_TEXT')
    expect(entity.insertionPoint).toEqual({ x: 10, y: 20, z: 0 })
    expect(entity.textHeight).toEqual(2)
    const polylinesResult = toPolylines(parsed)
    expect(polylinesResult.polylines).toHaveLength(1)
    expect(polylinesResult.polylines[0].vertices).toEqual([])
    const svg = toSVG(parsed)
    expect(svg).toContain('<text')
    expect(svg).toContain('LEADER_TEXT')
    expect(svg).not.toContain('not supported in SVG rendering')
  })

  // Made with ezdxf: tip at (0, 0), landing from (20, 18.75) to (28, 18.75).
  const parsed = parseString(
    fs.readFileSync(
      new URL('../resources/multileader.dxf', import.meta.url),
      'utf-8',
    ),
  )

  it('parses the leader lines and the text of a MULTILEADER', () => {
    expect(parsed.entities).toHaveLength(1)
    expect(parsed.entities[0]).toMatchObject({
      type: 'MLEADER',
      layer: '0',
      text: 'WELD\\PBOTH SIDES',
      insertionPoint: { x: 30, y: 20, z: 0 },
      textHeight: 2.5,
      arrowSize: 3,
      leaderLines: [
        [
          { x: 0, y: 0, z: 0 },
          { x: 20, y: 18.75, z: 0 },
          { x: 28, y: 18.75, z: 0 },
        ],
      ],
    })
  })

  it('draws the arrowhead, the leader line and the text', () => {
    const svg = toSVG(parsed)
    expect(svg).toContain('>WELD</tspan>')
    expect(svg).toContain('>BOTH SIDES</tspan>')
    // The group fills the arrowhead and the text, never the line.
    expect(svg).toMatch(/<g fill="rgb[^"]*" stroke="rgb[^"]*"[^>]*><path/)

    const [line, arrow] = [...svg.matchAll(/<path d="([^"]*)"([^>]*)>/g)]
    expect(line[2]).toContain('fill="none"')
    // The line starts at the base of the arrowhead, 3 units from the tip.
    const [start, ...rest] = line[1].slice(1).split(/[ML]/)
    const [x, y] = start.split(',').map(Number)
    expect(Math.hypot(x, y)).toBeCloseTo(3)
    // Each segment is a stroke of its own, so the bend is never filled.
    expect(rest).toEqual(['20,18.75', '20,18.75', '28,18.75'])
    expect(arrow[1]).toMatch(/^M0,0L.*Z$/)
  })

  it('moves with the block that contains it', () => {
    const svg = toSVG({
      ...parsed,
      blocks: [
        { name: 'NOTE', x: 20, y: 18.75, z: 0, entities: parsed.entities },
      ] as never,
      entities: [
        { type: 'INSERT', block: 'NOTE', layer: '0', x: 5, y: 5 },
      ] as never,
    })
    expect(svg).toContain('L0,0M0,0L8,0"')
    expect(svg).toContain('x="10" y="3.05"')
    expect(parsed.entities[0]).toMatchObject({ insertionPoint: { x: 30 } })
  })

  it('draws only the text when the leader is invisible', () => {
    const entity = { ...parsed.entities[0], leaderLines: [] } as never
    const svg = toSVG({ ...parsed, entities: [entity] })
    expect(svg).toContain('WELD')
    expect(svg).not.toContain('<path')
  })
})
