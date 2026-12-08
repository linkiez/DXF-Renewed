import { expect } from 'expect'
import * as api from '../../src'
import applyTransforms from '../../src/applyTransforms'
import entityToPolyline from '../../src/entityToPolyline'
import logger from '../../src/util/logger'

describe('public API used by @linkiez/dxf-nesting', () => {
  it('exports the geometry helpers and the logger', () => {
    expect(api.applyTransforms).toBe(applyTransforms)
    expect(api.entityToPolyline).toBe(entityToPolyline)
    expect(api.logger).toBe(logger)
  })
})
