/**
 * Primitive Compilers
 *
 * Functions to compile fill and cut operations into cell sets.
 */

import {
  CellSet,
  cellKey,
  parseKey,
  Point3D,
  FillRectOp,
  FillBoxOp,
  FillEllipsoidOp,
  FillCylinderZOp,
  FillPolylineOp,
  PlaceCellsOp,
  FillNoiseOp,
  FillMetaballsOp,
  AddSpikesOp,
  ErodeOp,
  DilateOp,
  AddTextureOp,
  CutRectOp,
  CutBoxOp,
  CutEllipsoidOp,
  CutCylinderZOp
} from '../shape-program/types.js';

// === SIMPLEX NOISE IMPLEMENTATION ===
// Simplified 3D noise for organic shapes

class SimplexNoise {
  private perm: number[];
  private grad3: number[][];
  
  constructor(seed: number = 0) {
    this.grad3 = [
      [1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],
      [1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],
      [0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]
    ];
    
    const p: number[] = [];
    for (let i = 0; i < 256; i++) {
      p[i] = i;
    }
    
    // Shuffle with seed
    let n = 256;
    let random = this.seededRandom(seed);
    while (n > 1) {
      const k = Math.floor(random() * n);
      n--;
      [p[n], p[k]] = [p[k], p[n]];
    }
    
    this.perm = new Array(512);
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }
  }
  
  private seededRandom(seed: number) {
    return () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
  }
  
  private dot(g: number[], x: number, y: number, z: number): number {
    return g[0] * x + g[1] * y + g[2] * z;
  }
  
  noise3D(x: number, y: number, z: number): number {
    // Skew input space
    const F3 = 1/3;
    const G3 = 1/6;
    
    const s = (x + y + z) * F3;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const k = Math.floor(z + s);
    
    const t = (i + j + k) * G3;
    const X0 = i - t;
    const Y0 = j - t;
    const Z0 = k - t;
    const x0 = x - X0;
    const y0 = y - Y0;
    const z0 = z - Z0;
    
    // Determine simplex
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1=1; j1=0; k1=0; i2=1; j2=1; k2=0; }
      else if (x0 >= z0) { i1=1; j1=0; k1=0; i2=1; j2=0; k2=1; }
      else { i1=0; j1=0; k1=1; i2=1; j2=0; k2=1; }
    } else {
      if (y0 < z0) { i1=0; j1=0; k1=1; i2=0; j2=1; k2=1; }
      else if (x0 < z0) { i1=0; j1=1; k1=0; i2=0; j2=1; k2=1; }
      else { i1=0; j1=1; k1=0; i2=1; j2=1; k2=0; }
    }
    
    const x1 = x0 - i1 + G3;
    const y1 = y0 - j1 + G3;
    const z1 = z0 - k1 + G3;
    const x2 = x0 - i2 + 2*G3;
    const y2 = y0 - j2 + 2*G3;
    const z2 = z0 - k2 + 2*G3;
    const x3 = x0 - 1 + 3*G3;
    const y3 = y0 - 1 + 3*G3;
    const z3 = z0 - 1 + 3*G3;
    
    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;
    
    let n0 = 0, n1 = 0, n2 = 0, n3 = 0;
    
    let t0 = 0.6 - x0*x0 - y0*y0 - z0*z0;
    if (t0 >= 0) {
      const gi0 = this.perm[ii + this.perm[jj + this.perm[kk]]] % 12;
      t0 *= t0;
      n0 = t0 * t0 * this.dot(this.grad3[gi0], x0, y0, z0);
    }
    
    let t1 = 0.6 - x1*x1 - y1*y1 - z1*z1;
    if (t1 >= 0) {
      const gi1 = this.perm[ii + i1 + this.perm[jj + j1 + this.perm[kk + k1]]] % 12;
      t1 *= t1;
      n1 = t1 * t1 * this.dot(this.grad3[gi1], x1, y1, z1);
    }
    
    let t2 = 0.6 - x2*x2 - y2*y2 - z2*z2;
    if (t2 >= 0) {
      const gi2 = this.perm[ii + i2 + this.perm[jj + j2 + this.perm[kk + k2]]] % 12;
      t2 *= t2;
      n2 = t2 * t2 * this.dot(this.grad3[gi2], x2, y2, z2);
    }
    
    let t3 = 0.6 - x3*x3 - y3*y3 - z3*z3;
    if (t3 >= 0) {
      const gi3 = this.perm[ii + 1 + this.perm[jj + 1 + this.perm[kk + 1]]] % 12;
      t3 *= t3;
      n3 = t3 * t3 * this.dot(this.grad3[gi3], x3, y3, z3);
    }
    
    // Scale to [0, 1]
    return (32 * (n0 + n1 + n2 + n3) + 1) / 2;
  }
}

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

