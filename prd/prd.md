PRD: Kadu Build Game (Web)
1) Product vision

A kid-friendly web game that generates buildable 3D models as step-by-step assemblies using one repeated interlocking piece (Kadu-like). Users choose difficulty, enter a prompt (e.g., “lion”, “ship”), preview the 3D model, then play an assembly animation with a timer, save results, and compete on a local leaderboard.

2) Goals & success metrics

Goals

Generate a build plan made from a single piece type.

Show an interactive 3D model, rotatable from any angle.

Provide a step-by-step assembly playback that matches the plan.

Track build time (start/pause/finish) and store results locally.

Display a local leaderboard + likes per design.

Success metrics

90%+ generations produce a valid, connected, buildable structure.

Median time-to-first-model < 2 seconds for small/medium builds.

0 “broken” assemblies (no floating pieces unless difficulty says so).

Clear UX: kids can complete at least 1 build without adult help.

3) Target users

Kids age ~6–12 (primary)

Parents/educators (secondary)

Makers/engineers experimenting with procedural building (tertiary)

4) Key user flows

Home → Generate

Select difficulty (Easy/Medium/Hard)

Enter prompt OR click “Surprise me”

Click “Generate”

Preview

3D viewer renders the model

Buttons: Rotate/Reset View, Show Pieces Count, Save Design

Assembly Mode

“Play Assembly” animates steps

Controls: Play/Pause/Step/Restart

Timer: Start/Pause/Finish

On Finish: save completion time to local leaderboard

Leaderboard

Sort by fastest times, most likes, most builds

Like designs (increment local count)

5) Core concept: the “Kadu-like” piece and how it fits
5.1 Digital piece definition (unit cell)

We implement a single repeated piece: a 3D “plus/cross” block that occupies one grid node and can connect to neighbors via orthogonal faces.

Why: This maps cleanly to a voxel/grid model, is easy to animate, and captures the “one shape, infinite builds” concept emphasized by KADU 
Connectabletoys
.

Piece parameters

cellSize (world units)

visual mesh: cross/plus extrusion (or simplified cube for perf)

connection points: 6 directions on a 3D grid: ±X, ±Y, ±Z

5.2 Connection rule (the “fit”)

Two pieces are considered “fit together” if:

They occupy adjacent grid cells (Manhattan distance = 1)

And the connecting direction is permitted (always permitted in base mode)

Grid adjacency

Neighbors: (x±1,y,z), (x,y±1,z), (x,y,z±1)

Validity constraints

No overlap (only one piece per cell)

Entire model is one connected component (BFS/DFS)

Difficulty adds rules (see below)

5.3 Optional “more physical” fit rules (for realism)

You can toggle a stricter mode later:

Support rule: any piece at z>0 must be supported by a piece at (x,y,z-1) or have ≥2 side connections.

Cantilever limit: maximum unsupported overhang length depends on difficulty.

This keeps models “buildable” and avoids floating nonsense.

6) Difficulty system (affects generation + constraints)
Easy

Small models (25–80 pieces)

Always grounded (z starts at 0)

Strong support rule: no floating, minimal overhang

Medium

80–200 pieces

Some vertical builds

Allow small bridges/overhangs with constraints

Hard

200–500+ pieces

More complex silhouettes, multi-part features (ears, wings, sails)

Allows limited “floating” only if connected later (assembly ordering must resolve)

7) Generation approach (implementable without external AI)

We’ll do prompt → template + procedural modifier (fast, deterministic, kid-safe).

7.1 Prompt parsing

Backend classifies prompt into one of:

Animal (lion, dog, dinosaur…)

Vehicle (ship, rocket, car…)

Object (tree, house, castle…)

Abstract (surprise)

Method:

Simple keyword matching + fallback to “abstract sculpture”

(Optional future) plug in LLM, but not required for v1

7.2 Model generation representation

Output is a list of occupied cells:

type Cell = { x: number; y: number; z: number };
type Design = {
  id: string;
  name: string;      // from prompt or auto
  prompt: string;
  difficulty: "easy" | "medium" | "hard";
  cells: Cell[];     // occupied grid
  steps: Cell[];     // assembly order
  stats: { pieceCount: number; bbox: {x:number;y:number;z:number} };
  createdAt: number;
};

7.3 Template library (examples)

Lion: body ellipsoid + head sphere + 4 legs + tail curve + ears

Ship: hull prism + mast + sail plane + optional flag

Rocket: cylinder-ish stack + fins + nose cone

Tree: trunk column + canopy blob

Each template is implemented by filling cells using primitive functions:

addEllipsoid(center, radii)

addCylinder(base, height, radius)

addExtrudedPolygon(...)

addCurve(points, thickness)

Then enforce constraints:

Remove disconnected components

Apply support rules

