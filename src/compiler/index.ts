/**
 * Shape Program Compiler
 *
 * Main entry point for compiling Shape Programs into cells and assembly steps.
 */

import {
  ShapeProgram,
  ShapePart,
  ShapeOp,
  CellSet,
  CellMaterialMap,
  CompiledCell,
  CompilerOutput,
  CompilerStats,
  PartConstraints,
  GridConfig,
  DEFAULT_GRID,
  DEFAULT_CONSTRAINTS,
  cellKey,
  parseKey,
  isFillOp,
  isCutOp,
  isTransformOp,
  isBooleanOp,
  isModifyOp,
  AddSpikesOp,
  ErodeOp,
  DilateOp,
  AddTextureOp
} from '../shape-program/types.js';

import {
  compileFillRect,
  compileFillBox,
  compileFillEllipsoid,
  compileFillCylinderZ,
  compileFillPolyline,
  compilePlaceCells,
  compileFillNoise,
  compileFillMetaballs,
  compileAddSpikes,
  compileErode,
  compileDilate,
  compileAddTexture,
  compileCutRect,
  compileCutBox,
  compileCutEllipsoid,
  compileCutCylinderZ,
  setUnion
} from './primitives.js';

import {
  applyTranslate,
  applyMirror,
  applyRotate90,
  getBoundingBox,
  centerXY,
  groundCells
} from './transforms.js';

import {
  checkAllConstraints,
  getLargestComponent
} from './constraints.js';

import {
  repairCells,
  RepairResult
} from './repair.js';

import {
  generateAssemblySteps,
  cellSetToCompiled
} from './assembly.js';

// === MAIN COMPILER ===

/**
 * Compile a Shape Program into cells and assembly steps
 */
export function compileShapeProgram(program: ShapeProgram): CompilerOutput {
  const warnings: string[] = [];
  const grid = program.grid || DEFAULT_GRID;
  let repairsApplied = 0;
  const constraintViolations: string[] = [];

  // 1. Compile each part
  const compiledParts = new Map<string, CellSet>();
  const partMaterials = new Map<string, string>();

  for (const part of program.parts) {
    try {
      const partCells = compilePart(part, grid);
      compiledParts.set(part.id, partCells);
      partMaterials.set(part.id, part.material || "default");
    } catch (error: any) {
      warnings.push(`Failed to compile part "${part.id}": ${error.message}`);
    }
  }

  // 2. Merge all parts
  let allCells: CellSet = new Set();
  const cellMaterials: CellMaterialMap = new Map();

  for (const [partId, cells] of compiledParts) {
    const material = partMaterials.get(partId) || "default";

    for (const key of cells) {
      allCells.add(key);
      cellMaterials.set(key, material);
    }
  }

  if (allCells.size === 0) {
    warnings.push("No cells generated from shape program");
    return createEmptyOutput(warnings);
  }

  // 3. Post-process: center and ground
  allCells = centerXY(allCells);
  allCells = groundCells(allCells);

  // 4. Determine constraints
  const constraints: PartConstraints = {
    ...DEFAULT_CONSTRAINTS,
    ...(program.parts[0]?.constraints || {})
  };

  // 5. Check constraints
  const constraintCheck = checkAllConstraints(allCells, constraints, grid);
  if (!constraintCheck.passed) {
    constraintViolations.push(...constraintCheck.violations);

    // 6. Attempt repair
    const repairResult = repairCells(allCells, constraints, grid);
    allCells = repairResult.cells;
    repairsApplied = repairResult.repairsApplied.length;

    if (repairResult.repairsApplied.length > 0) {
      warnings.push(`Applied repairs: ${repairResult.repairsApplied.join(", ")}`);
    }
  }

  // 7. Generate assembly steps
  const assemblyStrategy = program.assembly?.strategy || "foundationFirst";
  const steps = generateAssemblySteps(allCells, {
    strategy: assemblyStrategy,
    supportRule: constraints.supportRule || "balanced"
  });

  // 8. Convert to compiled cells (with materials)
  const cells = cellSetToCompiled(allCells).map(cell => ({
    ...cell,
    material: cellMaterials.get(cellKey(cell.x, cell.y, cell.z))
  }));

  // 9. Calculate stats
  const bbox = getBoundingBox(allCells);
  const stats: CompilerStats = {
    pieceCount: cells.length,
    bbox: {
      x: bbox.maxX - bbox.minX + 1,
      y: bbox.maxY - bbox.minY + 1,
      z: bbox.maxZ - bbox.minZ + 1
    },
    partsCompiled: compiledParts.size,
    repairsApplied,
    constraintViolations
  };

  return {
    cells,
    steps,
    stats,
    warnings
  };
}

/**
 * Compile a single part into a cell set
 */
function compilePart(part: ShapePart, grid: GridConfig): CellSet {
  let cells: CellSet = new Set();

  for (const op of part.ops) {
    cells = compileOp(op, cells, grid);
  }

  return cells;
}

/**
 * Compile a single operation
 */
