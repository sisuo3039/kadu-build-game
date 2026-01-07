# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Kadu Build Game is a kid-friendly web game that generates buildable 3D models as step-by-step assemblies using a single repeated interlocking piece (Kadu-like). Users choose difficulty, enter a prompt (e.g., "lion", "ship"), preview the 3D model, then play an assembly animation with a timer, save results, and compete on a local leaderboard.

## Tech Stack

- **Frontend**: Single `index.html` using Three.js and Tailwind CSS via CDN (no bundler)
- **Backend**: TypeScript + Express, run with `node --experimental-strip-types server.ts` (no build step)
- **Database**: SQLite stored at `/data/kadu.db`
- **Deployment**: Docker + Cloud Run

## Commands

```bash
# Install dependencies
npm install

# Run the server (Node 22+)
npm start

# Run the server (Node 20+ with tsx)
npm run start:tsx

# Development with hot reload
npm run dev

# Docker build
docker build -t kadu-game .

# Run in Docker (honors $PORT environment variable)
docker run -p 8080:8080 -e PORT=8080 kadu-game
```

## Architecture

### Core Data Model

```typescript
type Cell = { x: number; y: number; z: number };
type Design = {
  id: string;
  name: string;
  prompt: string;
  difficulty: "easy" | "medium" | "hard";
  cells: Cell[];     // occupied grid positions
  steps: Cell[];     // assembly order
  stats: { pieceCount: number; bbox: {x:number;y:number;z:number} };
  createdAt: number;
};
```

### API Endpoints

- `POST /api/generate` - Generate a design from prompt and difficulty
- `POST /api/designs` - Save a design
- `GET /api/designs?sort=likes|recent|fastest&limit=50` - List designs
- `POST /api/designs/:id/like` - Like a design
- `POST /api/designs/:id/results` - Record build completion time

### Generation System

The procedural generator uses template + primitive functions:
- `addEllipsoid(center, radii)`
- `addCylinder(base, height, radius)`
- `addExtrudedPolygon(...)`
- `addCurve(points, thickness)`

Prompt classification: Animal → Vehicle → Object → Abstract (keyword matching)

### Piece Connection Rules

- Pieces occupy grid cells; neighbors are at Manhattan distance = 1
- Valid directions: ±X, ±Y, ±Z
- No overlaps (one piece per cell)
- Model must be one connected component (BFS/DFS validation)

### Difficulty Constraints

| Difficulty | Pieces | Rules |
|------------|--------|-------|
| Easy | 25-80 | Grounded (z=0), strong support, no floating |
| Medium | 80-200 | Vertical builds allowed, small overhangs |
| Hard | 200-500+ | Complex silhouettes, limited floating if connected later |

### Assembly Step Ordering

Steps are generated bottom-up via BFS:
1. Start from foundation (lowest z)
2. Place supported cells first
3. Delay overhangs until they have side connections

### 3D Rendering

- Use `InstancedMesh` for performance (target: 500-2000 pieces)
- `OrbitControls` for camera rotation/pan/zoom
- Assembly playback reveals pieces by step order

## Database Schema

```sql
designs (id, prompt, name, difficulty, json, createdAt, likes)
results (id, designId, elapsedMs, createdAt)
```

## Content Safety

Block prompts with profanity/adult content. On block, return friendly error suggesting safe alternatives like "ship / dragon / cat / castle".
