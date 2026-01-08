/**
 * Constraint Checking
 *
 * Functions to validate connectivity, support rules, and other constraints.
 */

import {
  CellSet,
  cellKey,
  parseKey,
  Point3D,
  PartConstraints,
  SupportRule,
  GridConfig,
  DEFAULT_GRID
} from '../shape-program/types.js';
import { getBoundingBox } from './transforms.js';

// === TYPES ===

export interface ConstraintCheckResult {
  passed: boolean;
  violations: string[];
  affectedCells: CellSet;
}

// === NEIGHBOR UTILITIES ===

const DIRECTIONS: Point3D[] = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 }
];

const SIDE_DIRECTIONS: Point3D[] = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: -1, z: 0 }
];

/**
 * Get all 6-connected neighbors of a cell
 */
export function getNeighbors(x: number, y: number, z: number): string[] {
  return DIRECTIONS.map(d => cellKey(x + d.x, y + d.y, z + d.z));
}

/**
 * Count how many neighbors a cell has in the given set
 */
export function countNeighbors(x: number, y: number, z: number, cells: CellSet): number {
  let count = 0;
  for (const d of DIRECTIONS) {
    if (cells.has(cellKey(x + d.x, y + d.y, z + d.z))) {
      count++;
    }
  }
  return count;
}

/**
 * Count side (horizontal) neighbors only
 */
export function countSideNeighbors(x: number, y: number, z: number, cells: CellSet): number {
  let count = 0;
  for (const d of SIDE_DIRECTIONS) {
    if (cells.has(cellKey(x + d.x, y + d.y, z))) {
      count++;
    }
  }
  return count;
}

/**
 * Check if any neighbor is supported (recursively via connected path to z=0)
 */
function hasSupportedNeighborPath(x: number, y: number, z: number, cells: CellSet, visited: Set<string>): boolean {
  // Check if this cell is grounded
  if (z === 0) return true;

  const key = cellKey(x, y, z);
  if (visited.has(key)) return false;
  visited.add(key);

  // Check cell below
  const belowKey = cellKey(x, y, z - 1);
  if (cells.has(belowKey)) {
    if (hasSupportedNeighborPath(x, y, z - 1, cells, visited)) {
      return true;
    }
  }

  // Check side neighbors at same level
  for (const d of SIDE_DIRECTIONS) {
    const nx = x + d.x;
    const ny = y + d.y;
    const neighborKey = cellKey(nx, ny, z);
    if (cells.has(neighborKey)) {
      if (hasSupportedNeighborPath(nx, ny, z, cells, visited)) {
        return true;
      }
    }
  }

  return false;
}

// === CONNECTIVITY CHECK ===

/**
 * Check if all cells form a single connected component
 */
export function checkConnectedness(cells: CellSet): ConstraintCheckResult {
  if (cells.size === 0) {
    return { passed: true, violations: [], affectedCells: new Set() };
  }

  const visited: CellSet = new Set();
  const queue: string[] = [];

  // Start BFS from first cell
  const firstKey = cells.values().next().value;
  queue.push(firstKey);
  visited.add(firstKey);

  while (queue.length > 0) {
    const key = queue.shift()!;
    const p = parseKey(key);

    // Check all 6 neighbors
    for (const neighborKey of getNeighbors(p.x, p.y, p.z)) {
      if (cells.has(neighborKey) && !visited.has(neighborKey)) {
        visited.add(neighborKey);
        queue.push(neighborKey);
      }
    }
  }

  // Find disconnected cells
  const disconnected: CellSet = new Set();
  for (const key of cells) {
    if (!visited.has(key)) {
      disconnected.add(key);
    }
  }

  if (disconnected.size === 0) {
    return { passed: true, violations: [], affectedCells: new Set() };
  }

  return {
    passed: false,
    violations: [`${disconnected.size} cells are disconnected from main component`],
    affectedCells: disconnected
  };
}

/**
 * Get the largest connected component
 */
export function getLargestComponent(cells: CellSet): CellSet {
  if (cells.size === 0) return new Set();

  const remaining = new Set(cells);
  let largestComponent: CellSet = new Set();

  while (remaining.size > 0) {
    const component: CellSet = new Set();
    const queue: string[] = [];

    // Start from first remaining cell
    const firstKey = remaining.values().next().value;
    queue.push(firstKey);
    component.add(firstKey);
    remaining.delete(firstKey);

    // BFS to find connected component
    while (queue.length > 0) {
      const key = queue.shift()!;
      const p = parseKey(key);

      for (const neighborKey of getNeighbors(p.x, p.y, p.z)) {
        if (remaining.has(neighborKey)) {
          remaining.delete(neighborKey);
          component.add(neighborKey);
          queue.push(neighborKey);
        }
      }
    }

    if (component.size > largestComponent.size) {
      largestComponent = component;
    }
  }

  return largestComponent;
}

// === SUPPORT RULE CHECK ===

/**
 * Check support rule constraint
 *
 * - "none": No support checking (art mode)
 * - "strict": Every cell above z=0 must have support directly below
 * - "balanced": Allow if has 2+ side neighbors AND path to supported cell
 */
