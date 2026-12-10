import expect from 'expect'
import findClosedLoops from '../../src/util/findClosedLoops'

type Segment = Array<[number, number]>

describe('findClosedLoops', () => {
  it('joins segments that are neither consecutive nor in the same direction', () => {
    const segments: Segment[] = [
      [
        [0, 0],
        [20, 0],
      ],
      // Belongs to another loop, listed in between.
      [
        [100, 100],
        [110, 100],
      ],
      [
        [0, 10],
        [0, 0],
      ],
      [
        [20, 10],
        [20, 0],
      ],
      [
        [20, 10],
        [0, 10],
      ],
      [
        [110, 100],
        [105, 110],
      ],
      [
        [105, 110],
        [100, 100],
      ],
    ]

    expect(findClosedLoops(segments)).toEqual([
      [
        [0, 0],
        [20, 0],
        [20, 10],
        [0, 10],
        [0, 0],
      ],
      [
        [100, 100],
        [110, 100],
        [105, 110],
        [100, 100],
      ],
    ])
  })

  it('keeps the intermediate points of curved segments', () => {
    const segments: Segment[] = [
      [
        [0, 0],
        [10, 0],
      ],
      [
        [0, 0],
        [3, 4],
        [7, 4],
        [10, 0],
      ],
    ]

    expect(findClosedLoops(segments)).toEqual([
      [
        [0, 0],
        [10, 0],
        [7, 4],
        [3, 4],
        [0, 0],
      ],
    ])
  })

  it('ignores open chains and keeps a single segment that closes on itself', () => {
    const triangle: Segment = [
      [50, 50],
      [60, 50],
      [55, 60],
      [50, 50],
    ]
    const segments: Segment[] = [
      [
        [0, 0],
        [10, 0],
      ],
      [
        [10, 0],
        [10, 10],
      ],
      triangle,
    ]

    expect(findClosedLoops(segments)).toEqual([triangle])
  })

  it('joins ends separated by a gap within the tolerance', () => {
    const segments: Segment[] = [
      [
        [0, 0],
        [10, 0],
      ],
      [
        [10, 0],
        [10, 10],
      ],
      [
        [10, 10],
        [0, 0.01],
      ],
    ]

    expect(findClosedLoops(segments)).toEqual([])
    expect(findClosedLoops(segments, 0.05)).toHaveLength(1)
  })
})
