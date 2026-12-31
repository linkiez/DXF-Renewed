import type {
  DXFTuple,
  MLeaderEntity as PublicMLeaderEntity,
  Point3D,
} from '../../types'

import common from './common'

const TYPE = 'MLEADER'

interface MLeaderEntity extends PublicMLeaderEntity {
  type: typeof TYPE

  [key: string]: unknown
}

type Section = 'entity' | 'context' | 'leader' | 'line'

interface Leader {
  lastPoint?: Point3D
  doglegVector: Point3D
  doglegLength: number
  lines: Point3D[][]
}

const AXES = ['x', 'y', 'z'] as const

/** Sets the axis of a point from its group code (10, 20 and 30, for example). */
const setAxis = (point: Point3D, code: number, value: unknown): void => {
  point[AXES[Math.floor(code / 10) - 1]] = value as number
}

const origin = (): Point3D => ({ x: 0, y: 0, z: 0 })

const isNested = (tuples: DXFTuple[]): boolean =>
  tuples.some(([code, value]) => code === 300 && value === 'CONTEXT_DATA{')

/** Reads the nested structure written by CAD programs. */
class MultiLeaderReader {
  private readonly entity = { type: TYPE } as MLeaderEntity
  private readonly leaders: Leader[] = []
  private section: Section = 'entity'
  private hasContext = false
  private isVisible = true
  private hasDogleg = true

  read(tuples: DXFTuple[]): MLeaderEntity {
    for (const tuple of tuples) {
      if (!this.changeSection(tuple)) this.readValue(tuple)
    }
    this.entity.leaderLines = this.isVisible
      ? this.leaders.flatMap((leader) => this.getLines(leader))
      : []
    return this.entity
  }

  private changeSection([code, value]: DXFTuple): boolean {
    if (code === 300 && value === 'CONTEXT_DATA{') {
      this.section = 'context'
      this.hasContext = true
    } else if (code === 302 && value === 'LEADER{') {
      this.section = 'leader'
      this.leaders.push({
        doglegVector: { x: 1, y: 0, z: 0 },
        doglegLength: 0,
        lines: [],
      })
    } else if (code === 304 && value === 'LEADER_LINE{') {
      this.section = 'line'
      this.leader?.lines.push([])
    } else if (code === 305 && this.section === 'line') {
      this.section = 'leader'
    } else if (code === 303 && this.section === 'leader') {
      this.section = 'context'
    } else if (code === 301 && this.section === 'context') {
      this.section = 'entity'
    } else {
      return false
    }
    return true
  }

  private get leader(): Leader | undefined {
    return this.leaders[this.leaders.length - 1]
  }

  private readValue([code, value]: DXFTuple): void {
    switch (this.section) {
      case 'context':
        this.readContext(code, value)
        break
      case 'leader':
        this.readLeader(code, value)
        break
      case 'line':
        this.readLine(code, value)
        break
      default:
        this.readEntity(code, value)
    }
  }

  private readEntity(code: number, value: string | number): void {
    if (!this.hasContext) {
      Object.assign(this.entity, common(code, value))
      return
    }
    // 0 = invisible leader, 1 = straight, 2 = spline
    if (code === 170) this.isVisible = Number(value) !== 0
    if (code === 291) this.hasDogleg = Number(value) !== 0
  }

  private readContext(code: number, value: string | number): void {
    const { entity } = this
    switch (code) {
      case 41:
        entity.textHeight = value as number
        break
      case 140:
        entity.arrowSize = Number(value)
        break
      case 171:
        // 1 = left, 2 = center, 3 = right
        entity.textAlignment = Number(value)
        break
      case 304:
        entity.text = String(value)
        break
      case 12:
      case 22:
      case 32:
        entity.insertionPoint ??= origin()
        setAxis(entity.insertionPoint, code, value)
        break
      case 13:
      case 23:
      case 33:
        entity.textDirection ??= origin()
        setAxis(entity.textDirection, code, value)
        break
    }
  }

  private readLeader(code: number, value: string | number): void {
    const { leader } = this
    if (!leader) return
    switch (code) {
      case 10:
      case 20:
      case 30:
        leader.lastPoint ??= origin()
        setAxis(leader.lastPoint, code, value)
        break
      case 11:
      case 21:
      case 31:
        setAxis(leader.doglegVector, code, value)
        break
      case 40:
        leader.doglegLength = value as number
        break
    }
  }

  private readLine(code: number, value: string | number): void {
    const line = this.leader?.lines[this.leader.lines.length - 1]
    if (!line) return
    if (code === 10) line.push(origin())
    const point = line[line.length - 1]
    if (point && (code === 10 || code === 20 || code === 30)) {
      setAxis(point, code, value)
    }
  }

  /** Each line from the tip of the arrow to the text, landing included. */
  private getLines({
    lastPoint,
    doglegVector,
    doglegLength,
    lines,
  }: Leader): Point3D[][] {
    const end: Point3D[] = []
    if (lastPoint) {
      end.push(lastPoint)
      const norm = Math.hypot(doglegVector.x, doglegVector.y)
      if (this.hasDogleg && norm > 0 && doglegLength > 0) {
        end.push({
          x: lastPoint.x + (doglegVector.x / norm) * doglegLength,
          y: lastPoint.y + (doglegVector.y / norm) * doglegLength,
          z: lastPoint.z,
        })
      }
    }
    return lines
      .filter((line) => line.length > 0)
      .map((line) => [...line, ...end].map((point) => ({ ...point })))
  }
}

const processSimplified = (tuples: DXFTuple[]): MLeaderEntity => {
  return tuples.reduce(
    (entity, tuple) => {
      const code = tuple[0]
      const value = tuple[1]

      switch (code) {
        // Style name
        case 2:
          entity.styleName = String(value)
          break

        // Text string
        case 1:
          entity.text = String(value)
          break

        case 10:
        case 20:
        case 30:
          entity.insertionPoint ??= origin()
          setAxis(entity.insertionPoint, code, value)
          break
        case 40:
          entity.textHeight = value as number
          break

        default:
          Object.assign(entity, common(code, value))
          break
      }

      return entity
    },
    {
      type: TYPE,
    } as MLeaderEntity,
  )
}

const process = (tuples: DXFTuple[]): MLeaderEntity =>
  isNested(tuples)
    ? new MultiLeaderReader().read(tuples)
    : processSimplified(tuples)

export default { TYPE, process }
