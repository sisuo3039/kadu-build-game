# Kadu Build Game — Shape Program Schema + Compiler Plan (Detailed, Single-Doc)

> Goal: Convert a user prompt (e.g., “lion”, “ship”, “rainbow mat”, “SpongeBob-like square character”) into a **buildable structure** made from **one repeated Kadu-like piece**, along with a **step-by-step assembly plan** that is stable and fun.
>
> This doc defines:
> 1) A **Shape Program JSON schema** (what the “planner” outputs)  
> 2) A **compiler pipeline** (how you convert it into discrete pieces)  
> 3) A **sharp representation** for the Kadu-like piece + **all allowed connections**, including 2-piece connections and 2D planar tiling  
> 4) Assembly ordering + physics validation hooks (Rapier-ready)

---

## 0) Terminology & Core Idea

- **Piece**: one identical “Kadu-like” building unit.
- **Cell**: an integer grid position \((x,y,z)\in\mathbb{Z}^3\) where one piece can be placed.
- **Adjacency / Connection**: two pieces connect if they occupy neighboring cells in one of the 6 axis directions.
- **Shape Program**: a small, structured JSON “recipe” describing parts + primitives + constraints; the compiler turns it into cells.

You should NOT ask an LLM to output 200+ coordinates.  
Instead, ask it to output a compact program that is:
- constrained,
- verifiable,
- compilable into a connected, stable build.

---

## 1) Kadu-like Piece: Sharp Representation

### 1.1 Piece geometry (conceptual)
A Kadu-like piece can be idealized as:
- A 3D **plus/cross** body (like a “+” shape extruded in Z),
- with a center “hub” area (often a hole in real toys; we represent it as the piece’s center).

For digital assembly logic, you do NOT need exact plastic geometry.
You need:
- **Occupancy**: one piece occupies one grid cell.
- **Connectors**: each piece can connect to neighbors in 6 directions.

### 1.2 Discrete connection model (the important part)
Each placed piece at cell \(c=(x,y,z)\) exposes 6 connection directions:

\[
D = \{ +X, -X, +Y, -Y, +Z, -Z \}
\]

Define neighbor function:
\[
n(c, +X) = (x+1, y, z),\quad n(c, -X) = (x-1, y, z)
\]
\[
n(c, +Y) = (x, y+1, z),\quad n(c, -Y) = (x, y-1, z)
\]
\[
n(c, +Z) = (x, y, z+1),\quad n(c, -Z) = (x, y, z-1)
\]

**Primary rule (connectivity):**
Two pieces connect iff their cells differ by Manhattan distance 1:
\[
|x_1-x_2| + |y_1-y_2| + |z_1-z_2| = 1
\]

This rule supports:
- **2-piece connection** (any axis)
- **2D planar mats** (all pieces at same z)
- **3D stacks and sculptures**

---

## 2) “All Possible Ways to Construct” (Connection Cases)

> In real Kadu, there are many physical interlocks; for a game engine you want a **complete, unambiguous set of digital connections**.
> The following covers all combinatorial build types you need.

### 2.1 Two-piece connections (minimum viable)
Two pieces can connect in exactly **6 ways** (one per axis direction):

1. **X-axis neighbor**: \((x,y,z)\) + \((x+1,y,z)\)  
2. **X-axis neighbor (reverse)**: \((x,y,z)\) + \((x-1,y,z)\)  
3. **Y-axis neighbor**: \((x,y,z)\) + \((x,y+1,z)\)  
4. **Y-axis neighbor (reverse)**: \((x,y,z)\) + \((x,y-1,z)\)  
5. **Z-axis neighbor**: \((x,y,z)\) + \((x,y,z+1)\)  (stack up)
6. **Z-axis neighbor (reverse)**: \((x,y,z)\) + \((x,y,z-1)\)

That is already enough to reproduce:
- the **2D rainbow mat** style builds (all neighbors in X/Y)
- towers/trees (neighbors in Z)
- complex sculptures (mixed axes)

### 2.2 2D “mat” / plate construction (like the rainbow grid)
A **2D plate** is any connected set of cells where \(z\) is constant:
\[
S = \{(x,y,z_0)\}
\]
Connected via X/Y adjacency.

Examples:
- Rectangle: all \((x,y,z_0)\) with \(x\in[0..W-1]\), \(y\in[0..H-1]\)
- Rings / frames: remove inner rectangle.

### 2.3 3D construction (volumes)
A **3D volume** is any connected set across multiple z layers.
Typical patterns:
- **Columns**: fixed (x,y), varying z
- **Walls**: vary (x,z) or (y,z)
- **Solids**: fill a 3D bounding box region

