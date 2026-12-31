import type { BaseEntity } from './base-entity'
import type { Point3D } from './common'

/** MLEADER, also written as MULTILEADER by CAD programs. */
export interface MLeaderEntity extends BaseEntity {
  type: 'MLEADER'

  styleName?: string
  /** Text with the MTEXT formatting codes */
  text?: string
  /** Position of the text (top of the first line in a MULTILEADER) */
  insertionPoint?: Point3D
  textHeight?: number
  textDirection?: Point3D
  /** 1 = left, 2 = center, 3 = right */
  textAlignment?: number
  arrowSize?: number
  /** Lines from the tip of the arrow to the text */
  leaderLines?: Point3D[][]
}
