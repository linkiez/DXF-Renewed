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
})
