import type { DXFTuple } from '../../types/dxf'

import common from './common'

const TYPE = 'POLYLINE'


interface Vertex {
  [key: string]: unknown
}

interface PolylineEntity {
  type: typeof TYPE
  vertices: Vertex[]
  closed?: boolean
  polygonMesh?: boolean
  polyfaceMesh?: boolean
  thickness?: number
  [key: string]: unknown
}

const process = (tuples: DXFTuple[]): PolylineEntity => {
  return tuples.reduce(
    (entity, tuple) => {
      const type = tuple[0]
      const value = tuple[1]
      switch (type) {
        case 70:
          entity.closed = ((value as number) & 1) === 1
          if ((value as number) & 128) entity.continuousLinetype = true
          entity.polygonMesh = ((value as number) & 16) === 16
          entity.polyfaceMesh = ((value as number) & 64) === 64
          break
        case 39:
          entity.thickness = value as number
          break
        default:
          Object.assign(entity, common(type, value))
          break
      }
      return entity
    },
    {
      type: TYPE,
      vertices: [],
    } as PolylineEntity,
  )
}

export default { TYPE, process }
