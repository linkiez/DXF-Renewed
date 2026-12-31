// DIMENSION entity type

import type { BaseEntity } from './base-entity'
import type { Point3D } from './common'

export interface DimensionEntity extends BaseEntity {
  type: 'DIMENSION'
  /** Name of the anonymous block with the dimension as drawn by the CAD. */
  block?: string
  /** Offset of that block (group codes 12/22/32), usually absent. */
  blockInsertion?: Point3D
  /**
   * Value measured by the CAD (group code 42), before the DIMSTYLE factor.
   * Angles are in radians.
   */
  measurement?: number
  start: Point3D
  /**
   * Angular vertex for DIMENSION type 5 (Angular 3-point).
   * This is parsed from group codes 15/25/35.
   */
  angleVertex?: Point3D

  /**
   * Angular arc location point for DIMENSION angular types.
   * This is parsed from group codes 16/26/36 (OCS in the DXF reference).
   */
  arcPoint?: Point3D
  measureStart: Point3D
  measureEnd: Point3D
  textMidpoint: Point3D
  rotation?: number
  horizonRotation?: number
  extensionRotation?: number
  textRotation?: number
  attachementPoint: number
  dimensionType: number
  extrudeDirection?: Point3D
  text?: string
  styleName?: string
  [key: string]: unknown
}
