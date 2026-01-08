/**
 * Shape Program Schema Types
 *
 * Defines the structure for declarative 3D shape programs that can be
 * compiled into voxel cells for the Kadu Build Game.
 */

// === BASIC TYPES ===

export type SchemaVersion = "1.0";
export type Difficulty = "easy" | "medium" | "hard";
export type Orientation = "xz" | "xy" | "yz";
export type SupportRule = "none" | "strict" | "balanced";
export type AssemblyStrategy = "foundationFirst" | "bottomUp" | "partByPart";

// === GRID & PALETTE ===

export interface GridConfig {
  unit: number;
  maxSize: [number, number, number]; // [maxX, maxY, maxZ]
}

export interface MaterialDef {
  color: string;  // Hex color e.g. "#34d399"
  name?: string;
}

export interface Palette {
  default: string;
  materials: Record<string, MaterialDef>;
}

// === 3D POINT ===

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

// === FILL OPERATIONS (additive) ===

export interface FillRectOp {
  op: "fillRect";
  z: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
}

export interface FillBoxOp {
  op: "fillBox";
  x0: number;
  y0: number;
  z0: number;
  w: number;
  h: number;
  d: number;
}

export interface FillEllipsoidOp {
  op: "fillEllipsoid";
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface FillCylinderZOp {
  op: "fillCylinderZ";
  cx: number;
  cy: number;
  z0: number;
  height: number;
  radius: number;
}

export interface FillPolylineOp {
  op: "fillPolyline";
  points: Point3D[];
  thickness: number;
}

export interface PlaceCellsOp {
  op: "placeCells";
  cells: Point3D[];
}

// === CUT OPERATIONS (subtractive) ===

export interface CutRectOp {
  op: "cutRect";
  z: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
}

export interface CutBoxOp {
  op: "cutBox";
  x0: number;
  y0: number;
  z0: number;
  w: number;
  h: number;
  d: number;
}

export interface CutEllipsoidOp {
  op: "cutEllipsoid";
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface CutCylinderZOp {
  op: "cutCylinderZ";
  cx: number;
  cy: number;
  z0: number;
  height: number;
  radius: number;
}

// === TRANSFORM OPERATIONS ===

export interface TranslateOp {
  op: "translate";
  dx: number;
  dy: number;
  dz: number;
}

export interface MirrorOp {
  op: "mirror";
  axis: "x" | "y" | "z";
  plane: number;
}

export interface Rotate90Op {
  op: "rotate90";
  axis: "z";
  times: 1 | 2 | 3;
  pivotX?: number;
  pivotY?: number;
}

// === BOOLEAN OPERATIONS ===

export interface UnionOp {
  op: "union";
  groups: ShapeOp[][];
}

export interface DifferenceOp {
  op: "difference";
  base: ShapeOp[];
  subtract: ShapeOp[];
}

// === UNION OF ALL OPERATIONS ===

export type FillOp = FillRectOp | FillBoxOp | FillEllipsoidOp | FillCylinderZOp | FillPolylineOp | PlaceCellsOp;
export type CutOp = CutRectOp | CutBoxOp | CutEllipsoidOp | CutCylinderZOp;
export type TransformOp = TranslateOp | MirrorOp | Rotate90Op;
export type BooleanOp = UnionOp | DifferenceOp;

export type ShapeOp = FillOp | CutOp | TransformOp | BooleanOp;

// === CONSTRAINTS ===

export interface PartConstraints {
  connected?: boolean;
  supportRule?: SupportRule;
  maxOverhang?: number;
  maxHeight?: number;
  minThickness?: number;
}

// === PARTS & ATTACHMENTS ===

export interface ShapePart {
  id: string;
  label?: string;
  material?: string;
  ops: ShapeOp[];
  constraints?: PartConstraints;
}

export interface PartAttachment {
  fromPart: string;
  toPart: string;
  mode: "touch" | "overlap";
  minContacts?: number;
  preferredDirection?: "+X" | "-X" | "+Y" | "-Y" | "+Z" | "-Z";
}

// === ASSEMBLY CONFIG ===

export interface AssemblyMilestone {
  label: string;
  whenPercentPlaced?: number;
  whenPartComplete?: string;
}

export interface AssemblyConfig {
  strategy: AssemblyStrategy;
  milestones?: AssemblyMilestone[];
  batchSize?: number;
}

// === TOP-LEVEL SHAPE PROGRAM ===

export interface ShapeProgram {
  version: SchemaVersion;
  name: string;
  prompt?: string;
  difficulty?: Difficulty;
  grid?: GridConfig;
  palette?: Palette;
  parts: ShapePart[];
  attachments?: PartAttachment[];
  assembly?: AssemblyConfig;
}

// === COMPILER OUTPUT TYPES ===

export interface CompiledCell {
  x: number;
  y: number;
  z: number;
  material?: string;
  orientation?: Orientation;
}

export interface CompilerStats {
  pieceCount: number;
  bbox: { x: number; y: number; z: number };
  partsCompiled: number;
  repairsApplied: number;
  constraintViolations: string[];
}

export interface CompilerOutput {
  cells: CompiledCell[];
  steps: CompiledCell[];
  stats: CompilerStats;
  warnings: string[];
}

// === TYPE GUARDS ===

export function isFillOp(op: ShapeOp): op is FillOp {
  return ["fillRect", "fillBox", "fillEllipsoid", "fillCylinderZ", "fillPolyline", "placeCells"].includes(op.op);
}

export function isCutOp(op: ShapeOp): op is CutOp {
  return ["cutRect", "cutBox", "cutEllipsoid", "cutCylinderZ"].includes(op.op);
}

export function isTransformOp(op: ShapeOp): op is TransformOp {
  return ["translate", "mirror", "rotate90"].includes(op.op);
}

export function isBooleanOp(op: ShapeOp): op is BooleanOp {
  return ["union", "difference"].includes(op.op);
}

// === HELPER TYPES ===

export type CellSet = Set<string>;  // "x,y,z" keys
export type CellMaterialMap = Map<string, string>;  // cell key -> material ID

export function cellKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseKey(key: string): Point3D {
  const [x, y, z] = key.split(',').map(Number);
  return { x, y, z };
}

// === DEFAULT VALUES ===

export const DEFAULT_GRID: GridConfig = {
  unit: 1,
  maxSize: [16, 16, 20]
};

export const DEFAULT_PALETTE: Palette = {
  default: "primary",
  materials: {
    primary: { color: "#60a5fa", name: "Blue" },
    accent: { color: "#f472b6", name: "Pink" },
    highlight: { color: "#fbbf24", name: "Yellow" }
  }
};

export const DEFAULT_CONSTRAINTS: PartConstraints = {
  connected: true,
  supportRule: "balanced"
};
