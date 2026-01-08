/**
 * Primitive Compilers
 *
 * Functions to compile fill and cut operations into cell sets.
 */

import {
  CellSet,
  cellKey,
  Point3D,
  FillRectOp,
  FillBoxOp,
  FillEllipsoidOp,
  FillCylinderZOp,
  FillPolylineOp,
  PlaceCellsOp,
  CutRectOp,
  CutBoxOp,
  CutEllipsoidOp,
  CutCylinderZOp
} from '../shape-program/types.js';

// === FILL OPERATIONS ===

/**
 * Fill a 2D rectangle at a fixed z level
 */
export function compileFillRect(op: FillRectOp): CellSet {
  const cells: CellSet = new Set();
  const { z, x0, y0, w, h } = op;

  for (let x = x0; x < x0 + w; x++) {
    for (let y = y0; y < y0 + h; y++) {
      cells.add(cellKey(Math.round(x), Math.round(y), Math.round(z)));
    }
  }

  return cells;
}

/**
 * Fill a 3D box volume
 */
export function compileFillBox(op: FillBoxOp): CellSet {
  const cells: CellSet = new Set();
  const { x0, y0, z0, w, h, d } = op;

  for (let x = x0; x < x0 + w; x++) {
    for (let y = y0; y < y0 + h; y++) {
      for (let z = z0; z < z0 + d; z++) {
        cells.add(cellKey(Math.round(x), Math.round(y), Math.round(z)));
      }
    }
  }

  return cells;
}

/**
 * Fill an ellipsoid volume
 * Uses the ellipsoid equation: (x-cx)²/rx² + (y-cy)²/ry² + (z-cz)²/rz² <= 1
 */
export function compileFillEllipsoid(op: FillEllipsoidOp): CellSet {
  const cells: CellSet = new Set();
  const { cx, cy, cz, rx, ry, rz } = op;

  // Handle zero radii gracefully
  if (rx <= 0 || ry <= 0 || rz <= 0) return cells;

  const minX = Math.floor(cx - rx);
  const maxX = Math.ceil(cx + rx);
  const minY = Math.floor(cy - ry);
  const maxY = Math.ceil(cy + ry);
  const minZ = Math.floor(cz - rz);
  const maxZ = Math.ceil(cz + rz);

  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const dz = (z - cz) / rz;

        if (dx * dx + dy * dy + dz * dz <= 1) {
          cells.add(cellKey(x, y, z));
        }
      }
    }
  }

  return cells;
}

/**
 * Fill a cylinder aligned to the Z axis
 */
export function compileFillCylinderZ(op: FillCylinderZOp): CellSet {
  const cells: CellSet = new Set();
  const { cx, cy, z0, height, radius } = op;

  if (radius <= 0 || height <= 0) return cells;

  const minX = Math.floor(cx - radius);
  const maxX = Math.ceil(cx + radius);
  const minY = Math.floor(cy - radius);
  const maxY = Math.ceil(cy + radius);

  for (let z = z0; z < z0 + height; z++) {
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const dx = x - cx;
        const dy = y - cy;

        if (dx * dx + dy * dy <= radius * radius) {
          cells.add(cellKey(x, y, Math.round(z)));
        }
      }
    }
  }

  return cells;
}

/**
 * 3D Bresenham line algorithm
 */
function bresenham3D(from: Point3D, to: Point3D): Point3D[] {
  const result: Point3D[] = [];

  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  const dz = Math.abs(to.z - from.z);
  const steps = Math.max(dx, dy, dz);

  if (steps === 0) {
    result.push({ x: Math.round(from.x), y: Math.round(from.y), z: Math.round(from.z) });
    return result;
  }

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    result.push({
      x: Math.round(from.x + (to.x - from.x) * t),
      y: Math.round(from.y + (to.y - from.y) * t),
      z: Math.round(from.z + (to.z - from.z) * t)
    });
  }

  return result;
}