export function checkSupportRule(cells: CellSet, rule: SupportRule): ConstraintCheckResult {
  if (rule === "none") {
    return { passed: true, violations: [], affectedCells: new Set() };
  }

  const violations: string[] = [];
  const unsupported: CellSet = new Set();

  for (const key of cells) {
    const p = parseKey(key);

    // Ground level is always supported
    if (p.z === 0) continue;

    const belowKey = cellKey(p.x, p.y, p.z - 1);
    const hasBelow = cells.has(belowKey);

    if (rule === "strict") {
      if (!hasBelow) {
        violations.push(`Cell (${p.x},${p.y},${p.z}) lacks support below`);
        unsupported.add(key);
      }
    } else if (rule === "balanced") {
      // Allow if has 2+ side neighbors AND has path to supported cell
      const sideNeighborCount = countSideNeighbors(p.x, p.y, p.z, cells);
      const hasPath = hasSupportedNeighborPath(p.x, p.y, p.z, cells, new Set());

      if (!hasBelow && (sideNeighborCount < 2 || !hasPath)) {
        violations.push(`Cell (${p.x},${p.y},${p.z}) fails balanced support (sideNeighbors=${sideNeighborCount}, hasPath=${hasPath})`);
        unsupported.add(key);
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    affectedCells: unsupported
  };
}

// === BOUNDS CHECK ===

/**
 * Check if cells are within grid bounds
 */
export function checkBounds(cells: CellSet, grid: GridConfig = DEFAULT_GRID): ConstraintCheckResult {
  const [maxX, maxY, maxZ] = grid.maxSize;
  const violations: string[] = [];
  const outOfBounds: CellSet = new Set();

  for (const key of cells) {
    const p = parseKey(key);

    if (Math.abs(p.x) > maxX || Math.abs(p.y) > maxY || p.z < 0 || p.z > maxZ) {
      violations.push(`Cell (${p.x},${p.y},${p.z}) out of bounds`);
      outOfBounds.add(key);
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    affectedCells: outOfBounds
  };
}

// === MAX HEIGHT CHECK ===

/**
 * Check if cells exceed maximum height
 */
export function checkMaxHeight(cells: CellSet, maxHeight: number): ConstraintCheckResult {
  const violations: string[] = [];
  const tooHigh: CellSet = new Set();

  for (const key of cells) {
    const p = parseKey(key);

    if (p.z > maxHeight) {
      violations.push(`Cell (${p.x},${p.y},${p.z}) exceeds max height ${maxHeight}`);
      tooHigh.add(key);
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    affectedCells: tooHigh
  };
}

// === OVERHANG CHECK ===

/**
 * Check maximum consecutive unsupported cells in horizontal direction
 */
export function checkMaxOverhang(cells: CellSet, maxOverhang: number): ConstraintCheckResult {
  const violations: string[] = [];
  const problemCells: CellSet = new Set();

  // For each cell above ground, count consecutive unsupported cells in each direction
  for (const key of cells) {
    const p = parseKey(key);
    if (p.z === 0) continue;

    // Check in each horizontal direction
    for (const d of SIDE_DIRECTIONS) {
      let overhangCount = 0;
      let x = p.x;
      let y = p.y;

      // Walk in this direction counting unsupported cells
      while (cells.has(cellKey(x, y, p.z))) {
        const belowKey = cellKey(x, y, p.z - 1);
        if (!cells.has(belowKey)) {
          overhangCount++;
          if (overhangCount > maxOverhang) {
            violations.push(`Overhang at (${x},${y},${p.z}) exceeds max ${maxOverhang}`);
            problemCells.add(cellKey(x, y, p.z));
          }
        } else {
          overhangCount = 0;  // Reset on supported cell
        }
        x += d.x;
        y += d.y;
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    affectedCells: problemCells
  };
}

// === GROUNDED CHECK ===

/**
 * Check if there are any cells at z=0 (grounded)
 */
export function checkGrounded(cells: CellSet): ConstraintCheckResult {
  for (const key of cells) {
    const p = parseKey(key);
    if (p.z === 0) {
      return { passed: true, violations: [], affectedCells: new Set() };
    }
  }

  return {
    passed: false,
    violations: ["Model has no cells at z=0 (floating)"],
    affectedCells: cells
  };
}

// === COMBINED CHECK ===

/**
 * Run all constraint checks based on configuration
 */
export function checkAllConstraints(
  cells: CellSet,
  constraints: PartConstraints,
  grid: GridConfig = DEFAULT_GRID
): ConstraintCheckResult {
  const allViolations: string[] = [];
  const allAffected: CellSet = new Set();

  // Connectivity check
  if (constraints.connected !== false) {
    const result = checkConnectedness(cells);
    if (!result.passed) {
      allViolations.push(...result.violations);
      for (const key of result.affectedCells) allAffected.add(key);
    }
  }

  // Support rule check
  if (constraints.supportRule && constraints.supportRule !== "none") {
    const result = checkSupportRule(cells, constraints.supportRule);
    if (!result.passed) {
      allViolations.push(...result.violations);
      for (const key of result.affectedCells) allAffected.add(key);
    }
  }

  // Bounds check
  const boundsResult = checkBounds(cells, grid);
  if (!boundsResult.passed) {
    allViolations.push(...boundsResult.violations);
    for (const key of boundsResult.affectedCells) allAffected.add(key);
  }

  // Max height check
  if (constraints.maxHeight !== undefined) {
    const result = checkMaxHeight(cells, constraints.maxHeight);
    if (!result.passed) {
      allViolations.push(...result.violations);
      for (const key of result.affectedCells) allAffected.add(key);
    }
  }

  // Overhang check
  if (constraints.maxOverhang !== undefined) {
    const result = checkMaxOverhang(cells, constraints.maxOverhang);
    if (!result.passed) {
      allViolations.push(...result.violations);
      for (const key of result.affectedCells) allAffected.add(key);
    }
  }

  // Grounded check
  const groundedResult = checkGrounded(cells);
  if (!groundedResult.passed) {
    allViolations.push(...groundedResult.violations);
  }

  return {
    passed: allViolations.length === 0,
    violations: allViolations,
    affectedCells: allAffected
  };
}