Compute steps (assembly order)

7.4 Assembly step ordering

We generate a step list that “feels buildable”:

Start from a “foundation set” (lowest z)

Then BFS upward:

Always place supported cells first

Delay overhang cells until they have side connections

Algorithm sketch:

Compute supportScore(cell)

Maintain placed set

Repeatedly pick next placeable cell with highest supportScore and adjacency to placed

This ensures the animation is smooth and plausible.

8) Frontend requirements (single index.html)
8.1 UI layout (kid-friendly)

Big buttons, minimal text, bright but not noisy

Sections:

Prompt input + Surprise me

Difficulty selector

Generate button

3D viewer canvas

Assembly controls + timer

Save/Like buttons

Leaderboard list

Use Tailwind via CDN.

8.2 3D rendering

Use Three.js via CDN (no bundler).

Render each cell as:

v1: simple cube (fast)

v1.1: plus/cross mesh instanced geometry

Use InstancedMesh for performance at 500–2000 pieces.

Camera:

OrbitControls (rotate/pan/zoom)

Reset button

8.3 Assembly playback

Playback reveals pieces by step order:

Option A: gradually increase instance count

Option B: animate opacity/scale-in for next piece

Controls:

Play / Pause

Step forward/back

Restart

8.4 Timer

Timer states:

idle → running → paused → finished
Buttons:

Start

Pause/Resume

Finish (stores result time)

8.5 Local leaderboard + likes display

Show:

Fastest times for each design

Overall top builds

Likes per design

9) Backend requirements (TypeScript + Express, no build)
9.1 API endpoints

Generate

POST /api/generate

body: { prompt: string, difficulty: "easy"|"medium"|"hard", seed?: number }

returns: Design

Save design

POST /api/designs

body: Design

returns: { ok: true, id }

List designs

GET /api/designs?sort=likes|recent|fastest&limit=50

Like

POST /api/designs/:id/like

returns updated like count

Record build result

POST /api/designs/:id/results

body: { elapsedMs: number }

returns updated leaderboard entry

9.2 Local storage (CRITICAL requirement)

Use SQLite stored on disk inside the container:

/data/kadu.db

Cloud Run: mount a volume (or accept ephemeral for demo); PRD supports both:

Demo mode: ephemeral container FS

Persistent mode: Cloud Run volume / external DB

Tables:

designs (id, prompt, name, difficulty, json, createdAt, likes)

results (id, designId, elapsedMs, createdAt)

Also export STL-like JSON if desired:

store cells + steps as JSON

9.3 Safety filters (kid-friendly)

Block prompts with profanity / adult content

If blocked: return friendly error and suggest “ship / dragon / cat / castle”

10) Non-functional requirements

Performance: generate ≤2s for easy/medium; ≤5s for hard

Reliability: API returns deterministic results with same seed

Security: no user auth in v1; rate-limit generate endpoint

Portability: runs in Docker; Cloud Run listens on $PORT

11) Deployment: Docker + Cloud Run (no tsc build)

Requirements from you:

Node base: node:23 or latest 22

Run with node --experimental-strip-types server.ts

No build step

Dockerfile (PRD spec)

Copy server + public

Install deps

Run with strip-types

Ensure PORT is honored

12) Acceptance criteria (testable)

Generation

 “lion easy” returns a connected model with pieceCount 25–80

 “ship medium” returns connected model with mast/sail feature

 “surprise me” always returns valid model

3D viewer

 Can rotate/zoom/reset

 Displays correct piece count

 No major frame drops at 500 pieces (InstancedMesh)

Assembly

 Play shows step-by-step build

 Pause stops

 Step adds exactly one piece per click

 Restart resets to 0 pieces

Timer + leaderboard

 Start/Pause/Finish works

 Finish persists elapsed time

 Leaderboard shows best times

 Likes persist and increment

Docker/Cloud Run

 Container starts with node --experimental-strip-types server.ts

 App serves /public/index.html

 API works behind Cloud Run

13) v1 implementation plan (recommended sequence)

Backend skeleton (Express + TS strip-types)

Procedural generator (2–3 templates + surprise)

3D renderer with cubes + orbit controls

Assembly step playback + timer UI

SQLite persistence + leaderboard + likes

Dockerfile + Cloud Run deploy config

14) “Kadu demo” inside the app (what you asked)

Inside the game, include a built-in tutorial called “How pieces fit”:

Show two pieces placed at (0,0,0) and (1,0,0)

Highlight connection edge

Let user rotate camera

Button: “Try another connection” cycles through ±X, ±Y, ±Z

This visually teaches the adjacency rule and matches your “demo of how two pieces fit together”.

Also add:

Toggle: “Realistic support rule” (on/off)

Explain: “Pieces connect when they’re neighbors on the grid.”