function compileOp(op: ShapeOp, current: CellSet, grid: GridConfig): CellSet {
  // Fill operations (additive)
  if (isFillOp(op)) {
    let newCells: CellSet;

    switch (op.op) {
      case "fillRect":
        newCells = compileFillRect(op);
        break;
      case "fillBox":
        newCells = compileFillBox(op);
        break;
      case "fillEllipsoid":
        newCells = compileFillEllipsoid(op);
        break;
      case "fillCylinderZ":
        newCells = compileFillCylinderZ(op);
        break;
      case "fillPolyline":
        newCells = compileFillPolyline(op);
        break;
      case "placeCells":
        newCells = compilePlaceCells(op);
        break;
      case "fillNoise":
        newCells = compileFillNoise(op);
        break;
      case "fillMetaballs":
        newCells = compileFillMetaballs(op);
        break;
      default:
        throw new Error(`Unknown fill operation: ${(op as any).op}`);
    }

    return setUnion(current, newCells);
  }

  // Cut operations (subtractive)
  if (isCutOp(op)) {
    switch (op.op) {
      case "cutRect":
        return compileCutRect(current, op);
      case "cutBox":
        return compileCutBox(current, op);
      case "cutEllipsoid":
        return compileCutEllipsoid(current, op);
      case "cutCylinderZ":
        return compileCutCylinderZ(current, op);
      default:
        throw new Error(`Unknown cut operation: ${(op as any).op}`);
    }
  }

  // Modify operations (operate on current cells)
  if (isModifyOp(op)) {
    switch (op.op) {
      case "erode":
        return compileErode(current, op as ErodeOp);
      case "dilate":
        return compileDilate(current, op as DilateOp);
      case "addTexture":
        return compileAddTexture(current, op as AddTextureOp);
      case "addSpikes": {
        const newCells = compileAddSpikes(op as AddSpikesOp);
        return setUnion(current, newCells);
      }
      default:
        throw new Error(`Unknown modify operation: ${(op as any).op}`);
    }
  }

  // Transform operations
  if (isTransformOp(op)) {
    switch (op.op) {
      case "translate":
        return applyTranslate(current, op);
      case "mirror":
        return applyMirror(current, op);
      case "rotate90":
        return applyRotate90(current, op);
      default:
        throw new Error(`Unknown transform operation: ${(op as any).op}`);
    }
  }

  // Boolean operations
  if (isBooleanOp(op)) {
    switch (op.op) {
      case "union": {
        let result: CellSet = new Set();
        for (const group of op.groups) {
          let groupCells: CellSet = new Set();
          for (const subOp of group) {
            groupCells = compileOp(subOp, groupCells, grid);
          }
          result = setUnion(result, groupCells);
        }
        return setUnion(current, result);
      }
      case "difference": {
        let baseCells: CellSet = new Set();
        for (const subOp of op.base) {
          baseCells = compileOp(subOp, baseCells, grid);
        }
        let subtractCells: CellSet = new Set();
        for (const subOp of op.subtract) {
          subtractCells = compileOp(subOp, subtractCells, grid);
        }
        // Remove subtract from base, then union with current
        const result: CellSet = new Set();
        for (const key of baseCells) {
          if (!subtractCells.has(key)) {
            result.add(key);
          }
        }
        return setUnion(current, result);
      }
      default:
        throw new Error(`Unknown boolean operation: ${(op as any).op}`);
    }
  }

  throw new Error(`Unknown operation type: ${(op as any).op}`);
}

/**
 * Create empty compiler output
 */
function createEmptyOutput(warnings: string[]): CompilerOutput {
  return {
    cells: [],
    steps: [],
    stats: {
      pieceCount: 0,
      bbox: { x: 0, y: 0, z: 0 },
      partsCompiled: 0,
      repairsApplied: 0,
      constraintViolations: []
    },
    warnings
  };
}

// === VALIDATION ===

/**
 * Validate a Shape Program without compiling
 */
export function validateShapeProgram(program: ShapeProgram): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  // Check version
  if (program.version !== "1.0") {
    errors.push(`Unsupported schema version: ${program.version}`);
  }

  // Check name
  if (!program.name || typeof program.name !== "string") {
    errors.push("Missing or invalid name");
  }

  // Check parts
  if (!Array.isArray(program.parts) || program.parts.length === 0) {
    errors.push("No parts defined");
  } else {
    for (const part of program.parts) {
      if (!part.id) {
        errors.push("Part missing id");
      }
      if (!Array.isArray(part.ops) || part.ops.length === 0) {
        errors.push(`Part "${part.id}" has no operations`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

// === EXPORTS ===

export {
  compileFillRect,
  compileFillBox,
  compileFillEllipsoid,
  compileFillCylinderZ,
  compileFillPolyline,
  compilePlaceCells
} from './primitives.js';

export {
  applyTranslate,
  applyMirror,
  applyRotate90,
  getBoundingBox
} from './transforms.js';

export {
  checkAllConstraints,
  checkConnectedness,
  checkSupportRule
} from './constraints.js';

export {
  repairCells,
  addSupportPillars,
  bridgeComponents
} from './repair.js';

export {
  generateAssemblySteps,
  cellSetToCompiled
} from './assembly.js';
