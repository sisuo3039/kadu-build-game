# Kadu Build Game

A 3D building toy game where players assemble colorful Kadu pieces to create models. Features AI-powered design generation using Google's Gemini AI.

![Kadu Build Game](image.png)

## Features

- **AI-Powered Design Generation**: Enter any prompt and Gemini AI creates a buildable 3D model
- **30+ Built-in Templates**: Animals, vehicles, buildings, and more
- **3 Difficulty Levels**: Easy (fewer pieces), Medium, Hard (detailed models)
- **Step-by-Step Assembly**: Watch or manually step through the build process
- **Speed Control**: Adjust assembly speed from 1x to 10x
- **Timer Mode**: Challenge yourself to complete builds faster
- **Export to PNG**: Save your completed builds as images
- **Responsive Design**: Works on desktop and mobile

## Tech Stack

- **Backend**: Node.js + Express + TypeScript
- **Frontend**: Vanilla JavaScript + Three.js
- **AI**: Google Gemini 2.0 Flash
- **Database**: SQLite (better-sqlite3)
- **3D Rendering**: Three.js with InstancedMesh for performance

## Getting Started

### Prerequisites

- Node.js 18+
- Google AI API Key (for Gemini)

### Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/kadu-build-game.git
cd kadu-build-game

# Install dependencies
npm install

# Set up environment variables
export GOOGLE_AI_API_KEY=your_gemini_api_key

# Start the development server
npm run dev
```

The game will be available at `http://localhost:3000`

### Live Demo

**https://kadu-build-game-o4bzaktxra-uc.a.run.app**

### Docker

```bash
docker build -t kadu-game .
docker run -p 3000:3000 -e GOOGLE_AI_API_KEY=your_key kadu-game
```

## How to Play

1. **Enter a Prompt**: Type what you want to build (e.g., "dog", "rocket", "castle")
2. **Select Difficulty**: Choose Easy, Medium, or Hard
3. **Click Generate**: AI creates your design or uses a built-in template
4. **Watch or Build**: Use Play/Pause or step through manually
5. **Challenge Mode**: Start the timer and try to beat the leaderboard!

## Built-in Templates

| Category | Examples |
|----------|----------|
| Animals | Dog, Cat, Bird, Fish, Elephant, Lion, Rabbit, Butterfly |
| Vehicles | Car, Rocket, Ship, Spaceship, Helicopter |
| Buildings | House, Castle, Tower |
| Fantasy | Dragon, Unicorn, Phoenix, Robot |
| Nature | Tree, Dinosaur, Whale |

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/generate` | POST | Generate a design from prompt |
| `/api/designs` | GET | List saved designs |
| `/api/designs` | POST | Save a design |
| `/api/designs/:id/like` | POST | Like a design |
| `/api/leaderboard` | GET | Get fastest build times |

## Performance Optimizations

- **InstancedMesh Rendering**: Groups pieces by color for 10-50x fewer draw calls
- **Face-Based Rendering**: Only renders exposed faces, not hidden interior
- **Color Caching**: Pre-computes color schemes to avoid per-piece calculations
- **Resolution Scaling**: Difficulty adjusts model resolution, not complexity

## Project Structure

```
kadu-game/
├── server.ts          # Express server + API + templates
├── public/
│   └── index.html     # Frontend (Three.js + UI)
├── data/
│   └── kadu.db        # SQLite database
├── package.json
├── Dockerfile
└── README.md
```

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `GOOGLE_AI_API_KEY` | Gemini API key for AI generation | Yes |
| `PORT` | Server port (default: 3000) | No |

## License

MIT

## Acknowledgments

- Built with [Three.js](https://threejs.org/)
- AI powered by [Google Gemini](https://ai.google.dev/)
- Inspired by classic building toys