/**
 * Fill a polyline with thickness (tube)
 */
export function compileFillPolyline(op: FillPolylineOp): CellSet {
  const cells: CellSet = new Set();
  const { points, thickness } = op;

  if (points.length === 0) return cells;

  // Single point case
  if (points.length === 1) {
    addThickness(cells, points[0], thickness);
    return cells;
  }

  // Draw lines between consecutive points
  for (let i = 0; i < points.length - 1; i++) {
    const lineCells = bresenham3D(points[i], points[i + 1]);

    for (const lineCell of lineCells) {
      addThickness(cells, lineCell, thickness);
    }
  }

  return cells;
}

/**
 * Add spherical thickness around a point
 */
function addThickness(cells: CellSet, center: Point3D, thickness: number): void {
  if (thickness <= 0) {
    // No thickness, just the center cell
    cells.add(cellKey(center.x, center.y, center.z));
    return;
  }

  const r = Math.ceil(thickness);
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dz = -r; dz <= r; dz++) {
        if (dx * dx + dy * dy + dz * dz <= thickness * thickness) {
          cells.add(cellKey(center.x + dx, center.y + dy, center.z + dz));
        }
      }
    }
  }
}

/**
 * Place cells directly (for templates)
 */
export function compilePlaceCells(op: PlaceCellsOp): CellSet {
  const cells: CellSet = new Set();

  for (const cell of op.cells) {
    cells.add(cellKey(Math.round(cell.x), Math.round(cell.y), Math.round(cell.z)));
  }

  return cells;
}

// === CUT OPERATIONS ===

/**
 * Cut (remove) a 2D rectangle at a fixed z level
 */
export function compileCutRect(current: CellSet, op: CutRectOp): CellSet {
  const toCut = compileFillRect({
    op: "fillRect",
    z: op.z,
    x0: op.x0,
    y0: op.y0,
    w: op.w,
    h: op.h
  });

  return setDifference(current, toCut);
}

/**
 * Cut (remove) a 3D box volume
 */
export function compileCutBox(current: CellSet, op: CutBoxOp): CellSet {
  const toCut = compileFillBox({
    op: "fillBox",
    x0: op.x0,
    y0: op.y0,
    z0: op.z0,
    w: op.w,
    h: op.h,
    d: op.d
  });

  return setDifference(current, toCut);
}

/**
 * Cut (remove) an ellipsoid volume
 */
export function compileCutEllipsoid(current: CellSet, op: CutEllipsoidOp): CellSet {
  const toCut = compileFillEllipsoid({
    op: "fillEllipsoid",
    cx: op.cx,
    cy: op.cy,
    cz: op.cz,
    rx: op.rx,
    ry: op.ry,
    rz: op.rz
  });

  return setDifference(current, toCut);
}

/**
 * Cut (remove) a cylinder
 */
export function compileCutCylinderZ(current: CellSet, op: CutCylinderZOp): CellSet {
  const toCut = compileFillCylinderZ({
    op: "fillCylinderZ",
    cx: op.cx,
    cy: op.cy,
    z0: op.z0,
    height: op.height,
    radius: op.radius
  });

  return setDifference(current, toCut);
}

// === SET OPERATIONS ===

/**
 * Set difference: A - B
 */
export function setDifference(a: CellSet, b: CellSet): CellSet {
  const result: CellSet = new Set();

  for (const key of a) {
    if (!b.has(key)) {
      result.add(key);
    }
  }

  return result;
}

/**
 * Set union: A ∪ B
 */
export function setUnion(a: CellSet, b: CellSet): CellSet {
  const result: CellSet = new Set(a);

  for (const key of b) {
    result.add(key);
  }

  return result;
}

/**
 * Set intersection: A ∩ B
 */
export function setIntersection(a: CellSet, b: CellSet): CellSet {
  const result: CellSet = new Set();

  for (const key of a) {
    if (b.has(key)) {
      result.add(key);
    }
  }

  return result;
}