// === NEW ORGANIC SHAPE OPERATIONS ===

/**
 * Fill with 3D noise for organic, natural-looking shapes
 * Creates blob-like forms with natural variation
 */
export function compileFillNoise(op: FillNoiseOp): CellSet {
  const cells: CellSet = new Set();
  const { cx, cy, cz, radius, noiseScale, threshold, seed = 42 } = op;
  
  if (radius <= 0) return cells;
  
  const noise = new SimplexNoise(seed);
  const r = Math.ceil(radius * 1.5); // Slightly larger bounds for noise variation
  
  for (let x = cx - r; x <= cx + r; x++) {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let z = cz - r; z <= cz + r; z++) {
        // Distance from center (normalized)
        const dx = (x - cx) / radius;
        const dy = (y - cy) / radius;
        const dz = (z - cz) / radius;
        const dist = Math.sqrt(dx*dx + dy*dy + dz*dz);
        
        // Base sphere falloff
        const sphereFalloff = Math.max(0, 1 - dist);
        
        // Add noise variation
        const noiseValue = noise.noise3D(x * noiseScale, y * noiseScale, z * noiseScale);
        
        // Combine: sphere shape + noise displacement
        const value = sphereFalloff + (noiseValue - 0.5) * 0.5;
        
        if (value > threshold) {
          cells.add(cellKey(Math.round(x), Math.round(y), Math.round(z)));
        }
      }
    }
  }
  
  return cells;
}

/**
 * Fill using metaballs for smooth organic blob shapes
 * Multiple spheres that blend together smoothly
 */
export function compileFillMetaballs(op: FillMetaballsOp): CellSet {
  const cells: CellSet = new Set();
  const { centers, radii, threshold } = op;
  
  if (centers.length === 0 || centers.length !== radii.length) return cells;
  
  // Find bounding box
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  
  centers.forEach((c, i) => {
    const r = radii[i];
    minX = Math.min(minX, c.x - r - 1);
    maxX = Math.max(maxX, c.x + r + 1);
    minY = Math.min(minY, c.y - r - 1);
    maxY = Math.max(maxY, c.y + r + 1);
    minZ = Math.min(minZ, c.z - r - 1);
    maxZ = Math.max(maxZ, c.z + r + 1);
  });
  
  for (let x = Math.floor(minX); x <= Math.ceil(maxX); x++) {
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      for (let z = Math.floor(minZ); z <= Math.ceil(maxZ); z++) {
        // Calculate metaball field value
        let fieldValue = 0;
        
        for (let i = 0; i < centers.length; i++) {
          const c = centers[i];
          const r = radii[i];
          const dx = x - c.x;
          const dy = y - c.y;
          const dz = z - c.z;
          const distSq = dx*dx + dy*dy + dz*dz;
          
          // Metaball formula: r² / dist²
          if (distSq > 0) {
            fieldValue += (r * r) / distSq;
          } else {
            fieldValue += 1000; // At center, definitely inside
          }
        }
        
        if (fieldValue >= threshold) {
          cells.add(cellKey(x, y, z));
        }
      }
    }
  }
  
  return cells;
}

/**
 * Add spikes/protrusions radiating from a center point
 */
export function compileAddSpikes(op: AddSpikesOp): CellSet {
  const cells: CellSet = new Set();
  const { baseCenter, baseRadius, spikeCount, spikeHeight, spikeRadius, distribution } = op;
  
  const noise = new SimplexNoise(Date.now());
  
  for (let i = 0; i < spikeCount; i++) {
    let direction: Point3D;
    
    if (distribution === "radial") {
      // Evenly distributed around equator
      const angle = (i / spikeCount) * Math.PI * 2;
      direction = {
        x: Math.cos(angle),
        y: Math.sin(angle),
        z: 0.3 + noise.noise3D(i, 0, 0) * 0.4
      };
    } else if (distribution === "top") {
      // Pointing upward with some spread
      const angle = (i / spikeCount) * Math.PI * 2;
      const spread = 0.3;
      direction = {
        x: Math.cos(angle) * spread,
        y: Math.sin(angle) * spread,
        z: 1
      };
    } else {
      // Random distribution
      const theta = noise.noise3D(i, 0, 0) * Math.PI * 2;
      const phi = noise.noise3D(0, i, 0) * Math.PI;
      direction = {
        x: Math.sin(phi) * Math.cos(theta),
        y: Math.sin(phi) * Math.sin(theta),
        z: Math.cos(phi)
      };
    }
    
    // Normalize direction
    const len = Math.sqrt(direction.x**2 + direction.y**2 + direction.z**2);
    direction.x /= len;
    direction.y /= len;
    direction.z /= len;
    
    // Create spike as polyline from base surface to tip
    const startPoint: Point3D = {
      x: baseCenter.x + direction.x * baseRadius,
      y: baseCenter.y + direction.y * baseRadius,
      z: baseCenter.z + direction.z * baseRadius
    };
    
    const endPoint: Point3D = {
      x: startPoint.x + direction.x * spikeHeight,
      y: startPoint.y + direction.y * spikeHeight,
      z: startPoint.z + direction.z * spikeHeight
    };
    
    // Add spike cells using polyline
    const spikeCells = compileFillPolyline({
      op: "fillPolyline",
      points: [startPoint, endPoint],
      thickness: spikeRadius
    });
    
    for (const key of spikeCells) {
      cells.add(key);
    }
  }
  
  return cells;
}

