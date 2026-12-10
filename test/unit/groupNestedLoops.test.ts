import expect from 'expect'
import groupNestedLoops from '../../src/util/groupNestedLoops'

type Ring = Array<[number, number]>

const square = (min: number, max: number): Ring => [
  [min, min],
  [max, min],
  [max, max],
  [min, max],
  [min, min],
]

describe('groupNestedLoops', () => {
  it('attaches a loop to the region that contains it as a hole', () => {
    const outer = square(0, 100)
    const hole = square(20, 80)
    const other = square(200, 300)

    expect(groupNestedLoops([hole, outer, other])).toEqual([
      [outer, hole],
      [other],
    ])
  })

  it('treats a loop inside a hole as a new region', () => {
    const outer = square(0, 100)
    const hole = square(20, 80)
    const island = square(40, 60)

    expect(groupNestedLoops([outer, hole, island])).toEqual([
      [outer, hole],
      [island],
    ])
  })

  it('adds a closed shape as a hole of the innermost region containing it', () => {
    const outer = square(0, 100)
    const hole = square(20, 80)
    const island = square(40, 60)
    const circleInOuter = square(5, 15)
    const circleInIsland = square(45, 55)

    expect(
      groupNestedLoops([outer, hole, island], [circleInOuter, circleInIsland]),
    ).toEqual([
      [outer, hole, circleInOuter],
      [island, circleInIsland],
    ])
  })

  it('never fills a closed shape nor lets it empty the open loops inside it', () => {
    const frame = square(-50, 500)
    const part = square(0, 100)
    const looseCircle = square(200, 210)

    expect(groupNestedLoops([part], [frame, looseCircle])).toEqual([[part]])
  })

  it('ignores a closed shape inside a hole already left by another closed shape', () => {
    const plate = square(0, 100)
    const centreMark = square(48, 52)
    const hole = square(40, 60)

    expect(groupNestedLoops([plate], [centreMark, hole])).toEqual([
      [plate, hole],
    ])
  })
})
