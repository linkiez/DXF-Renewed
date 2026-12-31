// ATTRIB entity type

import type { BaseEntity } from './base-entity'
import type { MTextEntity } from './mtext-entity'
import type { TextEntity } from './text-entity'

/** Value of an attribute of an inserted block. */
export interface AttribEntity extends BaseEntity {
  type: 'ATTRIB'
  tag?: string
  /** Bit 1: the attribute is invisible. */
  attributeFlags?: number
  text: Partial<TextEntity>
  /** Filled only in multiline attributes. */
  mtext: Partial<MTextEntity>
}
