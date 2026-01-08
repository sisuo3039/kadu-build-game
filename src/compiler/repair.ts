/**
 * Repair System
 *
 * Functions to auto-fix constraint violations by adding support pillars,
 * bridging disconnected components, and trimming out-of-bounds cells.
 */

import {
  CellSet,
  cellKey,
  parseKey,
  Point3D,
  PartConstraints,
  GridConfig,
  DEFAULT_GRID
} from '../shape-program/types.js';
import {
  checkConnectedness,
  checkSupportRule,
  checkGrounded,
  getLargestComponent,
  getNeighbors
} from './constraints.js';
import { getBoundingBox } from './transforms.js';

// === TYPES ===

export type RepairStrategy =
  | "addPillars"
  | "bridgeComponents"
  | "trimHeight"
  | "trimBounds"
  | "groundModel"
  | "keepLargestComponent";

export interface RepairResult {
  cells: CellSet;
  repairsApplied: RepairStrategy[];
  cellsAdded: number;
  cellsRemoved: number;
}

// === REPAIR FUNCTIONS ===

/**
 * Add support pillars below unsupported cells
 */
export function addSupportPillars(cells: CellSet): CellSet {
  const result: CellSet = new Set(cells);
  let changed = true;

  // Iterate until no more changes (pillars may need pillars)
  while (changed) {
    changed = false;

    for (const key of Array.from(result)) {
      const p = parseKey(key);

      if (p.z > 0) {
        const belowKey = cellKey(p.x, p.y, p.z - 1);
        if (!result.has(belowKey)) {
          result.add(belowKey);
          changed = true;
        }
      }
    }
  }

  return result;
}

/**
 * Ground the model by shifting all cells so minimum z is 0
 */
export function groundModel(cells: CellSet): CellSet {
  if (cells.size === 0) return cells;

  const bbox = getBoundingBox(cells);
  if (bbox.minZ === 0) return cells;

  const result: CellSet = new Set();
  const dz = -bbox.minZ;

  for (const key of cells) {
    const p = parseKey(key);
    result.add(cellKey(p.x, p.y, p.z + dz));
  }

  return result;
}

/**
 * Keep only the largest connected component
 */
export function keepLargestComponent(cells: CellSet): CellSet {
  return getLargestComponent(cells);
}

/**
 * Bridge disconnected components using shortest paths
 * Connects smaller components to the largest one
 */
export function bridgeComponents(cells: CellSet): CellSet {
  if (cells.size === 0) return cells;

  // Find all components
  const remaining = new Set(cells);
  const components: CellSet[] = [];

  while (remaining.size > 0) {
    const component: CellSet = new Set();
    const queue: string[] = [];

    const firstKey = remaining.values().next().value;
    queue.push(firstKey);
    component.add(firstKey);
    remaining.delete(firstKey);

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

    components.push(component);
  }

  if (components.length <= 1) return cells;

  // Sort by size, largest first
  components.sort((a, b) => b.size - a.size);

  const result: CellSet = new Set(components[0]);

  // Connect each smaller component to the main one
  for (let i = 1; i < components.length; i++) {
    const bridge = findShortestBridge(result, components[i]);

    // Add bridge cells
    for (const key of bridge) {
      result.add(key);
    }

    // Add component cells
    for (const key of components[i]) {
      result.add(key);
    }
  }

  return result;
}

/**
 * Find shortest path of cells to connect two components
 * Uses 3D Manhattan distance heuristic
 */
function findShortestBridge(componentA: CellSet, componentB: CellSet): CellSet {
  let minDist = Infinity;
  let bestStart: Point3D | null = null;
  let bestEnd: Point3D | null = null;

  // Find closest pair of cells between components
  for (const keyA of componentA) {
    const pA = parseKey(keyA);
    for (const keyB of componentB) {
      const pB = parseKey(keyB);
      const dist = Math.abs(pA.x - pB.x) + Math.abs(pA.y - pB.y) + Math.abs(pA.z - pB.z);

      if (dist < minDist) {
        minDist = dist;
        bestStart = pA;
        bestEnd = pB;
      }
    }
  }

  if (!bestStart || !bestEnd) return new Set();

  // Create bridge path using 3D line
  return createBridgePath(bestStart, bestEnd);
}

