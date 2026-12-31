// DXF parsing and structure types

import type { Entity } from './entity'
import type { ParsedObjects } from './tables'

export interface LayerTable {
  name: string
  frozen?: boolean
  colorNumber?: number
  [key: string]: unknown
}

export interface DimStyleTable {
  name: string
  dimAsz?: number
  dimTxt?: number
  dimScale?: number
  dimGap?: number
  dimExo?: number
  dimExe?: number
  dimClrd?: number
  dimClre?: number
  dimClrt?: number
  dimLwd?: number
  dimLwe?: number
  dimLfac?: number  // Factor from drawing units to the shown value (144)
  dimDec?: number   // Decimal places (271)
  dimAdec?: number  // Decimal places of angles (179)
  dimZin?: number   // Zero suppression (78); 8 drops trailing zeros
  dimAzin?: number  // Zero suppression of angles (79); 2 drops trailing zeros
  dimBlk?: string   // Arrow block name (342)
  dimBlk1?: string  // First arrow block (343)
  dimBlk2?: string  // Second arrow block (344)
  [key: string]: unknown
}

export interface Tables {
  layers: {
    [name: string]: LayerTable
  }
  dimStyles?: {
    [name: string]: DimStyleTable
  }
  [key: string]: any
}

export interface Block {
  name: string
  entities: Entity[]
  x: number
  y: number
  z?: number
}

export interface Blocks {
  [name: string]: Block
}

export type BlockArray = Block[]

export interface ParsedDXF {
  header?: any
  tables: Tables
  blocks: BlockArray
  entities: Entity[]
  objects?: ParsedObjects
}

export type DXFTuple = [number, string | number]
