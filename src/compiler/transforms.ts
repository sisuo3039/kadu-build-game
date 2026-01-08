/**
 * Transform Operations
 *
 * Functions to apply translate, mirror, and rotate transforms to cell sets.
 */

import {
  CellSet,
  cellKey,
  parseKey,
  TranslateOp,
  MirrorOp,
  Rotate90Op
} from '../shape-program/types.js';

/**
 * Translate (move) all cells by dx, dy, dz
 */
export function applyTranslate(cells: CellSet, op: TranslateOp): CellSet {
  const result: CellSet = new Set();
  const { dx, dy, dz } = op;

  for (const key of cells) {
    const p = parseKey(key);
    result.add(cellKey(p.x + dx, p.y + dy, p.z + dz));
  }

  return result;
}

/**
 * Mirror cells across an axis at a given plane position
 *
 * For axis "x" with plane=0:
 *   x' = 2*plane - x = -x
 *
 * This creates a reflection where cells on one side of the plane
 * are mirrored to the other side.
 */
export function applyMirror(cells: CellSet, op: MirrorOp): CellSet {
  const result: CellSet = new Set();
  const { axis, plane } = op;

  for (const key of cells) {
    const p = parseKey(key);
    let newX = p.x;
    let newY = p.y;
    let newZ = p.z;

    switch (axis) {
      case "x":
        newX = Math.round(2 * plane - p.x);
        break;
      case "y":
        newY = Math.round(2 * plane - p.y);
        break;
      case "z":
        newZ = Math.round(2 * plane - p.z);
        break;
    }

    result.add(cellKey(newX, newY, newZ));
  }

  return result;
}

/**
 * Rotate cells 90 degrees around the Z axis
 *
 * times=1: 90° counterclockwise  (x, y) -> (-y, x)
 * times=2: 180°                  (x, y) -> (-x, -y)
 * times=3: 270° (90° clockwise)  (x, y) -> (y, -x)
 *
 * Rotation is performed around the pivot point (pivotX, pivotY).
 * Default pivot is (0, 0).
 */
export function applyRotate90(cells: CellSet, op: Rotate90Op): CellSet {
  const result: CellSet = new Set();
  const { times, pivotX = 0, pivotY = 0 } = op;

  for (const key of cells) {
    const p = parseKey(key);

    // Translate to origin (relative to pivot)
    let x = p.x - pivotX;
    let y = p.y - pivotY;

    // Apply rotation
    for (let i = 0; i < times; i++) {
      const newX = -y;
      const newY = x;
      x = newX;
      y = newY;
    }

    // Translate back
    result.add(cellKey(Math.round(x + pivotX), Math.round(y + pivotY), p.z));
  }

  return result;
}

/**
 * Create a mirrored copy and union with original
 * Useful for creating symmetric shapes
 */
export function mirrorAndUnion(cells: CellSet, axis: "x" | "y" | "z", plane: number): CellSet {
  const mirrored = applyMirror(cells, { op: "mirror", axis, plane });
  const result: CellSet = new Set(cells);

  for (const key of mirrored) {
    result.add(key);
  }

  return result;
}

/**
 * Get the bounding box of a cell set
 */
export function getBoundingBox(cells: CellSet): {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
} {
  if (cells.size === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  }

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  for (const key of cells) {
    const p = parseKey(key);
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }

  return { minX, maxX, minY, maxY, minZ, maxZ };
}

/**
 * Center a cell set around the origin (0, 0, z)
 * Only centers X and Y, preserves Z (height)
 */
export function centerXY(cells: CellSet): CellSet {
  const bbox = getBoundingBox(cells);
  const centerX = Math.round((bbox.minX + bbox.maxX) / 2);
  const centerY = Math.round((bbox.minY + bbox.maxY) / 2);

  return applyTranslate(cells, {
    op: "translate",
    dx: -centerX,
    dy: -centerY,
    dz: 0
  });
}

/**
 * Ground the cells so minimum Z is 0
 */
export function groundCells(cells: CellSet): CellSet {
  const bbox = getBoundingBox(cells);
  if (bbox.minZ === 0) return cells;

  return applyTranslate(cells, {
    op: "translate",
    dx: 0,
    dy: 0,
    dz: -bbox.minZ
  });
}
