import denormalise from './denormalise'

import type { DimensionEntity, Entity, ParsedDXF, Transform } from './types'

const BY_BLOCK = 0
const BY_LAYER = 256

/** Places the block of a dimension, which is relative to the dimension itself. */
const getPlacement = (dimension: DimensionEntity): Transform[] => {
  const x = dimension.blockInsertion?.x ?? 0
  const y = dimension.blockInsertion?.y ?? 0
  const isMirrored = (dimension.extrudeDirection?.z ?? 1) < 0
  if (!x && !y && !isMirrored) return []
  return [{ x, y, ...(isMirrored ? { extrusionZ: -1 } : {}) } as Transform]
}

/**
 * Finds what the CAD drew for each dimension: every DIMENSION names an anonymous
 * block (`*D1`) with its lines, arrows and text, already with the right value,
 * units and tolerances.
 *
 * Kept out of `denormalise`, so those lines never become geometry of the part.
 *
 * @param parsed - Parsed drawing
 * @param entities - Entities of `denormalise(parsed)`
 * @returns The entities to draw for each DIMENSION with a usable block
 */
export default function getDimensionBlockEntities(
  parsed: ParsedDXF,
  entities: Entity[],
): Map<Entity, Entity[]> {
  const blockNames = new Set(parsed.blocks.map((block) => block.name))
  const drawings = new Map<Entity, Entity[]>()

  for (const entity of entities) {
    if (entity.type !== 'DIMENSION') continue
    const dimension = entity as DimensionEntity
    if (!dimension.block || !blockNames.has(dimension.block)) continue

    const insert = {
      type: 'INSERT',
      block: dimension.block,
      layer: dimension.layer,
    } as unknown as Entity
    const transforms = [
      ...getPlacement(dimension),
      ...(dimension.transforms ?? []),
    ]
    const blockEntities = denormalise({ ...parsed, entities: [insert] })
      // Definition points are not part of the drawing.
      .filter((blockEntity) => blockEntity.type !== 'POINT')
      .map((blockEntity) => ({
        ...blockEntity,
        colorNumber:
          blockEntity.colorNumber === BY_BLOCK
            ? (dimension.colorNumber ?? BY_LAYER)
            : (blockEntity.colorNumber ?? BY_LAYER),
        transforms: [
          // The last one is the insertion of the block itself, at the origin.
          ...(blockEntity.transforms ?? []).slice(0, -1),
          ...transforms,
        ],
      })) as Entity[]

    if (blockEntities.length > 0) drawings.set(entity, blockEntities)
  }

  return drawings
}