/**
 * Erode shape by removing cells with few neighbors
 */
export function compileErode(current: CellSet, op: ErodeOp): CellSet {
  let result = new Set(current);
  
  for (let iter = 0; iter < op.iterations; iter++) {
    const toRemove: string[] = [];
    
    for (const key of result) {
      const { x, y, z } = parseKey(key);
      
      // Count neighbors
      let neighborCount = 0;
      const neighbors = [
        [1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]
      ];
      
      for (const [dx, dy, dz] of neighbors) {
        if (result.has(cellKey(x + dx, y + dy, z + dz))) {
          neighborCount++;
        }
      }
      
      // Remove cells with less than 3 neighbors (exposed)
      if (neighborCount < 3) {
        toRemove.push(key);
      }
    }
    
    for (const key of toRemove) {
      result.delete(key);
    }
  }
  
  return result;
}

/**
 * Dilate shape by adding cells around existing ones
 */
export function compileDilate(current: CellSet, op: DilateOp): CellSet {
  let result = new Set(current);
  
  for (let iter = 0; iter < op.iterations; iter++) {
    const toAdd: string[] = [];
    
    for (const key of result) {
      const { x, y, z } = parseKey(key);
      
      // Add all neighbors
      const neighbors = [
        [1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]
      ];
      
      for (const [dx, dy, dz] of neighbors) {
        const nz = z + dz;
        if (nz >= 0) { // Don't dilate below ground
          toAdd.push(cellKey(x + dx, y + dy, nz));
        }
      }
    }
    
    for (const key of toAdd) {
      result.add(key);
    }
  }
  
  return result;
}

/**
 * Add surface texture by modifying edge cells
 */
export function compileAddTexture(current: CellSet, op: AddTextureOp): CellSet {
  const { style, intensity, scale } = op;
  const result = new Set(current);
  const noise = new SimplexNoise(42);
  
  // Find surface cells (cells with at least one empty neighbor)
  const surfaceCells: string[] = [];
  
  for (const key of result) {
    const { x, y, z } = parseKey(key);
    const neighbors = [
      [1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]
    ];
    
    for (const [dx, dy, dz] of neighbors) {
      if (!result.has(cellKey(x + dx, y + dy, z + dz))) {
        surfaceCells.push(key);
        break;
      }
    }
  }
  
  // Apply texture based on style
  for (const key of surfaceCells) {
    const { x, y, z } = parseKey(key);
    
    let shouldModify = false;
    
    switch (style) {
      case "bumpy":
        // Random bumps
        shouldModify = noise.noise3D(x * scale, y * scale, z * scale) > (1 - intensity);
        break;
        
      case "ridged":
        // Horizontal ridges
        shouldModify = Math.sin(z * scale) > (1 - intensity * 2);
        break;
        
      case "spotted":
        // Regular spots
        const spotValue = noise.noise3D(x * scale * 0.5, y * scale * 0.5, z * scale * 0.5);
        shouldModify = spotValue > 0.7 && spotValue < 0.8;
        break;
        
      case "striped":
        // Vertical stripes
        shouldModify = Math.sin(x * scale + y * scale) > (1 - intensity);
        break;
    }
    
    if (shouldModify) {
      // Add or remove cell to create texture
      const neighbors = [
        [1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]
      ];
      
      // Find an empty neighbor direction and add a cell there
      for (const [dx, dy, dz] of neighbors) {
        const nKey = cellKey(x + dx, y + dy, z + dz);
        if (!result.has(nKey) && z + dz >= 0) {
          result.add(nKey);
          break;
        }
      }
    }
  }
  
  return result;
}
