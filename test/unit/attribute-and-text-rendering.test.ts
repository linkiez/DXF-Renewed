import expect from 'expect'

import { parseString, toSVG } from '../../src'
import { mtextToPlainLines } from '../../src/util/toPlainText'

const dxf = (entities: Array<[number, string | number]>, blocks: Array<[number, string | number]> = []): string =>
  [
    [0, 'SECTION'],
    [2, 'BLOCKS'],
    ...blocks,
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'ENTITIES'],
    ...entities,
    [0, 'ENDSEC'],
    [0, 'EOF'],
  ]
    .map(([code, value]) => `${code}\n${value}`)
    .join('\n')

const attrib = (
  textCodes: Array<[number, string | number]>,
  attributeCodes: Array<[number, string | number]> = [[70, 0]],
): Array<[number, string | number]> => [
  [0, 'ATTRIB'],
  [8, '0'],
  [100, 'AcDbText'],
  [10, 5],
  [20, 7],
  [40, 2],
  ...textCodes,
  [100, 'AcDbAttribute'],
  [2, 'AUTHOR'],
  ...attributeCodes,
]

const draw = (text: string): string => toSVG(parseString(text))

describe('ATTRIB rendering', () => {
  it('draws the value of a visible attribute', () => {
    const svg = draw(dxf(attrib([[1, 'Part & 1']])))

    expect(svg).toContain('>Part &amp; 1</text>')
    expect(svg).toContain('x="5" y="7" font-size="2"')
    // Without a fill of its own the text would inherit fill="none".
    expect(svg).toMatch(/<g fill="rgb[^"]+" stroke="none"[^>]*><text/)
  })

  it('does not draw an invisible attribute', () => {
    expect(draw(dxf(attrib([[1, 'hidden']], [[70, 1]])))).not.toContain('hidden')
  })

  it('does not draw an attribute definition', () => {
    const definition = attrib([[1, 'default']]).map(([code, value]) =>
      value === 'ATTRIB' ? ([code, 'ATTDEF'] as [number, string]) : ([code, value] as [number, string | number]))

    expect(draw(dxf(definition))).not.toContain('default')
  })

  it('applies the rotation and the alignment point', () => {
    const svg = draw(
      dxf(attrib([[1, 'A'], [50, 90], [72, 1], [11, 20], [21, 30]], [[70, 0], [74, 2]])),
    )

    expect(svg).toContain('x="20"')
    expect(svg).toContain('text-anchor="middle"')
    expect(svg).toContain('rotate(90 20 30)')
  })

  it('draws the MTEXT of a multiline attribute', () => {
    const svg = draw(
      dxf(
        attrib(
          [[1, 'single']],
          [[70, 0], [100, 'AcDbMText'], [10, 1], [20, 2], [40, 3], [71, 1], [1, 'one\\Ptwo']],
        ),
      ),
    )

    expect(svg).toContain('>one</tspan>')
    expect(svg).toContain('>two</tspan>')
    expect(svg).not.toContain('single')
  })

  it('moves an attribute that lives in a block with the base point of the block', () => {
    const svg = draw(
      dxf(
        [[0, 'INSERT'], [2, 'B'], [8, '0'], [10, 0], [20, 0]],
        [
          [0, 'BLOCK'], [2, 'B'], [10, 1], [20, 2],
          ...attrib([[1, 'A']]),
          [0, 'ENDBLK'],
        ],
      ),
    )

    expect(svg).toContain('x="4" y="5"')
  })
})

describe('TEXT alignment', () => {
  const text = (codes: Array<[number, string | number]>): string =>
    draw(dxf([[0, 'TEXT'], [8, '0'], [10, 1], [20, 2], [40, 1], [1, 'A'], ...codes]))

  it('uses the first point when the text is left aligned', () => {
    expect(text([[72, 0], [11, 50], [21, 60]])).toContain('x="1" y="2"')
  })

  it('uses the second point and the anchor of a right aligned text', () => {
    const svg = text([[72, 2], [11, 50], [21, 60]])

    expect(svg).toContain('x="50" y="60"')
    expect(svg).toContain('text-anchor="end"')
  })

  it('keeps the first point of fitted texts', () => {
    expect(text([[72, 5], [11, 50], [21, 2]])).toContain('x="1" y="2"')
  })
})

describe('symbols of the GDT fonts in MTEXT', () => {
  it('turns the letters of the AIGDT font into their symbols', () => {
    expect(
      mtextToPlainLines(
        '\\fAIGDT|b0|i0;{\\H1.7500;n}\\fTahoma|b0|i0;{\\H1.7500;7}',
      ),
    ).toEqual(['⌀7'])
  })

  it('goes back to the previous font at the end of a group', () => {
    expect(mtextToPlainLines('{\\FAMGDT.shx;n}10 min')).toEqual(['⌀10 min'])
  })
})