### 2.4 Cube constructions (important clarification)
In a grid-cell model, a “cube” can mean two different things:

**A) Cube as a 3D solid block** (filled volume)
- A 2×2×2 cube requires 8 cells (8 pieces)
- A 3×3×3 cube requires 27 cells (27 pieces)

**B) Cube as a “hollow shell”**
- A 2×2×2 shell still uses 8 (no interior)
- Larger shells use fewer than full volume.

**Note on “6 pieces build a cube”:**
Some toys allow special interlocks that create a cube-like visual with fewer pieces by wrapping/offsetting.
In a grid-cell abstraction, the most consistent way is:
- treat “cube” as either **solid** or **shell**.
If you want the “6-piece cube illusion”, implement it as a **template** (see §6.4) that places 6 pieces on the 6 faces of a 1×1×1 void (a “voxel shell”), but it will not be a filled cube.

### 2.5 Optional advanced connections (only if you want more realism)
If you later want more “physical-like” richness, you can add:
- **Half-offset placements** (cells at half-grid steps)
- **Diagonal bracing** (edge/vertex connections)
These complicate everything (collision, snapping, assembly order). For a hackathon, keep the 6-neighbor model.

---

## 3) Shape Program JSON Schema (Planner Output)

This schema is designed for:
- LLM output (or rules-based generator)
- robust validation (fail fast)
- easy compilation to voxels/cells

