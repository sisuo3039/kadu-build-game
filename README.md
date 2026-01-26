# Kadu Build Game

A kid-friendly 3D building toy game where players assemble colorful Kadu pieces to create models. Features AI-powered design generation, physics-based animations, and a structured Shape Program compiler for reliable model generation.

**Live Demo**: https://kadu-build-game-770045679065.us-central1.run.app

![Kadu Build Game](image.png)

## Features

### Core Gameplay
- **AI-Powered Design Generation**: Type any object (dog, spaceship, castle) and watch it materialize
- **Three Difficulty Levels**: Easy (25-45 pieces), Medium (50-80 pieces), Hard (100-150 pieces)
- **Step-by-Step Assembly**: Watch pieces assemble one by one with adjustable speed (1x-10x)
- **Kid-Friendly UI**: Large buttons, circular progress indicators, and simple controls

### Physics Engine
- **Drop-In Effect**: Pieces fall from the sky and bounce realistically when generating
- **Wobble Animation**: Gentle shake effect when build completes
- **Rapier3D Integration**: Full physics simulation for realistic piece interactions

### Shape Program Compiler
- **Structured Generation**: AI outputs compact programs instead of raw coordinates
- **Automatic Validation**: Ensures models are connected and buildable
- **Auto-Repair**: Fixes disconnected or floating pieces automatically
- **Built-in Templates**: 15+ pre-made models for instant results

## Tech Stack

| Component | Technology |
|-----------|------------|
| Backend | Node.js + Express + TypeScript |
| Frontend | Three.js for 3D, Rapier3D for physics |
| AI | Google Gemini 2.5 Flash |
| Database | SQLite (better-sqlite3) |
| Deployment | Google Cloud Run |

## Project Structure

```
kadu-build-game/
├── server.ts                    # Express server + AI generation + API endpoints
├── public/
│   └── index.html              # Single-page app (Three.js + Rapier + UI)
├── src/
│   ├── shape-program/
│   │   └── types.ts            # TypeScript interfaces for Shape Programs
│   ├── compiler/
│   │   ├── index.ts            # Main compiler entry point
│   │   ├── primitives.ts       # Fill operations (box, ellipsoid, cylinder)
│   │   ├── transforms.ts       # Translate, mirror, rotate operations
│   │   ├── constraints.ts      # Connectivity and support validation
│   │   ├── repair.ts           # Auto-fix disconnected/floating pieces
│   │   └── assembly.ts         # Step-by-step build order generation
│   └── templates/
│       └── builtin.ts          # Pre-made Shape Programs for common objects
├── prd/
│   └── improvment.md           # Detailed architecture documentation
├── Dockerfile                  # Container configuration for Cloud Run
├── package.json
└── README.md
```

## How It Works

### Shape Program Architecture

Instead of asking AI to generate hundreds of raw coordinates (error-prone), the system uses a **Shape Program** approach:

```
Traditional: AI → [{"x":0,"y":0,"z":0}, {"x":1,"y":0,"z":0}, ...200 more...]
Shape Program: AI → { "ops": [{"op": "fillEllipsoid", "cx":0, "cy":0, "cz":3, "rx":4, "ry":2, "rz":2}] }
```

**Benefits:**
- Compact output (fewer tokens, fewer errors)
- Schema-validated JSON
- Automatic constraint checking
- Built-in repair for edge cases

### Generation Pipeline

```
User Prompt ("dog", "medium")
         │
         ▼
┌─────────────────────────────────────┐
│ Strategy 1: Shape Program Template  │  ← Instant (Easy difficulty only)
└─────────────────────────────────────┘
         │ (if no match)
         ▼
┌─────────────────────────────────────┐
│ Strategy 2: AI Shape Program        │  ← Gemini generates structured ops
└─────────────────────────────────────┘
         │ (if fails)
         ▼
┌─────────────────────────────────────┐
│ Strategy 3: AI Raw Coordinates      │  ← Fallback to direct generation
└─────────────────────────────────────┘
         │ (if fails)
         ▼
┌─────────────────────────────────────┐
│ Strategy 4: Category Templates      │  ← Match by category (animal, vehicle)
└─────────────────────────────────────┘
         │
         ▼
    Compiled Model → Physics Drop-In → Ready to Build!
```

### Compiler Pipeline

```
Shape Program JSON
       │
       ▼
[1] Parse & Validate (JSON Schema)
       │
       ▼
[2] Compile Primitives → Cell Set per part
       │
       ▼
[3] Apply Transforms & Boolean Ops
       │
       ▼
[4] Merge Parts
       │
       ▼
[5] Enforce Constraints (connectivity, support)
       │
       ▼
[6] Repair (add pillars, bridge components)
       │
       ▼
[7] Generate Assembly Steps
       │
       ▼
Output: { cells[], steps[], stats }
```

### Example Shape Program