/**
 * Create a path of cells between two points
 * Uses a simple step-by-step approach
 */
function createBridgePath(from: Point3D, to: Point3D): CellSet {
  const path: CellSet = new Set();

  let x = from.x;
  let y = from.y;
  let z = from.z;

  while (x !== to.x || y !== to.y || z !== to.z) {
    // Move one step closer in each dimension
    if (x < to.x) x++;
    else if (x > to.x) x--;

    if (y < to.y) y++;
    else if (y > to.y) y--;

    if (z < to.z) z++;
    else if (z > to.z) z--;

    path.add(cellKey(x, y, z));
  }

  return path;
}

/**
 * Trim cells that exceed maximum height
 */
export function trimToMaxHeight(cells: CellSet, maxHeight: number): CellSet {
  const result: CellSet = new Set();

  for (const key of cells) {
    const p = parseKey(key);
    if (p.z <= maxHeight) {
      result.add(key);
    }
  }

  return result;
}

/**
 * Trim cells that are out of grid bounds
 */
export function trimToBounds(cells: CellSet, grid: GridConfig = DEFAULT_GRID): CellSet {
  const [maxX, maxY, maxZ] = grid.maxSize;
  const result: CellSet = new Set();

  for (const key of cells) {
    const p = parseKey(key);
    if (Math.abs(p.x) <= maxX && Math.abs(p.y) <= maxY && p.z >= 0 && p.z <= maxZ) {
      result.add(key);
    }
  }

  return result;
}

// === ORCHESTRATION ===

/**
 * Apply all necessary repairs to make cells valid
 */
export function repairCells(
  cells: CellSet,
  constraints: PartConstraints,
  grid: GridConfig = DEFAULT_GRID
): RepairResult {
  let current = new Set(cells);
  const repairsApplied: RepairStrategy[] = [];
  const originalSize = cells.size;

  // 1. Trim to bounds first
  const trimmedBounds = trimToBounds(current, grid);
  if (trimmedBounds.size < current.size) {
    repairsApplied.push("trimBounds");
    current = trimmedBounds;
  }

  // 2. Trim to max height if specified
  if (constraints.maxHeight !== undefined) {
    const trimmedHeight = trimToMaxHeight(current, constraints.maxHeight);
    if (trimmedHeight.size < current.size) {
      repairsApplied.push("trimHeight");
      current = trimmedHeight;
    }
  }

  // 3. Ground the model if floating
  const groundedCheck = checkGrounded(current);
  if (!groundedCheck.passed) {
    current = groundModel(current);
    repairsApplied.push("groundModel");
  }

  // 4. Handle connectivity
  if (constraints.connected !== false) {
    const connectCheck = checkConnectedness(current);
    if (!connectCheck.passed) {
      // Try bridging first
      const bridged = bridgeComponents(current);
      const bridgeCheck = checkConnectedness(bridged);

      if (bridgeCheck.passed) {
        current = bridged;
        repairsApplied.push("bridgeComponents");
      } else {
        // Fall back to keeping largest component
        current = keepLargestComponent(current);
        repairsApplied.push("keepLargestComponent");
      }
    }
  }

  // 5. Add support pillars if needed
  if (constraints.supportRule === "strict") {
    const supportCheck = checkSupportRule(current, "strict");
    if (!supportCheck.passed) {
      current = addSupportPillars(current);
      repairsApplied.push("addPillars");
    }
  }

  // Calculate cell count changes
  const cellsAdded = Math.max(0, current.size - originalSize);
  const cellsRemoved = Math.max(0, originalSize - current.size + cellsAdded);

  return {
    cells: current,
    repairsApplied,
    cellsAdded,
    cellsRemoved
  };
}

/**
 * Quick repair - just ensure connected and grounded
 */
export function quickRepair(cells: CellSet): CellSet {
  let result = groundModel(cells);
  result = keepLargestComponent(result);
  return result;
}
