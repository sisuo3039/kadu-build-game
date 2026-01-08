/**
 * Assembly Step Generator
 *
 * Generates an ordered sequence of cells for step-by-step assembly
 * that ensures each piece can be physically placed.
 */

import {
  CellSet,
  cellKey,
  parseKey,
  Point3D,
  CompiledCell,
  AssemblyStrategy,
  SupportRule,
  Orientation
} from '../shape-program/types.js';
import { countNeighbors, countSideNeighbors } from './constraints.js';

// === TYPES ===

export interface AssemblyConfig {
  strategy: AssemblyStrategy;
  supportRule: SupportRule;
  batchSize: number;
}

const DEFAULT_CONFIG: AssemblyConfig = {
  strategy: "foundationFirst",
  supportRule: "balanced",
  batchSize: 1
};

// === MAIN GENERATOR ===

/**
 * Generate assembly steps from a cell set
 */
export function generateAssemblySteps(
  cells: CellSet,
  config: Partial<AssemblyConfig> = {}
): CompiledCell[] {
  const fullConfig: AssemblyConfig = { ...DEFAULT_CONFIG, ...config };

  switch (fullConfig.strategy) {
    case "foundationFirst":
      return foundationFirstStrategy(cells, fullConfig);
    case "bottomUp":
      return bottomUpStrategy(cells, fullConfig);
    case "partByPart":
      return bottomUpStrategy(cells, fullConfig); // Same for now
    default:
      return foundationFirstStrategy(cells, fullConfig);
  }
}

/**
 * Foundation First Strategy
 *
 * 1. Place all z=0 cells first (foundation)
 * 2. Then build upward, prioritizing cells with most support
 */
function foundationFirstStrategy(cells: CellSet, config: AssemblyConfig): CompiledCell[] {
  const steps: CompiledCell[] = [];
  const placed: CellSet = new Set();
  const remaining = new Set(cells);

  // Sort cells by z, then by neighbor count for tie-breaking
  const sortedCells = Array.from(cells)
    .map(key => ({ key, ...parseKey(key) }))
    .sort((a, b) => {
      // First by z level
      if (a.z !== b.z) return a.z - b.z;
      // Then by neighbor count (more neighbors = more stable)
      const aNeighbors = countNeighbors(a.x, a.y, a.z, cells);
      const bNeighbors = countNeighbors(b.x, b.y, b.z, cells);
      return bNeighbors - aNeighbors;
    });

  // Place foundation (z=0) first
  for (const cell of sortedCells) {
    if (cell.z === 0) {
      steps.push(createCompiledCell(cell.x, cell.y, cell.z, cells));
      placed.add(cell.key);
      remaining.delete(cell.key);
    }
  }

  // Build upward using greedy approach
  while (remaining.size > 0) {
    let bestCell: { x: number; y: number; z: number; key: string } | null = null;
    let bestScore = -Infinity;

    for (const key of remaining) {
      const p = parseKey(key);

      // Check if placeable
      if (!isPlaceable(p.x, p.y, p.z, placed, config.supportRule)) {
        continue;
      }

      // Calculate score
      const score = computePlaceabilityScore(p.x, p.y, p.z, placed, cells);

      if (score > bestScore) {
        bestScore = score;
        bestCell = { ...p, key };
      }
    }

    if (bestCell) {
      steps.push(createCompiledCell(bestCell.x, bestCell.y, bestCell.z, cells));
      placed.add(bestCell.key);
      remaining.delete(bestCell.key);
    } else {
      // No placeable cell found, force place one (fallback)
      const fallbackKey = remaining.values().next().value;
      const fp = parseKey(fallbackKey);
      steps.push(createCompiledCell(fp.x, fp.y, fp.z, cells));
      placed.add(fallbackKey);
      remaining.delete(fallbackKey);
    }
  }

  return steps;
}

/**
 * Bottom Up Strategy
 *
 * Simply place cells from bottom to top, left to right
 */
function bottomUpStrategy(cells: CellSet, config: AssemblyConfig): CompiledCell[] {
  const cellArray = Array.from(cells)
    .map(key => ({ key, ...parseKey(key) }))
    .sort((a, b) => {
      // Sort by z, then x, then y
      if (a.z !== b.z) return a.z - b.z;
      if (a.x !== b.x) return a.x - b.x;
      return a.y - b.y;
    });

  return cellArray.map(c => createCompiledCell(c.x, c.y, c.z, cells));
}

// === HELPER FUNCTIONS ===

/**
 * Check if a cell can be placed given current state
 */
function isPlaceable(
  x: number,
  y: number,
  z: number,
  placed: CellSet,
  supportRule: SupportRule
): boolean {
  // Ground level is always placeable if it's connected
  if (z === 0) {
    // First cell or connected to existing
    if (placed.size === 0) return true;
    return countNeighbors(x, y, z, placed) > 0;
  }

  // Check support
  const belowKey = cellKey(x, y, z - 1);
  const hasBelow = placed.has(belowKey);

  if (supportRule === "strict") {
    return hasBelow;
  }

  // Balanced: allow if has support OR has 2+ side neighbors already placed
  if (hasBelow) return true;

  const sideNeighbors = countSideNeighbors(x, y, z, placed);
  return sideNeighbors >= 2;
}

/**
 * Compute a score for how good a cell is to place next
 * Higher score = better candidate
 */
function computePlaceabilityScore(
  x: number,
  y: number,
  z: number,
  placed: CellSet,
  allCells: CellSet
): number {
  let score = 0;

  // Prefer cells with more placed neighbors (stability)
  score += countNeighbors(x, y, z, placed) * 10;

  // Prefer lower z (build from bottom)
  score -= z * 2;

  // Prefer cells that will enable more placements
  const potentialFutureNeighbors = countNeighbors(x, y, z, allCells) - countNeighbors(x, y, z, placed);
  score += potentialFutureNeighbors * 5;

  // Prefer cells with support below
  const belowKey = cellKey(x, y, z - 1);
  if (placed.has(belowKey)) {
    score += 15;
  }

  return score;
}

/**
 * Create a compiled cell with orientation
 */
function createCompiledCell(x: number, y: number, z: number, allCells: CellSet): CompiledCell {
  return {
    x,
    y,
    z,
    orientation: computeOrientation(x, y, z)
  };
}

/**
 * Compute orientation using 3D checkerboard pattern
 * Ensures adjacent Kadu pieces interlock properly
 */
function computeOrientation(x: number, y: number, z: number): Orientation {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z);
  const mod = sum % 3;

  switch (mod) {
    case 0: return "xy";
    case 1: return "yz";
    case 2: return "xz";
    default: return "xy";
  }
}

/**
 * Batch steps together for faster assembly animation
 */
export function batchSteps(steps: CompiledCell[], batchSize: number): CompiledCell[][] {
  if (batchSize <= 1) {
    return steps.map(s => [s]);
  }

  const batches: CompiledCell[][] = [];

  for (let i = 0; i < steps.length; i += batchSize) {
    batches.push(steps.slice(i, i + batchSize));
  }

  return batches;
}

/**
 * Convert cell set to compiled cells array
 */
export function cellSetToCompiled(cells: CellSet): CompiledCell[] {
  const result: CompiledCell[] = [];

  for (const key of cells) {
    const p = parseKey(key);
    result.push({
      x: p.x,
      y: p.y,
      z: p.z,
      orientation: computeOrientation(p.x, p.y, p.z)
    });
  }

  return result;
}