### 3.1 Top-level schema
```json
{
  "version": "1.0",
  "name": "Rainbow Mat",
  "prompt": "rainbow mat",
  "difficulty": "easy",
  "grid": { "unit": 1, "maxSize": [32, 32, 16] },

  "palette": {
    "default": "green",
    "materials": {
      "green": { "color": "#34d399" },
      "blue":  { "color": "#60a5fa" },
      "yellow":{ "color": "#fbbf24" },
      "orange":{ "color": "#fb923c" },
      "red":   { "color": "#f87171" },
      "purple":{ "color": "#a78bfa" }
    }
  },

  "parts": [
    {
      "id": "base",
      "label": "Base Plate",
      "material": "green",
      "ops": [
        { "op": "fillRect", "z": 0, "x0": 0, "y0": 0, "w": 16, "h": 10 },
        { "op": "cutRect",  "z": 0, "x0": 2, "y0": 2, "w": 12, "h": 6 }
      ],
      "constraints": {
        "connected": true,
        "supportRule": "none"
      }
    }
  ],

  "assembly": {
    "strategy": "foundationFirst",
    "milestones": [
      { "label": "Base completed", "whenPercentPlaced": 40 }
    ]
  }
}
3.2 Supported operations (ops)

Each part.ops[] is one of:

A) 2D / 3D fills

fillRect: fill a rectangle at fixed z

fillBox: fill a box volume

fillEllipsoid: fill ellipsoid voxel set

fillCylinderZ: vertical cylinder

fillPolyline: draw a thick polyline “tube” (great for arms/tails/masts)

B) Cutouts

cutRect, cutBox, cutEllipsoid, cutCylinderZ

C) Transformations

translate: move part

mirror: mirror across axis

rotate90: rotate around Z in 90° steps (safe for grid)

D) Composition helpers

union: merge multiple op groups

difference: subtract group B from group A

3.3 Constraints (per part)
"constraints": {
  "connected": true,
  "minThickness": 1,
  "supportRule": "strict",
  "maxOverhang": 2,
  "maxHeight": 12,
  "symmetry": "optional"
}


connected: enforce single connected component

supportRule:

none (art mode)

strict (every cell at z>0 must be supported below)

balanced (allow small bridges if side-connected)

maxOverhang: max consecutive unsupported cells in X/Y

symmetry: optional / required (kids love symmetry)

3.4 Attachments (for multi-part builds)

Use attachments to keep complex builds coherent:

"attachments": [
  {
    "fromPart": "head",
    "toPart": "body",
    "mode": "touch",
    "minContacts": 4,
    "preferredDirection": "+Z"
  }
]


This avoids “floating head” issues: compiler ensures enough contact.

4) Compiler Plan (Program → Kadu Cells → Assembly Steps)
4.1 Pipeline overview

Parse + Validate shape program JSON

Compile primitives into a voxel/cell set per part

Apply boolean ops (union/diff) and transforms

Resolve palette/material mapping per cell

Enforce constraints (connectedness, size bounds, support)

Repair (auto-fix unstable/floating)

Compute assembly steps (fun + stable ordering)

Emit artifacts: cells[], steps[], stats, optional physics metadata

4.2 Step 1: Validation

Fail fast if:

exceeds grid.maxSize

unknown ops/materials

empty result

disconnected when connected=true

4.3 Step 2: Primitive compilation

All compilation outputs integer cells.

fillRect

For z fixed:

{
(
𝑥
,
𝑦
,
𝑧
)
∣
𝑥
∈
[
𝑥
0
.
.
𝑥
0
+
𝑤
−
1
]
,
𝑦
∈
[
𝑦
0
.
.
𝑦
0
+
ℎ
−
1
]
}
{(x,y,z)∣x∈[x
0
	​

..x
0
	​

+w−1],y∈[y
0
	​

..y
0
	​

+h−1]}
fillBox
{
(
𝑥
,
𝑦
,
𝑧
)
∣
𝑥
∈
[
𝑥
0
.
.
𝑥
0
+
𝑤
−
1
]
,
𝑦
∈
[
𝑦
0
.
.
𝑦
0
+
ℎ
−
1
]
,
𝑧
∈
[
𝑧
0
.
.
𝑧
0
+
𝑑
−
1
]
}
{(x,y,z)∣x∈[x
0
	​

..x
0
	​

+w−1],y∈[y
0
	​

..y
0
	​

+h−1],z∈[z
0
	​

..z
0
	​

+d−1]}
fillEllipsoid

Given center 
𝑐
c and radii 
𝑟
𝑥
,
𝑟
𝑦
,
𝑟
𝑧
r
x
	​

,r
y
	​

,r
z
	​

:
include cells satisfying:

(
𝑥
−
𝑐
𝑥
𝑟
𝑥
)
2
+
(
𝑦
−
𝑐
𝑦
𝑟
𝑦
)
2
+
(
𝑧
−
𝑐
𝑧
𝑟
𝑧
)
2
≤
1
(
r
x
	​

x−c
x
	​

	​

)
2
+(
r
y
	​

y−c
y
	​

	​

)
2
+(
r
z
	​

z−c
z
	​

	​

)
2
≤1
fillPolyline (tube)

Rasterize a polyline into cells using 3D Bresenham + thickness radius.

4.4 Step 3: Boolean ops + transforms

Maintain sets:

S = Set<CellKey> for occupancy

cell key = "x,y,z"

Ops:

union: S = S ∪ A

difference: S = A \ B

Transforms:

translate: add offsets to each cell

mirror: 
𝑥
:
=
𝑥
𝑚
𝑖
𝑟
𝑟
𝑜
𝑟
−
(
𝑥
−
𝑥
𝑚
𝑖
𝑟
𝑟
𝑜
𝑟
)
x:=x
mirror
	​

−(x−x
mirror
	​

)

rotate90 around Z:

90°: 
(
𝑥
,
𝑦
,
𝑧
)
→
(
−
𝑦
,
𝑥
,
𝑧
)
(x,y,z)→(−y,x,z) (then rebase into bounds)

4.5 Step 4: Material assignment

Maintain map:

cellMaterial[cellKey] = materialId

If overlaps happen (two parts occupy same cell):

priority order: later parts override OR explicit priority field.

4.6 Step 5: Connectivity enforcement

Build adjacency graph by 6-neighbor rule.

Run BFS/DFS:

If multiple components and connected=true:

keep largest component

OR attempt to “bridge” components by adding cells along shortest Manhattan path (recommended).

4.7 Step 6: Support & stability constraints (non-physics)

Fast checks before Rapier:

Strict support: for every cell 
(
𝑥
,
𝑦
,
𝑧
>
0
)
(x,y,z>0), require 
(
𝑥
,
𝑦
,
𝑧
−
1
)
∈
𝑆
(x,y,z−1)∈S

Balanced support: allow if it has ≥2 side neighbors at same z AND at least one neighbor supported.

Max overhang: scan rows and detect runs of unsupported cells.

Repair strategies:

add support pillars beneath overhangs

thicken base

reduce height by trimming top layers

4.8 Step 7: Physics validation (Rapier hook)

Once you have a candidate S, optionally validate:

Physics test modes

Drop test: start at rest, simulate 2–3 seconds under gravity

Nudge test: apply small impulse to top, see if collapse

Fail criteria

too many cells move beyond threshold

center-of-mass shifts outside base footprint

pieces separate (contacts break) if you model joints

Repair loop

if unstable: add supports / widen base / reduce cantilever; re-test.

Note: For performance, don’t simulate every piece individually at high piece counts.
Use grouped rigid bodies per connected “layer chunk” or simulate only during assembly milestones.

5) Assembly Step Generation (Stable + Fun)
5.1 Why ordering matters

Even if final build is stable, it can be impossible or boring to assemble if the sequence:

builds fragile cantilevers early,

creates floating “future support”,

delays recognizable features too long.

5.2 Recommended strategy: Foundation-first + feature milestones

Algorithm outline:

Partition cells by z layer.

Start with z=0 base footprint (largest connected region).

Within each layer, expand outward from the most-connected cells (high degree).

Delay “risky” cells until they have support.

Cell degree

𝑑
𝑒
𝑔
(
𝑐
)
=
#
{
𝑑
∈
𝐷
∣
𝑛
(
𝑐
,
𝑑
)
∈
𝑆
}
deg(c)=#{d∈D∣n(c,d)∈S}

Placeability rules
A cell is placeable if:

it has at least 1 neighbor already placed (except first cell), and

it passes support rule for the current partial build.

Milestones
For recognizable models, schedule key parts early:

eyes, head, mast, wheels, etc.
This is easiest if the shape program labels parts and you can prioritize them.

5.3 Output format
{
  "cells": [
    {"x":0,"y":0,"z":0,"m":"green"},
    {"x":1,"y":0,"z":0,"m":"green"}
  ],
  "steps": [
    {"place":[{"x":0,"y":0,"z":0}]},
    {"place":[{"x":1,"y":0,"z":0}]}
  ]
}


Optionally allow batching per step to speed animation:

Easy: batch 2–5 cells per step

Hard: 1–2 cells per step

6) Templates as Shape Programs (Examples You Should Ship)
6.1 Two-piece “connection tutorial” (all 6)

Generate six micro-programs:

connect along +X, -X, +Y, -Y, +Z, -Z

Example (+X):

{
  "version":"1.0",
  "name":"2-piece connect +X",
  "prompt":"tutorial",
  "difficulty":"easy",
  "grid":{"unit":1,"maxSize":[4,4,4]},
  "palette":{"default":"yellow","materials":{"yellow":{"color":"#fbbf24"}}},
  "parts":[
    {"id":"a","material":"yellow","ops":[{"op":"fillBox","x0":1,"y0":1,"z0":1,"w":1,"h":1,"d":1}]},
    {"id":"b","material":"yellow","ops":[{"op":"fillBox","x0":2,"y0":1,"z0":1,"w":1,"h":1,"d":1}]}
  ],
  "assembly":{"strategy":"foundationFirst"}
}

6.2 Rainbow mat (2D plate + rings)

fillRect outer

cutRect inner

add nested frames with different materials

6.3 Simple animal (lion-like)

body = fillEllipsoid

legs = 4 cylinders

head = ellipsoid

tail = polyline tube

enforce strict support

6.4 “6-piece cube illusion” (template, not voxel-solid)

If you want the “6 pieces make a cube-looking thing”:

place 6 cells on the 6 face-adjacent positions around a central void:

(
0
,
0
,
0
)
(0,0,0) is void

cells at 
(
±
1
,
0
,
0
)
(±1,0,0), 
(
0
,
±
1
,
0
)
(0,±1,0), 
(
0
,
0
,
±
1
)
(0,0,±1)
This produces a “cross shell” that reads as a cube-ish cluster visually.

{
  "version":"1.0",
  "name":"6-piece cube illusion",
  "prompt":"template",
  "difficulty":"easy",
  "grid":{"unit":1,"maxSize":[5,5,5]},
  "palette":{"default":"purple","materials":{"purple":{"color":"#a78bfa"}}},
  "parts":[
    {"id":"shell","material":"purple","ops":[
      {"op":"placeCells","cells":[
        {"x":2,"y":2,"z":1},{"x":2,"y":2,"z":3},
        {"x":1,"y":2,"z":2},{"x":3,"y":2,"z":2},
        {"x":2,"y":1,"z":2},{"x":2,"y":3,"z":2}
      ]}
    ]}
  ],
  "assembly":{"strategy":"foundationFirst"}
}


Add a custom op placeCells for templates; it’s extremely useful.

7) Implementation Notes (What to Code First)
7.1 Minimum ops for v1 that cover 90% of builds

fillRect, fillBox

fillEllipsoid

fillPolyline

cutRect, cutBox

placeCells

translate, mirror, rotate90

7.2 Validation & repair priority

bounds

connectedness

support rule

optional physics

7.3 Rendering & snapping

Render each cell as an instanced mesh (fast)

For “build mode”, snap cursor to nearest integer cell

8) Summary: The Key Design Decision

Do not generate piece coordinates with an LLM.
Generate a Shape Program (small JSON recipe), then compile + validate + repair + order steps with deterministic logic, optionally using Rapier as a stability judge.