```json
{
  "version": "1.0",
  "name": "Dog",
  "parts": [
    {
      "id": "body",
      "ops": [
        {"op": "fillEllipsoid", "cx": 0, "cy": 0, "cz": 3, "rx": 4, "ry": 2, "rz": 2}
      ]
    },
    {
      "id": "head",
      "ops": [
        {"op": "fillEllipsoid", "cx": -4, "cy": 0, "cz": 4, "rx": 2, "ry": 1, "rz": 2}
      ]
    },
    {
      "id": "legs",
      "ops": [
        {"op": "fillCylinderZ", "cx": -2, "cy": -1, "z0": 0, "height": 3, "radius": 1},
        {"op": "fillCylinderZ", "cx": -2, "cy": 1, "z0": 0, "height": 3, "radius": 1},
        {"op": "fillCylinderZ", "cx": 2, "cy": -1, "z0": 0, "height": 3, "radius": 1},
        {"op": "fillCylinderZ", "cx": 2, "cy": 1, "z0": 0, "height": 3, "radius": 1}
      ]
    },
    {
      "id": "tail",
      "ops": [
        {"op": "fillPolyline", "points": [
          {"x": 4, "y": 0, "z": 4},
          {"x": 6, "y": 0, "z": 5},
          {"x": 7, "y": 0, "z": 6}
        ], "thickness": 0}
      ]
    }
  ],
  "assembly": {"strategy": "foundationFirst"}
}
```

### Supported Shape Operations

| Operation | Description | Use Case |
|-----------|-------------|----------|
| `fillBox` | Fill a 3D box volume | Bodies, platforms |
| `fillEllipsoid` | Fill an ellipsoid shape | Bodies, heads |
| `fillCylinderZ` | Vertical cylinder | Legs, towers |
| `fillPolyline` | 3D tube along points | Tails, bridges |
| `fillRect` | 2D rectangle at fixed z | Bases, plates |
| `placeCells` | Direct cell placement | Fine details |
| `cutBox` | Subtract a box | Windows, openings |
| `cutEllipsoid` | Subtract an ellipsoid | Hollow shapes |
| `translate` | Move cells by offset | Positioning |
| `mirror` | Mirror across axis | Symmetry |
| `rotate90` | 90-degree rotation | Orientation |

## Getting Started

### Prerequisites

- Node.js 20+
- npm
- Google Gemini API key (optional - works without it using templates)

### Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/kadu-build-game.git
cd kadu-build-game

# Install dependencies
npm install

# Set up environment (optional, for AI features)
export GEMINI_API_KEY=your_gemini_api_key

# Start the development server
npm run dev
```

The game will be available at http://localhost:3000

### Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start with hot-reload (tsx --watch) |
| `npm start` | Production start (node --experimental-strip-types) |
| `npm start:tsx` | Start with tsx |

### Docker

```bash
# Build
docker build -t kadu-game .

# Run
docker run -p 3000:3000 -e GEMINI_API_KEY=your_key kadu-game
```

## Deployment

### Google Cloud Run

```bash
gcloud run deploy kadu-build-game \
  --source . \
  --region us-central1 \
  --platform managed \
  --allow-unauthenticated \
  --memory 512Mi \
  --set-env-vars "GEMINI_API_KEY=your-key"
```

### Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `GEMINI_API_KEY` | Google Gemini API key for AI generation | No |
| `PORT` | Server port (default: 3000) | No |
| `DB_PATH` | SQLite database path | No |
| `NODE_ENV` | Environment mode | No |

## API Endpoints

### POST /generate

Generate a 3D model from a text prompt.

**Request:**
```json
{
  "prompt": "dog",
  "difficulty": "medium"
}
```

**Response:**
```json
{
  "cells": [
    {"x": 0, "y": 0, "z": 0},
    {"x": 1, "y": 0, "z": 0}
  ],
  "steps": [
    {"place": [{"x": 0, "y": 0, "z": 0}]},
    {"place": [{"x": 1, "y": 0, "z": 0}]}
  ],
  "stats": {
    "totalCells": 131,
    "boundingBox": {"min": {"x": -5, "y": -3, "z": 0}, "max": {"x": 5, "y": 3, "z": 7}},
    "parts": 4
  }
}
```

### GET /templates
List available built-in templates.

### GET /random-prompt
Get a random building prompt suggestion.

## Built-in Templates

| Category | Objects |
|----------|---------|
| Animals | dog, cat, bird, fish, rabbit, elephant, butterfly, unicorn, bulldog |
| Vehicles | car, ship, rocket, spaceship |
| Buildings | house, castle, tower |
| Characters | robot, dinosaur |
| Nature | tree |

### Difficulty Scaling

Templates are resolution-scaled by difficulty:
- **Easy**: Low resolution (25-45 cells), chunky pixel art style, uses pre-built templates
- **Medium**: Medium resolution (50-80 cells), more detail, uses AI generation
- **Hard**: High resolution (100-150 cells), complex models, uses AI generation

## Performance Optimizations

- **InstancedMesh Rendering**: Groups pieces by color for 10-50x fewer draw calls
- **Efficient Set Operations**: Uses string-keyed Sets for O(1) cell lookups
- **Lazy Physics**: Physics only active during animations, not idle state
- **Smart Batching**: Assembly steps batch nearby pieces for smoother playback

## How to Play

1. **Enter a Prompt**: Type what you want to build (e.g., "dog", "rocket", "castle")
2. **Select Difficulty**: Choose Easy (quick), Medium, or Hard (detailed)
3. **Click Generate**: Watch pieces drop from the sky with physics!
4. **Build Mode**: Click "Watch It Build!" to see step-by-step assembly
5. **Adjust Speed**: Use the slider to speed up or slow down (shows emoji feedback)

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

MIT License - see LICENSE file for details.

## Acknowledgments

- [Three.js](https://threejs.org/) - 3D graphics library
- [Rapier](https://rapier.rs/) - Physics engine
- [Google Gemini](https://ai.google.dev/) - AI model generation
- Inspired by classic building toys like Kadu
