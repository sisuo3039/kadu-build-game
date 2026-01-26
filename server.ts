import express, { Request, Response } from 'express';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';

// Shape Program Compiler imports
import { ShapeProgram, CompiledCell } from './src/shape-program/types.js';
import { compileShapeProgram, validateShapeProgram } from './src/compiler/index.js';
import { findTemplate, generateAbstractProgram, BUILTIN_TEMPLATES } from './src/templates/builtin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Database setup
const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'kadu.db');
import fs from 'fs';
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.exec(`
  CREATE TABLE IF NOT EXISTS designs (
    id TEXT PRIMARY KEY,
    prompt TEXT NOT NULL,
    name TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    json TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    likes INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS results (
    id TEXT PRIMARY KEY,
    designId TEXT NOT NULL,
    elapsedMs INTEGER NOT NULL,
    createdAt INTEGER NOT NULL,
    FOREIGN KEY (designId) REFERENCES designs(id)
  );
`);

// Gemini API configuration - Google AI Studio
const GOOGLE_AI_API_KEY = process.env.GOOGLE_AI_API_KEY || 'AIzaSyARNs76SAZLghnJzsjVNwPFtfMVnHyKL5E';
const GEMINI_MODEL = 'gemini-2.5-flash'; // Using gemini-2.5-flash (latest, better quality)

// Types
type Orientation = 'xz' | 'xy' | 'yz';
type Cell = { x: number; y: number; z: number; orientation?: Orientation };
type Difficulty = 'easy' | 'medium' | 'hard';
type Design = {
  id: string;
  name: string;
  prompt: string;
  difficulty: Difficulty;
  cells: Cell[];
  steps: Cell[];
  stats: { pieceCount: number; bbox: { x: number; y: number; z: number } };
  createdAt: number;
  likes?: number;
  aiGenerated?: boolean;
};

// Profanity filter (basic)
const blockedWords = ['fuck', 'shit', 'damn', 'ass', 'bitch', 'crap', 'dick', 'pussy', 'cock', 'porn', 'sex', 'nude', 'naked'];
function isClean(prompt: string): boolean {
  const lower = prompt.toLowerCase();
  return !blockedWords.some(word => lower.includes(word));
}

// ============================================
// GEMINI AI GENERATION (Google AI Studio)
// ============================================

// Detect style modifiers from prompt (cute, expressions, imaginative)
function detectStyle(prompt: string): { cute: boolean; expression: string; imaginative: boolean } {
  const p = prompt.toLowerCase();
  return {
    cute: /\b(cute|adorable|baby|sweet|tiny|little|chibi|kawaii|fluffy|cuddly)\b/.test(p),
    expression: /\b(happy|smile|smiling|cheerful)\b/.test(p) ? 'happy' :
                /\b(sleepy|tired|drowsy)\b/.test(p) ? 'sleepy' :
                /\b(surprised|shocked|amazed)\b/.test(p) ? 'surprised' :
                /\b(grumpy|angry|mad|fierce)\b/.test(p) ? 'grumpy' : 'neutral',
    imaginative: /\b(magical|fantasy|whimsical|silly|funny|goofy|crazy|wild)\b/.test(p)
  };
}

// Detect category from prompt to give AI a hint
function detectCategory(prompt: string): string {
  const lower = prompt.toLowerCase();

  // Baby animals / Cute variants (check first for priority)
  if (/\b(puppy|puppies|kitten|kittens|bunny|bunnies|chick|chicks|duckling|cub|cubs|baby)\b/.test(lower)) {
    return 'BABY ANIMAL (extra round body, oversized head, big eyes, stubby short legs, very cute proportions)';
  }
  // Plush toys
  if (/\b(teddy|plush|stuffed|plushie)\b/.test(lower)) {
    return 'PLUSH TOY (extra round shapes, button eyes, soft curves, stitching details)';
  }

  // Animals - 4 legged
  if (/\b(dog|cat|lion|tiger|bear|horse|cow|deer|elephant|giraffe|zebra|wolf|fox|pig|sheep|goat)\b/.test(lower)) {
    return 'ANIMAL (4-legged, horizontal body, legs at z=0)';
  }
  // Birds
  if (/\b(bird|eagle|parrot|owl|penguin|chicken|duck|swan|crow|robin|hawk|phoenix)\b/.test(lower)) {
    return 'BIRD (wings spread, beak forward, tail behind)';
  }
  // Fish/Sea
  if (/\b(fish|shark|whale|dolphin|octopus|crab|lobster|seahorse|goldfish|tuna)\b/.test(lower)) {
    return 'FISH/SEA CREATURE (streamlined body, fins, tail)';
  }
  // Insects
  if (/\b(butterfly|bee|ant|spider|ladybug|dragonfly|moth|beetle|fly|wasp)\b/.test(lower)) {
    return 'INSECT (wings if flying, segmented body, antennae)';
  }
  // Vehicles
  if (/\b(car|truck|bus|train|plane|airplane|helicopter|boat|ship|tank|motorcycle|bike|bicycle)\b/.test(lower)) {
    return 'VEHICLE (wheels/wings at base, cabin, distinct front/back)';
  }
  // Buildings
  if (/\b(house|castle|tower|building|church|temple|pyramid|skyscraper|barn|cabin|tent)\b/.test(lower)) {
    return 'BUILDING (wide base, walls, roof on top)';
  }
  // People/Characters
  if (/\b(person|man|woman|boy|girl|robot|android|alien|zombie|knight|soldier|astronaut)\b/.test(lower)) {
    return 'HUMANOID (standing upright, head on top, arms at sides, legs at bottom)';
  }
  // Fantasy
  if (/\b(dragon|unicorn|dinosaur|monster|giant|troll|ogre|goblin|fairy|wizard|mermaid)\b/.test(lower)) {
    return 'FANTASY CREATURE (distinctive features like wings/horns/tail)';
  }
  // Food
  if (/\b(pizza|cake|burger|ice cream|apple|banana|donut|cookie|cupcake|hotdog|taco)\b/.test(lower)) {
    return 'FOOD (recognize iconic shape, layers/toppings visible)';
  }
  // Plants
  if (/\b(tree|flower|cactus|mushroom|plant|rose|sunflower|palm)\b/.test(lower)) {
    return 'PLANT (trunk/stem at bottom, foliage/petals on top)';
  }
  // Space
  if (/\b(rocket|spaceship|satellite|ufo|meteor|planet|star|moon|sun)\b/.test(lower)) {
    return 'SPACE OBJECT (aerodynamic for rockets, spherical for planets)';
  }

  return 'GENERAL (make distinctive silhouette, use all 3 dimensions)';
}

async function generateWithGeminiAI(prompt: string, difficulty: Difficulty): Promise<Cell[] | null> {
  if (!GOOGLE_AI_API_KEY) {
    console.log('Google AI API key not configured, falling back to procedural generation');
    return null;
  }

  // Reduced piece counts for faster rendering
  const pieceRange = difficulty === 'easy' ? '25-45' : difficulty === 'medium' ? '50-80' : '100-150';
  const maxSize = difficulty === 'easy' ? 6 : difficulty === 'medium' ? 10 : 14;
  const maxCells = difficulty === 'easy' ? 50 : difficulty === 'medium' ? 100 : 180;

  const systemPrompt = `You are a 3D voxel model generator for a kids building toy game called "Kadu".
Generate a 3D model as a JSON array of {x, y, z} integer coordinates.

STRICT RULES:
- Output ONLY valid JSON array, no text/explanation/markdown
- Use ${pieceRange} pieces total (IMPORTANT: count carefully!)
- Coordinates: x,y from -${maxSize} to +${maxSize}, z from 0 to ${maxSize*2}
- All cells must touch at least one neighbor (connected model)
- Must have cells at z=0 (grounded)
- Axis: z=UP (height), y=FRONT/BACK (depth), x=LEFT/RIGHT (width)

DENSITY IS CRITICAL - AVOID SKELETON MODELS:
- Fill in body volumes, don't just make outlines
- A cat body should be 3-4 cells THICK (y-direction), not 1 cell
- Bodies should be SOLID blocks with features on top/sides
- Minimum thickness: 2 cells for any body part

BUILD STRATEGY (layer by layer):
- z=0: Ground contact (feet, wheels, base)
- z=1-3: Lower body/base structure
- z=4-7: Main body mass (widest part)
- z=8+: Head, ears, top features

SHAPE PROPORTIONS (approximate ratios):
- 4-legged animals: body length:height:width = 5:3:2
- Birds: wingspan:body:height = 6:3:2
- Cars: length:width:height = 5:2:2
- People: height:width:depth = 6:2:1
- Fish: length:height:width = 6:2:2

CATEGORY-SPECIFIC INSTRUCTIONS:

ANIMALS (4-legged: dog, cat, lion, bear, horse):
- Body HORIZONTAL at z=2-4, length along x-axis
- 4 legs: front legs at x=-2, back legs at x=+2, each leg 2 cells tall
- Head at one end (x=-4 to -3), slightly raised (z=3-5)
- Ears ABOVE head (z=6-7), 1-2 cells each
- Tail at opposite end (x=+4 to +5), z=3-4

BIRDS (eagle, parrot, penguin, owl):
- Wings spread along X-axis (symmetrical left/right)
- Body vertical or angled, centered at x=0
- Beak pointing forward (y negative direction)
- Tail feathers behind (y positive)

FISH/SEA (shark, whale, dolphin):
- Body along X-axis, streamlined oval shape
- Dorsal fin on TOP (z max), 2-3 cells tall
- Tail fin at back, forked shape
- Side fins small, at body middle

VEHICLES (car, truck, bus):
- Wheels at z=0, round clusters of 2-3 cells each
- Body sits on wheels at z=1-3
- Cabin/windows as gaps or raised sections
- Front distinct from back (headlights vs taillights)

BUILDINGS (house, castle, tower):
- Wide base, square or rectangular footprint
- Walls: outline cells with interior gaps (windows)
- Roof: sloped (decreasing width as z increases)
- Door: gap at z=0-2 on front face

FANTASY/CREATURES (dragon, unicorn, phoenix):
- Dragons: long body + wings spread + spiked tail
- Unicorns: horse body + horn on forehead (3-4 cells up)
- Phoenix: bird + flame tail (cells trailing behind)

PEOPLE/CHARACTERS (robot, person, alien):
- VERTICAL orientation - standing upright
- Head at top (z=8-10), 2x2x2 cube
- Body middle (z=3-7), wider than head
- Arms at sides (x = -3 and +3), z=4-6
- Legs at bottom (z=0-3), 2 separate columns

FOOD/OBJECTS (pizza, cake, ice cream, apple):
- Recognize the iconic SHAPE first
- Pizza: flat triangle, toppings on top
- Cake: cylinder layers, wider at bottom
- Apple: round body + stem on top + leaf

WHAT NOT TO DO:
- Don't make flat 2D shapes - use ALL THREE dimensions
- Don't make sparse skeleton outlines - FILL bodies solid
- Don't make symmetric blobs - add distinctive features
- Don't ignore the prompt - match the requested subject

CUTENESS & PERSONALITY (for cute/baby/adorable requests):
- EYES are critical for cuteness - make them LARGE (2-3 cells each, at head height)
- Baby proportions: BIGGER head (30% of body), SHORTER legs, ROUNDER body
- Add rosy cheeks: small cell clusters beside eyes for charm
- Ears should be expressive: pointed UP for alert, floppy for relaxed
- Create slight asymmetry for personality (one ear up, tilted head)
- Tails can show emotion: curled UP = happy, droopy = sad

FACIAL FEATURES (if creature has a face):
- Eyes: Place at z=head_height-1, separated by 2-3 cells horizontally (x=±1)
- Nose: 1 cell below eyes, centered at x=0
- Mouth: 1-2 cells below nose, curve for expression
- Keep eye area as HOLLOW/DISTINCT cells so eyes stand out from face

OUTPUT FORMAT (JSON array only):
[{"x":0,"y":0,"z":0},{"x":1,"y":0,"z":0},...]`;

  const maxRetries = 2;
  let lastError: string = '';

  // Detect style modifiers for enhanced prompting
  const style = detectStyle(prompt);

  // Build dynamic style hints based on detected modifiers
  let styleHints = '';
  if (style.cute) {
    styleHints += '\n- Make it ADORABLE: oversized eyes, round features, baby proportions (big head, short legs)';
  }
  if (style.imaginative) {
    styleHints += '\n- Be CREATIVE: add unexpected details, exaggerate features, make it whimsical and fun';
  }
  if (style.expression !== 'neutral') {
    const expressionGuide: Record<string, string> = {
      happy: 'upturned mouth, bright wide eyes, perked up ears',
      sleepy: 'small/closed eyes, relaxed droopy features',
      surprised: 'very wide eyes, small open mouth, raised ears',
      grumpy: 'furrowed brow, downturned mouth, flattened ears'
    };
    styleHints += `\n- EXPRESSION: ${style.expression} (${expressionGuide[style.expression]})`;
  }

  const dynamicReminder = `REMEMBER:
1. SOLID: Fill bodies completely, not skeletal outlines
2. RECOGNIZABLE: Distinctive silhouette unique to this creature
3. PROPERLY ORIENTED: Correct perspective for the category
4. EXPRESSIVE: Add personality through eyes, mouth, posture${styleHints}
OUTPUT JSON ARRAY NOW:`;

  // Higher temperature for cute/imaginative = more creative outputs
  const baseTemp = (style.cute || style.imaginative) ? 0.85 : 0.7;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        // Exponential backoff: 1s, 2s
        const delay = Math.pow(2, attempt - 1) * 1000;
        console.log(`Retrying Gemini AI (attempt ${attempt + 1}/${maxRetries + 1}) after ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }

      console.log(`Generating with Gemini AI: "${prompt}" (${difficulty})${attempt > 0 ? ` [retry ${attempt}]` : ''}${style.cute ? ' [CUTE MODE]' : ''}${style.imaginative ? ' [IMAGINATIVE]' : ''}`);

      // Add timeout controller (45 second timeout for Gemini 2.5)
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GOOGLE_AI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{
              parts: [{ text: `${systemPrompt}\n\nCREATE: "${prompt}"
DIFFICULTY: ${difficulty} (exactly ${pieceRange} pieces)
CATEGORY HINT: ${detectCategory(prompt)}
${dynamicReminder}` }]
            }],
            generationConfig: {
              temperature: baseTemp + (attempt * 0.1), // Increase temperature on retries
              maxOutputTokens: 8192,
            }
          })
        }
      );

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        lastError = `API error ${response.status}`;
        console.error('Gemini API error:', response.status, errorText);
        continue; // Retry
      }

      const data = await response.json();
      let text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

      // Clean up response - remove markdown code blocks
      text = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();

      // Try to fix common JSON errors from Gemini
      text = text.replace(/,\s*]/g, ']'); // Remove trailing commas
      text = text.replace(/,\s*}/g, '}'); // Remove trailing commas in objects
      text = text.replace(/"y:/g, '"y":'); // Fix missing quotes
      text = text.replace(/"x:/g, '"x":');
      text = text.replace(/"z:/g, '"z":');

      let cells: Cell[] = [];
      let parseSucceeded = false;

      try {
        cells = JSON.parse(text);
        parseSucceeded = true;
      } catch (parseError) {
        console.error('JSON parse error, trying to extract valid portion');
        // Try multiple extraction strategies

        // Strategy 1: Find the first complete JSON array (non-greedy)
        const match1 = text.match(/\[(?:[^\[\]]|\[(?:[^\[\]]|\[[^\[\]]*\])*\])*\]/);
        if (match1) {
          try {
            cells = JSON.parse(match1[0]);
            parseSucceeded = true;
          } catch (e) {}
        }

        // Strategy 2: Try greedy match if non-greedy failed
        if (!parseSucceeded) {
          const match2 = text.match(/\[[\s\S]*\]/);
          if (match2) {
            try {
              cells = JSON.parse(match2[0]);
              parseSucceeded = true;
            } catch (e) {}
          }
        }

        // Strategy 3: Try to find array between specific markers
        if (!parseSucceeded) {
          const match3 = text.match(/(?:OUTPUT|RESULT|ANSWER|CREATE|JSON)[:\s]*(\[[\s\S]*?\])/i);
          if (match3) {
            try {
              cells = JSON.parse(match3[1]);
              parseSucceeded = true;
            } catch (e) {}
          }
        }

        if (!parseSucceeded) {
          console.error('Could not extract JSON array from response:', text.substring(0, 200));
          lastError = 'JSON parse error';
          continue; // Retry
        }
      }

      // Validate
      if (!Array.isArray(cells) || cells.length === 0) {
        lastError = 'Invalid cells array';
        console.error('Invalid cells array from Gemini');
        continue; // Retry
      }

      // Filter valid cells and limit count
      const validCells = cells.filter(cell =>
        typeof cell.x === 'number' &&
        typeof cell.y === 'number' &&
        typeof cell.z === 'number'
      ).slice(0, maxCells);

      if (validCells.length === 0) {
        lastError = 'No valid cells';
        console.error('No valid cells from Gemini');
        continue; // Retry
      }

      console.log(`Gemini AI generated ${validCells.length} cells for "${prompt}"`);
      return validCells;

    } catch (error: any) {
      if (error.name === 'AbortError') {
        lastError = 'timeout';
        console.error(`Gemini API timeout (45s)${attempt < maxRetries ? ' - will retry' : ''}`);
      } else {
        lastError = error.message || 'unknown error';
        console.error('Gemini AI error:', error);
      }
      // Continue to retry
    }
  }

  console.error(`Gemini AI failed after ${maxRetries + 1} attempts: ${lastError}`);
  return null;
}

// ============================================
// SHAPE PROGRAM AI GENERATION
// ============================================

const SHAPE_PROGRAM_PROMPT = `You are a 3D shape program generator for Kadu, a children's building toy game.

OUTPUT FORMAT:
You must output ONLY valid JSON conforming to the Shape Program schema. No explanations, no markdown.

SHAPE PROGRAM SCHEMA:
{
  "version": "1.0",
  "name": "<Name of the model>",
  "parts": [
    {
      "id": "<unique_part_id>",
      "ops": [<array of operations>]
    }
  ],
  "assembly": { "strategy": "foundationFirst" }
}

AVAILABLE OPERATIONS:

1. FILL OPERATIONS (additive):
   {"op": "fillRect", "z": 0, "x0": 0, "y0": 0, "w": 10, "h": 5}
   {"op": "fillBox", "x0": 0, "y0": 0, "z0": 0, "w": 5, "h": 3, "d": 4}
   {"op": "fillEllipsoid", "cx": 0, "cy": 0, "cz": 5, "rx": 3, "ry": 2, "rz": 4}
   {"op": "fillCylinderZ", "cx": 0, "cy": 0, "z0": 0, "height": 5, "radius": 2}
   {"op": "fillPolyline", "points": [{"x":0,"y":0,"z":0},{"x":5,"y":0,"z":3}], "thickness": 1}

2. CUT OPERATIONS (subtractive):
   {"op": "cutRect", "z": 2, "x0": 1, "y0": 1, "w": 3, "h": 2}
   {"op": "cutBox", "x0": 1, "y0": 1, "z0": 1, "w": 2, "h": 2, "d": 2}
   {"op": "cutEllipsoid", "cx": 0, "cy": 0, "cz": 3, "rx": 1, "ry": 1, "rz": 2}

3. ORGANIC OPERATIONS (for natural, expressive shapes):
   {"op": "fillNoise", "cx": 0, "cy": 0, "cz": 5, "radius": 4, "noiseScale": 0.3, "threshold": 0.5}
   - Creates organic blob-like shapes with natural variation
   - Great for: tree canopies, clouds, furry animals, rocky terrain
   - noiseScale: 0.1-0.5 (lower = smoother blobs, higher = rougher)
   - threshold: 0.3-0.7 (lower = larger volume, higher = smaller volume)
   
   {"op": "fillMetaballs", "centers": [{"x":0,"y":0,"z":3},{"x":2,"y":0,"z":4}], "radii": [2, 1.5], "threshold": 1.0}
   - Creates smooth organic blobs that merge together
   - Great for: cartoon bodies, slimes, merged organic forms

COORDINATE SYSTEM:
- X = left/right (width)
- Y = front/back (depth)
- Z = up/down (height), Z=0 is ground
- Keep coordinates within: x,y in [-12, 12], z in [0, 15]

BUILD STRATEGY FOR CREATURES/OBJECTS:

4-LEGGED ANIMALS (dog, cat, lion, horse):
- Body: fillEllipsoid at z=2-5 (horizontal, longer in x)
- Head: smaller fillEllipsoid connected to body
- Legs: 4 fillCylinderZ at corners, starting z=0
- Tail: fillPolyline from back of body

BIRDS (eagle, parrot, penguin):
- Body: fillEllipsoid (vertical or angled)
- Wings: fillBox on sides
- Beak: small fillBox in front
- Tail: fillBox behind
- Legs: 2 fillCylinderZ at z=0

VEHICLES (car, truck, bus):
- Wheels: 4 fillCylinderZ at z=0
- Body: fillBox sitting on wheels
- Cabin: smaller fillBox on top

BUILDINGS (house, castle, tower):
- Base: fillBox for walls, use cutBox for windows/doors
- Roof: series of fillRect/fillBox decreasing as z increases

SIZE GUIDELINES BY DIFFICULTY:
- Easy: ~30-50 cells total, simple shapes
- Medium: ~60-100 cells, moderate detail
- Hard: ~100-150 cells, complex shapes

OUTPUT JSON ONLY. No explanations. No markdown code blocks.`;

async function generateShapeProgramWithGemini(
  prompt: string,
  difficulty: Difficulty
): Promise<ShapeProgram | null> {
  if (!GOOGLE_AI_API_KEY) return null;

  const sizeHint = {
    easy: { cells: "30-50", maxDim: 8 },
    medium: { cells: "60-100", maxDim: 10 },
    hard: { cells: "100-150", maxDim: 14 }
  }[difficulty];

  const style = detectStyle(prompt);
  let styleHints = "";
  if (style.cute) {
    styleHints += "\n- Make proportions CUTE: bigger head, rounder body, shorter legs";
  }
  if (style.imaginative) {
    styleHints += "\n- Be CREATIVE: add fun details, exaggerate features";
  }

  const category = detectCategory(prompt);

  const userPrompt = `CREATE SHAPE PROGRAM FOR: "${prompt}"
DIFFICULTY: ${difficulty}
TARGET CELLS: ${sizeHint.cells}
MAX DIMENSION: ${sizeHint.maxDim}
CATEGORY HINT: ${category}
${styleHints}

OUTPUT VALID JSON SHAPE PROGRAM NOW:`;

  const maxRetries = 1; // Reduced from 2 for faster response
  let lastError = '';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      const delay = 500; // Reduced from 1000ms
      console.log(`Retrying Shape Program (attempt ${attempt + 1}/${maxRetries + 1}) after ${delay}ms...`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }

    console.log(`Generating Shape Program: "${prompt}" (${difficulty})${attempt > 0 ? ` [retry ${attempt}]` : ''}`);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 25000); // Reduced from 45s

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GOOGLE_AI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{
              parts: [{ text: `${SHAPE_PROGRAM_PROMPT}\n\n${userPrompt}` }]
            }],
            generationConfig: {
              temperature: 0.7 + (attempt * 0.1),
              maxOutputTokens: 4096,
            }
          })
        }
      );

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        lastError = `API error ${response.status}`;
        console.error('Shape Program API error:', response.status, errorText);
        continue;
      }

      const data = await response.json();
      let text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

      // Clean up response - remove markdown code blocks
      text = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();

      // Try to parse as Shape Program
      let program: ShapeProgram;
      try {
        program = JSON.parse(text);
      } catch (e) {
        // Try to extract JSON object
        const match = text.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            program = JSON.parse(match[0]);
          } catch (e2) {
            console.error('Shape Program JSON parse error');
            lastError = 'JSON parse error';
            continue;
          }
        } else {
          lastError = 'No JSON found';
          continue;
        }
      }

      // Validate the shape program
      const validation = validateShapeProgram(program);
      if (!validation.valid) {
        console.error('Shape Program validation failed:', validation.errors);
        lastError = 'Validation failed';
        continue;
      }

      // Add metadata
      program.prompt = prompt;
      program.difficulty = difficulty;

      console.log(`Shape Program generated for "${prompt}" with ${program.parts.length} parts`);
      return program;

    } catch (error: any) {
      if (error.name === 'AbortError') {
        lastError = 'timeout';
        console.error('Shape Program API timeout');
      } else {
        lastError = error.message || 'unknown error';
        console.error('Shape Program error:', error);
      }
    }
  }

  console.error(`Shape Program failed after ${maxRetries + 1} attempts: ${lastError}`);
  return null;
}

// ============================================
// PROCEDURAL GENERATION (fallback)
// ============================================

// Primitive shape functions
function addEllipsoid(cells: Set<string>, center: Cell, radii: Cell): void {
  const { x: cx, y: cy, z: cz } = center;
  const { x: rx, y: ry, z: rz } = radii;
  for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const dz = (z - cz) / rz;
        if (dx * dx + dy * dy + dz * dz <= 1) {
          cells.add(`${x},${y},${z}`);
        }
      }
    }
  }
}

function addBox(cells: Set<string>, min: Cell, max: Cell): void {
  for (let x = min.x; x <= max.x; x++) {
    for (let y = min.y; y <= max.y; y++) {
      for (let z = min.z; z <= max.z; z++) {
        cells.add(`${x},${y},${z}`);
      }
    }
  }
}

function addCylinder(cells: Set<string>, base: Cell, height: number, radius: number, axis: 'x' | 'y' | 'z' = 'z'): void {
  for (let h = 0; h < height; h++) {
    for (let a = -Math.ceil(radius); a <= Math.ceil(radius); a++) {
      for (let b = -Math.ceil(radius); b <= Math.ceil(radius); b++) {
        if (a * a + b * b <= radius * radius) {
          if (axis === 'z') cells.add(`${base.x + a},${base.y + b},${base.z + h}`);
          else if (axis === 'y') cells.add(`${base.x + a},${base.y + h},${base.z + b}`);
          else cells.add(`${base.x + h},${base.y + a},${base.z + b}`);
        }
      }
    }
  }
}

function addLine(cells: Set<string>, from: Cell, to: Cell): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const x = Math.round(from.x + dx * t);
    const y = Math.round(from.y + dy * t);
    const z = Math.round(from.z + dz * t);
    cells.add(`${x},${y},${z}`);
  }
}

// Template generators - 2D silhouette style like real Kadu models
// Models are "pixel art" viewed from front, with minimal depth (1-2 layers)

// Helper to add a 2D silhouette (x = width, z = height, y = depth layer)
function addSilhouette(cells: Set<string>, pixels: number[][], offsetX = 0, offsetZ = 0, depth = 0): void {
  // pixels[row][col] where row 0 is TOP of the silhouette
  const height = pixels.length;
  for (let row = 0; row < height; row++) {
    const z = height - 1 - row + offsetZ; // Flip so row 0 is at top
    for (let col = 0; col < pixels[row].length; col++) {
      if (pixels[row][col]) {
        const x = col + offsetX;
        cells.add(`${x},${depth},${z}`);
      }
    }
  }
}

function generateDeer(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // Deer silhouette - front layer (y=0)
  // 1 = filled, 0 = empty
  const deerFront = [
    // Antlers (top)
    [0,1,0,0,0,0,0,1,0],
    [1,1,0,0,0,0,0,1,1],
    [0,1,0,0,0,0,0,1,0],
    // Ears
    [0,1,1,0,0,0,1,1,0],
    // Head
    [0,0,1,1,1,1,1,0,0],
    [0,0,1,1,1,1,1,0,0],
    [0,0,0,1,1,1,0,0,0],
    // Neck
    [0,0,0,1,1,1,0,0,0],
    [0,0,0,1,1,1,0,0,0],
    // Body
    [0,0,1,1,1,1,1,0,0],
    [0,1,1,1,1,1,1,1,0],
    [0,1,1,1,1,1,1,1,0],
    [0,1,1,1,1,1,1,1,0],
    // Legs
    [0,1,1,0,0,0,1,1,0],
    [0,1,1,0,0,0,1,1,0],
    [0,1,1,0,0,0,1,1,0],
    [0,1,0,0,0,0,0,1,0],
  ];

  // Front layer
  addSilhouette(cells, deerFront, -4, 0, 0);

  // Middle layer - connecting pieces (y=1)
  const deerMiddle = [
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,1,1,1,0,0,0],
    [0,0,0,1,1,1,0,0,0],
    [0,0,0,1,1,1,0,0,0],
    [0,0,0,1,1,1,0,0,0],
    [0,0,0,1,1,1,0,0,0],
    [0,0,1,1,1,1,1,0,0],
    [0,1,1,1,1,1,1,1,0],
    [0,1,1,1,1,1,1,1,0],
    [0,1,1,1,1,1,1,1,0],
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
    [0,0,0,0,0,0,0,0,0],
  ];
  addSilhouette(cells, deerMiddle, -4, 0, 1);

  // Back layer (y=2) - similar to front for 3D effect
  if (difficulty !== 'easy') {
    const deerBack = [
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,0],
      [0,1,1,1,1,1,1,1,0],
      [0,1,1,1,1,1,1,1,0],
      [0,1,1,0,0,0,1,1,0],
      [0,1,1,0,0,0,1,1,0],
      [0,1,1,0,0,0,1,1,0],
      [0,1,0,0,0,0,0,1,0],
    ];
    addSilhouette(cells, deerBack, -4, 0, 2);

    // Extra depth for hard mode (y=3)
    if (difficulty === 'hard') {
      const deerDeep = [
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,1,1,1,0,0,0],
        [0,0,1,1,1,1,1,0,0],
        [0,0,1,1,1,1,1,0,0],
        [0,0,1,1,1,1,1,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0],
      ];
      addSilhouette(cells, deerDeep, -4, 0, 3);
    }
  }

  return parseCells(cells);
}

// DOG generator - different from cat (floppy ears, different body shape)
function generateDog(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // HORIZONTAL dog - viewed from the side
  // Dogs have: floppy/upright ears, longer snout, wagging tail

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 10 wide x 5 tall
    const dogEasy = [
      [0,1,1,0,0,0,0,0,0,0],  // ears (floppy)
      [0,1,1,1,0,0,0,0,0,1],  // head + tail up
      [1,1,1,1,1,1,1,1,1,0],  // body
      [0,0,1,0,0,0,1,0,0,0],  // legs
      [0,0,1,0,0,0,1,0,0,0],  // paws
    ];
    addSilhouette(cells, dogEasy, -5, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 14 wide x 7 tall
    const dogMedium = [
      [0,0,1,1,0,0,0,0,0,0,0,0,0,0],  // ear
      [0,1,1,1,1,0,0,0,0,0,0,0,0,0],  // head top
      [1,1,1,1,1,1,0,0,0,0,0,0,1,1],  // snout + tail
      [0,1,0,1,1,1,1,1,1,1,1,1,1,0],  // eye + body
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0],  // body
      [0,0,0,1,1,0,0,0,1,1,0,0,0,0],  // legs
      [0,0,0,1,0,0,0,0,0,1,0,0,0,0],  // paws
    ];
    addSilhouette(cells, dogMedium, -7, 0, 0);
    // Depth
    const dogMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,0,0,0,0,0,0,0,0,0,0],
      [0,1,1,1,1,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, dogMediumDepth, -7, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 18 wide x 9 tall
    const dogHard = [
      [0,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0],  // ear
      [0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0],  // ear
      [0,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,1,1],  // head + tail
      [1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,1,1,1],  // snout + tail
      [0,1,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // eye + body
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],  // body
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0],  // lower body
      [0,0,0,0,1,1,0,0,0,0,1,1,0,0,0,0,0,0],  // legs
      [0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,0],  // paws
    ];
    addSilhouette(cells, dogHard, -9, 0, 0);
    const dogHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, dogHardDepth, -9, 0, 1);
    addSilhouette(cells, dogHardDepth, -9, 0, 2);
  }

  return parseCells(cells);
}

// BIRD generator - wings spread, beak, tail feathers
function generateBird(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // BIRD viewed from SIDE - flying pose with wings spread up/down
  // Head on left, tail on right, wings extending vertically

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 10 wide x 8 tall - simple flying bird
    const birdEasy = [
      [0,0,0,0,1,0,0,0,0,0],  // wing tip up
      [0,0,0,0,1,1,0,0,0,0],  // wing up
      [0,0,1,1,1,1,1,0,0,0],  // wing + body
      [1,1,1,1,1,1,1,1,1,0],  // beak + head + body + tail
      [0,0,1,1,1,1,1,0,0,0],  // body + wing
      [0,0,0,0,1,1,0,0,0,0],  // wing down
      [0,0,0,0,1,0,0,0,0,0],  // wing tip down
    ];
    addSilhouette(cells, birdEasy, -5, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 14 wide x 10 tall
    const birdMedium = [
      [0,0,0,0,0,1,0,0,0,0,0,0,0,0],  // wing tip
      [0,0,0,0,1,1,1,0,0,0,0,0,0,0],  // wing
      [0,0,0,0,1,1,1,0,0,0,0,0,0,0],  // wing
      [0,0,0,1,1,1,1,1,1,0,0,0,0,0],  // wing + body
      [0,1,1,1,1,1,1,1,1,1,1,1,1,0],  // beak + head + body + tail
      [1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // head + body + tail feathers
      [0,0,0,1,1,1,1,1,1,0,0,0,0,0],  // body + wing
      [0,0,0,0,1,1,1,0,0,0,0,0,0,0],  // wing
      [0,0,0,0,1,1,1,0,0,0,0,0,0,0],  // wing
      [0,0,0,0,0,1,0,0,0,0,0,0,0,0],  // wing tip
    ];
    addSilhouette(cells, birdMedium, -7, 0, 0);
    // Depth for body
    const birdMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,0,0,0,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,0,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,0,0,0,0],  // body depth
      [0,0,0,0,1,1,1,1,0,0,0,0,0,0],  // body depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, birdMediumDepth, -7, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 18 wide x 14 tall - detailed eagle/hawk
    const birdHard = [
      [0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0],  // wing tip
      [0,0,0,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0],  // wing
      [0,0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0],  // wing
      [0,0,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0],  // wing
      [0,0,0,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0],  // wing + body top
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0],  // body
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // beak + head + body + tail
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // head + body + tail feathers
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0],  // body
      [0,0,0,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0],  // body + wing
      [0,0,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0],  // wing
      [0,0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0],  // wing
      [0,0,0,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0],  // wing
      [0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0],  // wing tip
    ];
    addSilhouette(cells, birdHard, -9, 0, 0);
    const birdHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0],  // body depth
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0],  // body depth
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0],  // body depth
      [0,0,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0],  // body depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, birdHardDepth, -9, 0, 1);
    addSilhouette(cells, birdHardDepth, -9, 0, 2);
  }

  return parseCells(cells);
}

// FISH generator - streamlined body, fins, tail
function generateFish(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // Fish viewed from side

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 10 wide x 5 tall
    const fishEasy = [
      [0,0,0,0,0,1,0,0,0,0],  // dorsal fin
      [0,0,1,1,1,1,1,1,0,0],  // body top
      [1,1,1,1,1,1,1,1,1,0],  // body + tail
      [0,0,1,1,1,1,1,1,0,0],  // body bottom
      [0,0,0,0,0,1,0,0,0,0],  // bottom fin
    ];
    addSilhouette(cells, fishEasy, -5, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 14 wide x 7 tall
    const fishMedium = [
      [0,0,0,0,0,0,0,1,1,0,0,0,0,0],  // dorsal fin
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0],  // dorsal
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1],  // body + tail
      [0,0,1,1,0,1,1,1,1,1,1,1,0,0],  // eye + body
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1],  // body + tail
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0],  // lower
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0],  // bottom fin
    ];
    addSilhouette(cells, fishMedium, -7, 0, 0);
    // Depth
    const fishMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, fishMediumDepth, -7, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 18 wide x 9 tall
    const fishHard = [
      [0,0,0,0,0,0,0,0,0,1,1,0,0,0,0,0,0,0],  // dorsal tip
      [0,0,0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],  // dorsal
      [0,0,0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],  // dorsal
      [0,0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1],  // body + tail
      [0,0,0,1,1,0,0,1,1,1,1,1,1,1,1,1,0,0],  // eye + body
      [0,0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1],  // body + tail
      [0,0,0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],  // lower body
      [0,0,0,0,0,0,0,0,1,1,1,0,0,0,0,0,0,0],  // bottom fin
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0],  // fin tip
    ];
    addSilhouette(cells, fishHard, -9, 0, 0);
    const fishHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,0,0,0,0,1,1,1,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, fishHardDepth, -9, 0, 1);
    addSilhouette(cells, fishHardDepth, -9, 0, 2);
  }

  return parseCells(cells);
}

// RABBIT generator - long ears, round body, small tail
function generateRabbit(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // Rabbit sitting - viewed from side

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 7 wide x 8 tall
    const rabbitEasy = [
      [0,1,0,1,0,0,0],  // ears
      [0,1,0,1,0,0,0],  // ears
      [0,1,1,1,0,0,0],  // head
      [0,1,1,1,0,0,0],  // head
      [0,0,1,1,1,0,0],  // body
      [0,0,1,1,1,1,0],  // body + tail
      [0,0,1,1,1,0,0],  // legs
      [0,0,1,0,1,0,0],  // feet
    ];
    addSilhouette(cells, rabbitEasy, -3, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 10 wide x 11 tall
    const rabbitMedium = [
      [0,0,1,0,0,1,0,0,0,0],  // ear tips
      [0,0,1,0,0,1,0,0,0,0],  // ears
      [0,0,1,1,1,1,0,0,0,0],  // ears connect
      [0,0,1,1,1,1,0,0,0,0],  // head top
      [0,1,0,1,1,0,1,0,0,0],  // eyes
      [0,0,1,1,1,1,0,0,0,0],  // snout
      [0,0,0,1,1,1,1,0,0,0],  // neck
      [0,0,0,1,1,1,1,1,1,0],  // body + tail
      [0,0,0,1,1,1,1,1,0,0],  // body
      [0,0,1,1,0,1,1,0,0,0],  // legs
      [0,0,1,0,0,0,1,0,0,0],  // feet
    ];
    addSilhouette(cells, rabbitMedium, -5, 0, 0);
    // Depth
    const rabbitMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,0,0,0,0,0],
      [0,0,0,1,1,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,0,0,0],
      [0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, rabbitMediumDepth, -5, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 13 wide x 14 tall
    const rabbitHard = [
      [0,0,0,1,1,0,0,1,1,0,0,0,0],  // ear tips
      [0,0,0,1,1,0,0,1,1,0,0,0,0],  // ears
      [0,0,0,1,1,0,0,1,1,0,0,0,0],  // ears
      [0,0,0,1,1,1,1,1,1,0,0,0,0],  // ears connect
      [0,0,1,1,1,1,1,1,1,1,0,0,0],  // head top
      [0,0,1,1,1,1,1,1,1,1,0,0,0],  // head
      [0,1,1,0,1,1,1,0,1,1,1,0,0],  // eyes
      [0,0,1,1,1,1,1,1,1,1,0,0,0],  // face
      [0,0,0,1,1,1,1,1,1,0,0,0,0],  // snout
      [0,0,0,0,1,1,1,1,1,1,0,0,0],  // neck
      [0,0,0,0,1,1,1,1,1,1,1,1,1],  // body + tail
      [0,0,0,0,1,1,1,1,1,1,1,0,0],  // body
      [0,0,0,1,1,1,0,0,1,1,1,0,0],  // legs
      [0,0,0,1,1,0,0,0,0,1,1,0,0],  // feet
    ];
    addSilhouette(cells, rabbitHard, -6, 0, 0);
    const rabbitHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,0,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, rabbitHardDepth, -6, 0, 1);
    addSilhouette(cells, rabbitHardDepth, -6, 0, 2);
  }

  return parseCells(cells);
}

function generateBulldog(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // French bulldog: big bat ears, flat face, stocky body, short tail

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 8 wide x 6 tall
    const bulldogEasy = [
      [0,1,0,0,0,1,0,0],  // bat ears
      [1,1,1,1,1,1,1,0],  // big head
      [0,1,1,1,1,1,0,0],  // face
      [0,1,1,1,1,1,1,0],  // stocky body
      [0,0,1,0,0,1,0,0],  // legs
      [0,0,1,0,0,1,0,0],  // paws
    ];
    addSilhouette(cells, bulldogEasy, -4, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 12 wide x 8 tall
    const bulldogMedium = [
      [0,0,1,0,0,0,0,1,0,0,0,0],  // bat ears
      [0,1,1,0,0,0,0,1,1,0,0,0],  // ears
      [0,1,1,1,1,1,1,1,1,0,0,0],  // head
      [1,1,0,1,1,1,0,1,1,0,0,0],  // eyes + face
      [0,1,1,1,1,1,1,1,1,1,0,0],  // neck/body
      [0,0,1,1,1,1,1,1,1,1,1,0],  // stocky body
      [0,0,0,1,1,0,0,1,1,0,0,0],  // legs
      [0,0,0,1,0,0,0,0,1,0,0,0],  // paws
    ];
    addSilhouette(cells, bulldogMedium, -6, 0, 0);
    const bulldogMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,1,1,0,0,0,0],
      [0,0,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, bulldogMediumDepth, -6, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 16 wide x 10 tall
    const bulldogHard = [
      [0,0,0,1,1,0,0,0,0,1,1,0,0,0,0,0],  // bat ear tips
      [0,0,1,1,1,0,0,0,0,1,1,1,0,0,0,0],  // bat ears
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // top head
      [0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],  // head
      [1,1,1,0,1,1,1,1,0,1,1,1,1,0,0,0],  // eyes + flat face
      [0,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // lower face
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // neck + body
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,0],  // stocky body
      [0,0,0,0,1,1,1,0,0,0,1,1,1,0,0,0],  // legs
      [0,0,0,0,1,1,0,0,0,0,0,1,1,0,0,0],  // paws
    ];
    addSilhouette(cells, bulldogHard, -8, 0, 0);
    const bulldogHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,0,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, bulldogHardDepth, -8, 0, 1);
    addSilhouette(cells, bulldogHardDepth, -8, 0, 2);
  }

  return parseCells(cells);
}

function generateLion(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // HORIZONTAL walking cat/lion - viewed from the side
  // Difficulty = resolution (more pixels = more detailed, same shape)

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 10 wide x 6 tall (simple, chunky pixel art)
    const catEasy = [
      [0,0,1,0,0,0,0,0,0,0],  // ear
      [0,1,1,1,0,0,0,0,0,1],  // head + tail tip
      [0,1,1,1,1,1,1,1,1,1],  // body
      [0,0,1,0,0,1,1,0,0,0],  // legs
      [0,0,1,0,0,0,1,0,0,0],  // lower legs
    ];
    addSilhouette(cells, catEasy, -5, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 14 wide x 8 tall (more detail)
    const catMedium = [
      [0,0,0,1,0,0,0,0,0,0,0,0,0,0],  // ear tip
      [0,0,1,1,0,0,0,0,0,0,0,0,0,0],  // ear
      [0,1,1,1,1,0,0,0,0,0,0,0,1,1],  // head + tail
      [0,1,0,1,1,1,1,1,1,1,1,1,1,0],  // eye + body + tail
      [0,1,1,1,1,1,1,1,1,1,1,1,0,0],  // body
      [0,0,0,1,1,0,0,0,1,1,0,0,0,0],  // legs
      [0,0,0,1,0,0,0,0,0,1,0,0,0,0],  // lower legs
      [0,0,0,1,0,0,0,0,0,1,0,0,0,0],  // paws
    ];
    addSilhouette(cells, catMedium, -7, 0, 0);
    // Add depth layer
    const catMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,0,0,0,0,0,0,0,0,0,0],  // head depth
      [0,0,1,1,1,1,1,1,1,1,1,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,1,0,0,0],  // body depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, catMediumDepth, -7, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 18 wide x 10 tall (detailed, smooth curves)
    const catHard = [
      [0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0],  // ear tip
      [0,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0],  // ear
      [0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,1,1],  // top head + tail
      [0,1,1,1,1,1,1,0,0,0,0,0,0,0,0,1,1,1],  // head + tail
      [0,1,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // eye + body
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // body
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // lower body
      [0,0,0,0,1,1,0,0,0,0,1,1,0,0,0,0,0,0],  // upper legs
      [0,0,0,0,1,1,0,0,0,0,1,1,0,0,0,0,0,0],  // lower legs
      [0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,0],  // paws
    ];
    addSilhouette(cells, catHard, -9, 0, 0);
    // Depth layers for 3D effect
    const catHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0],  // head depth
      [0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0],  // head depth
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // body depth
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0],  // lower body depth
      [0,0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,0,0],  // leg depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, catHardDepth, -9, 0, 1);
    addSilhouette(cells, catHardDepth, -9, 0, 2);  // Extra depth for hard
  }

  return parseCells(cells);
}

function generateShip(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // SHIP/BOAT viewed from the side - pixel art style
  // Difficulty = resolution (more detail, same shape)

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 10 wide x 8 tall (simple pirate ship)
    const shipEasy = [
      [0,0,0,0,0,1,0,0,0,0],  // flag
      [0,0,0,0,0,1,0,0,0,0],  // mast top
      [0,0,0,0,0,1,0,0,0,0],  // mast
      [0,0,0,1,1,1,1,1,0,0],  // sail
      [0,0,0,0,0,1,0,0,0,0],  // mast
      [0,1,1,1,1,1,1,1,1,0],  // deck
      [1,1,1,1,1,1,1,1,1,1],  // hull
      [0,1,1,1,1,1,1,1,1,0],  // hull bottom
    ];
    addSilhouette(cells, shipEasy, -5, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 14 wide x 11 tall
    const shipMedium = [
      [0,0,0,0,0,0,0,1,1,0,0,0,0,0],  // flag
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0],  // mast top
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0],  // mast
      [0,0,0,0,1,1,1,1,1,1,1,0,0,0],  // sail top
      [0,0,0,0,1,1,1,1,1,1,1,0,0,0],  // sail
      [0,0,0,0,0,1,1,1,1,1,0,0,0,0],  // sail bottom
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0],  // mast
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0],  // deck
      [0,1,1,1,1,1,1,1,1,1,1,1,1,0],  // hull top
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1],  // hull
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0],  // hull bottom
    ];
    addSilhouette(cells, shipMedium, -7, 0, 0);
    // Add depth
    const shipMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0],  // deck depth
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0],  // hull depth
      [0,1,1,1,1,1,1,1,1,1,1,1,1,0],  // hull depth
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0],  // hull bottom
    ];
    addSilhouette(cells, shipMediumDepth, -7, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 18 wide x 14 tall (detailed ship)
    const shipHard = [
      [0,0,0,0,0,0,0,0,0,1,1,0,0,0,0,0,0,0],  // flag
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0],  // mast top
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0],  // mast
      [0,0,0,0,0,0,1,1,1,1,1,1,1,0,0,0,0,0],  // sail top
      [0,0,0,0,0,1,1,1,1,1,1,1,1,1,0,0,0,0],  // sail
      [0,0,0,0,0,1,1,1,1,1,1,1,1,1,0,0,0,0],  // sail
      [0,0,0,0,0,0,1,1,1,1,1,1,1,0,0,0,0,0],  // sail
      [0,0,0,0,0,0,0,1,1,1,1,1,0,0,0,0,0,0],  // sail bottom
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0],  // mast
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],  // deck rail
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // deck
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // hull top
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],  // hull
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],  // hull bottom (keel)
    ];
    addSilhouette(cells, shipHard, -9, 0, 0);
    // Add multiple depth layers
    const shipHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // deck depth
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],  // deck depth
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // hull depth
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // hull depth
      [0,0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // hull bottom
    ];
    addSilhouette(cells, shipHardDepth, -9, 0, 1);
    addSilhouette(cells, shipHardDepth, -9, 0, 2);
  }

  return parseCells(cells);
}

function generateRocket(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // ROCKET viewed from side - pixel art style (vertical)
  // Difficulty = resolution (more detail, same shape)

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 5 wide x 12 tall
    const rocketEasy = [
      [0,0,1,0,0],  // nose tip
      [0,0,1,0,0],  // nose
      [0,1,1,1,0],  // nose base
      [0,1,1,1,0],  // body
      [0,1,0,1,0],  // window
      [0,1,1,1,0],  // body
      [0,1,1,1,0],  // body
      [0,1,1,1,0],  // body
      [1,1,1,1,1],  // fins top
      [1,0,1,0,1],  // fins + body
      [1,0,1,0,1],  // fins + exhaust
      [0,0,1,0,0],  // flame
    ];
    addSilhouette(cells, rocketEasy, -2, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 7 wide x 16 tall
    const rocketMedium = [
      [0,0,0,1,0,0,0],  // tip
      [0,0,1,1,1,0,0],  // nose
      [0,0,1,1,1,0,0],  // nose
      [0,1,1,1,1,1,0],  // nose base
      [0,1,1,1,1,1,0],  // body
      [0,1,1,0,1,1,0],  // window
      [0,1,1,0,1,1,0],  // window
      [0,1,1,1,1,1,0],  // body
      [0,1,1,1,1,1,0],  // body
      [0,1,1,1,1,1,0],  // body
      [0,1,1,1,1,1,0],  // body
      [1,1,1,1,1,1,1],  // fins
      [1,1,0,1,0,1,1],  // fins + body
      [1,0,0,1,0,0,1],  // fins + exhaust
      [0,0,1,1,1,0,0],  // flame
      [0,0,0,1,0,0,0],  // flame tip
    ];
    addSilhouette(cells, rocketMedium, -3, 0, 0);
    // Add depth
    const rocketMediumDepth = [
      [0,0,0,0,0,0,0],
      [0,0,0,1,0,0,0],
      [0,0,0,1,0,0,0],
      [0,0,1,1,1,0,0],
      [0,0,1,1,1,0,0],
      [0,0,1,1,1,0,0],
      [0,0,1,1,1,0,0],
      [0,0,1,1,1,0,0],
      [0,0,1,1,1,0,0],
      [0,0,1,1,1,0,0],
      [0,0,1,1,1,0,0],
      [0,0,1,1,1,0,0],
      [0,0,0,1,0,0,0],
      [0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, rocketMediumDepth, -3, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 9 wide x 20 tall
    const rocketHard = [
      [0,0,0,0,1,0,0,0,0],  // tip
      [0,0,0,1,1,1,0,0,0],  // nose
      [0,0,0,1,1,1,0,0,0],  // nose
      [0,0,1,1,1,1,1,0,0],  // nose
      [0,0,1,1,1,1,1,0,0],  // nose base
      [0,1,1,1,1,1,1,1,0],  // body
      [0,1,1,1,1,1,1,1,0],  // body
      [0,1,1,0,0,0,1,1,0],  // window top
      [0,1,1,0,0,0,1,1,0],  // window
      [0,1,1,0,0,0,1,1,0],  // window bottom
      [0,1,1,1,1,1,1,1,0],  // body
      [0,1,1,1,1,1,1,1,0],  // body
      [0,1,1,1,1,1,1,1,0],  // body
      [0,1,1,1,1,1,1,1,0],  // body
      [1,1,1,1,1,1,1,1,1],  // fins
      [1,1,1,0,1,0,1,1,1],  // fins
      [1,1,0,0,1,0,0,1,1],  // fins + body
      [1,0,0,1,1,1,0,0,1],  // fins + exhaust
      [0,0,0,1,1,1,0,0,0],  // flame
      [0,0,0,0,1,0,0,0,0],  // flame tip
    ];
    addSilhouette(cells, rocketHard, -4, 0, 0);
    const rocketHardDepth = [
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,0,0,0,0],
      [0,0,0,0,1,0,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,0,0,1,0,0,0,0],
      [0,0,0,0,1,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, rocketHardDepth, -4, 0, 1);
    addSilhouette(cells, rocketHardDepth, -4, 0, 2);
  }

  return parseCells(cells);
}

function generateTree(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // TREE viewed from side - pixel art style
  // Difficulty = resolution (more detail, same shape)

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 7 wide x 10 tall
    const treeEasy = [
      [0,0,0,1,0,0,0],  // top
      [0,0,1,1,1,0,0],  // canopy
      [0,1,1,1,1,1,0],  // canopy
      [1,1,1,1,1,1,1],  // canopy wide
      [0,1,1,1,1,1,0],  // canopy
      [0,0,1,1,1,0,0],  // canopy
      [0,0,0,1,0,0,0],  // trunk
      [0,0,0,1,0,0,0],  // trunk
      [0,0,0,1,0,0,0],  // trunk
      [0,0,1,1,1,0,0],  // roots
    ];
    addSilhouette(cells, treeEasy, -3, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 9 wide x 14 tall
    const treeMedium = [
      [0,0,0,0,1,0,0,0,0],  // top
      [0,0,0,1,1,1,0,0,0],  // canopy
      [0,0,1,1,1,1,1,0,0],  // canopy
      [0,1,1,1,1,1,1,1,0],  // canopy
      [1,1,1,1,1,1,1,1,1],  // canopy wide
      [1,1,1,1,1,1,1,1,1],  // canopy wide
      [0,1,1,1,1,1,1,1,0],  // canopy
      [0,0,1,1,1,1,1,0,0],  // canopy
      [0,0,0,1,1,1,0,0,0],  // lower canopy
      [0,0,0,0,1,0,0,0,0],  // trunk
      [0,0,0,0,1,0,0,0,0],  // trunk
      [0,0,0,0,1,0,0,0,0],  // trunk
      [0,0,0,0,1,0,0,0,0],  // trunk
      [0,0,0,1,1,1,0,0,0],  // roots
    ];
    addSilhouette(cells, treeMedium, -4, 0, 0);
    // Add depth for 3D effect
    const treeMediumDepth = [
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,0,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,0],
      [0,1,1,1,1,1,1,1,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, treeMediumDepth, -4, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 11 wide x 18 tall
    const treeHard = [
      [0,0,0,0,0,1,0,0,0,0,0],  // top tip
      [0,0,0,0,1,1,1,0,0,0,0],  // top
      [0,0,0,1,1,1,1,1,0,0,0],  // canopy
      [0,0,1,1,1,1,1,1,1,0,0],  // canopy
      [0,1,1,1,1,1,1,1,1,1,0],  // canopy
      [1,1,1,1,1,1,1,1,1,1,1],  // canopy wide
      [1,1,1,1,1,1,1,1,1,1,1],  // canopy wide
      [1,1,1,1,1,1,1,1,1,1,1],  // canopy wide
      [0,1,1,1,1,1,1,1,1,1,0],  // canopy
      [0,0,1,1,1,1,1,1,1,0,0],  // canopy
      [0,0,0,1,1,1,1,1,0,0,0],  // lower canopy
      [0,0,0,0,1,1,1,0,0,0,0],  // lower canopy
      [0,0,0,0,0,1,0,0,0,0,0],  // trunk
      [0,0,0,0,0,1,0,0,0,0,0],  // trunk
      [0,0,0,0,0,1,0,0,0,0,0],  // trunk
      [0,0,0,0,0,1,0,0,0,0,0],  // trunk
      [0,0,0,0,1,1,1,0,0,0,0],  // trunk base
      [0,0,0,1,1,1,1,1,0,0,0],  // roots
    ];
    addSilhouette(cells, treeHard, -5, 0, 0);
    const treeHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,1,0,0,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,1,1,0,0],
      [0,1,1,1,1,1,1,1,1,1,0],
      [0,1,1,1,1,1,1,1,1,1,0],
      [0,1,1,1,1,1,1,1,1,1,0],
      [0,0,1,1,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, treeHardDepth, -5, 0, 1);
    addSilhouette(cells, treeHardDepth, -5, 0, 2);
  }

  return parseCells(cells);
}

function generateHouse(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // HOUSE viewed from front - pixel art style
  // Difficulty = resolution (more detail, same shape)

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 9 wide x 9 tall
    const houseEasy = [
      [0,0,0,0,1,0,0,0,0],  // roof peak
      [0,0,0,1,1,1,0,0,0],  // roof
      [0,0,1,1,1,1,1,0,0],  // roof
      [0,1,1,1,1,1,1,1,0],  // roof edge
      [0,1,1,1,1,1,1,1,0],  // wall + window
      [0,1,1,0,1,0,1,1,0],  // windows
      [0,1,1,1,1,1,1,1,0],  // wall
      [0,1,1,0,0,0,1,1,0],  // door
      [0,1,1,0,0,0,1,1,0],  // door
    ];
    addSilhouette(cells, houseEasy, -4, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 12 wide x 12 tall
    const houseMedium = [
      [0,0,0,0,0,1,1,0,0,0,0,0],  // chimney
      [0,0,0,0,0,1,1,0,0,0,0,0],  // chimney
      [0,0,0,0,1,1,1,1,0,0,0,0],  // roof peak
      [0,0,0,1,1,1,1,1,1,0,0,0],  // roof
      [0,0,1,1,1,1,1,1,1,1,0,0],  // roof
      [0,1,1,1,1,1,1,1,1,1,1,0],  // roof edge
      [0,1,1,1,1,1,1,1,1,1,1,0],  // wall
      [0,1,1,0,0,1,1,0,0,1,1,0],  // windows
      [0,1,1,0,0,1,1,0,0,1,1,0],  // windows
      [0,1,1,1,1,1,1,1,1,1,1,0],  // wall
      [0,1,1,1,0,0,0,0,1,1,1,0],  // door
      [0,1,1,1,0,0,0,0,1,1,1,0],  // door
    ];
    addSilhouette(cells, houseMedium, -6, 0, 0);
    // Add depth
    const houseMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,0,0],
    ];
    addSilhouette(cells, houseMediumDepth, -6, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 15 wide x 15 tall
    const houseHard = [
      [0,0,0,0,0,0,1,1,0,0,0,0,0,0,0],  // chimney
      [0,0,0,0,0,0,1,1,0,0,0,0,0,0,0],  // chimney
      [0,0,0,0,0,0,1,1,1,0,0,0,0,0,0],  // chimney
      [0,0,0,0,0,1,1,1,1,1,0,0,0,0,0],  // roof peak
      [0,0,0,0,1,1,1,1,1,1,1,0,0,0,0],  // roof
      [0,0,0,1,1,1,1,1,1,1,1,1,0,0,0],  // roof
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],  // roof
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // roof edge
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // wall top
      [0,1,1,0,0,1,1,1,1,0,0,1,1,1,0],  // windows
      [0,1,1,0,0,1,1,1,1,0,0,1,1,1,0],  // windows
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // wall
      [0,1,1,1,1,0,0,0,0,0,1,1,1,1,0],  // door top
      [0,1,1,1,1,0,0,0,0,0,1,1,1,1,0],  // door
      [0,1,1,1,1,0,0,0,0,0,1,1,1,1,0],  // door bottom
    ];
    addSilhouette(cells, houseHard, -7, 0, 0);
    const houseHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
    ];
    addSilhouette(cells, houseHardDepth, -7, 0, 1);
    addSilhouette(cells, houseHardDepth, -7, 0, 2);
  }

  return parseCells(cells);
}

// ELEPHANT generator - big ears, trunk, tusks
function generateElephant(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // Elephant viewed from side - pixel art style

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 12 wide x 8 tall
    const elephantEasy = [
      [0,0,0,1,1,1,0,0,0,0,0,0],  // head top
      [0,0,1,1,1,1,1,0,0,0,0,0],  // head
      [1,1,1,1,1,1,1,1,1,1,1,0],  // ear + body
      [0,0,1,1,1,1,1,1,1,1,1,1],  // body
      [0,0,0,1,0,1,1,1,1,1,0,0],  // trunk + body
      [0,0,0,1,0,0,1,0,0,1,0,0],  // trunk + legs
      [0,0,0,1,0,0,1,0,0,1,0,0],  // legs
      [0,0,0,0,0,0,1,0,0,1,0,0],  // feet
    ];
    addSilhouette(cells, elephantEasy, -6, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 16 wide x 11 tall
    const elephantMedium = [
      [0,0,0,0,1,1,1,1,0,0,0,0,0,0,0,0],  // head top
      [0,0,0,1,1,1,1,1,1,0,0,0,0,0,0,0],  // head
      [0,0,1,1,1,1,1,1,1,1,0,0,0,0,0,0],  // head
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // ear + body
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // ear + body
      [0,0,0,1,1,0,1,1,1,1,1,1,1,1,1,1],  // trunk + body + tail
      [0,0,0,1,0,0,0,1,1,0,0,1,1,0,0,0],  // trunk + legs
      [0,0,0,1,0,0,0,1,1,0,0,1,1,0,0,0],  // trunk + legs
      [0,0,0,1,0,0,0,1,0,0,0,0,1,0,0,0],  // trunk + legs
      [0,0,1,1,0,0,0,1,0,0,0,0,1,0,0,0],  // trunk tip + feet
      [0,0,0,0,0,0,0,1,0,0,0,0,1,0,0,0],  // feet
    ];
    addSilhouette(cells, elephantMedium, -8, 0, 0);
    // Depth
    const elephantMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,0,0,0,0,1,1,1,1,1,1,1,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, elephantMediumDepth, -8, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 20 wide x 14 tall
    const elephantHard = [
      [0,0,0,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0],  // head top
      [0,0,0,0,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0],  // head
      [0,0,0,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0],  // head
      [0,0,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0],  // head
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],  // ear + body
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // ear + body
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // ear + body
      [0,0,0,0,1,1,0,0,1,1,1,1,1,1,1,1,1,1,1,1],  // trunk + body + tail
      [0,0,0,0,1,0,0,0,0,1,1,1,0,0,1,1,1,0,0,0],  // trunk + legs
      [0,0,0,0,1,0,0,0,0,1,1,0,0,0,0,1,1,0,0,0],  // trunk + legs
      [0,0,0,0,1,0,0,0,0,1,1,0,0,0,0,1,1,0,0,0],  // trunk + legs
      [0,0,0,1,1,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0],  // trunk + feet
      [0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0],  // trunk tip + feet
      [0,0,1,1,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0,0],  // trunk curl + feet
    ];
    addSilhouette(cells, elephantHard, -10, 0, 0);
    const elephantHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],
      [0,0,0,0,0,0,0,0,0,1,1,1,1,1,1,1,1,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, elephantHardDepth, -10, 0, 1);
    addSilhouette(cells, elephantHardDepth, -10, 0, 2);
  }

  return parseCells(cells);
}

// BUTTERFLY generator - symmetrical wings, body, antennae
function generateButterfly(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // Butterfly viewed from above - wings spread

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 11 wide x 7 tall
    const butterflyEasy = [
      [1,0,0,0,0,1,0,0,0,0,1],  // antennae + wing tips
      [0,1,1,0,0,1,0,0,1,1,0],  // upper wings
      [1,1,1,1,0,1,0,1,1,1,1],  // wings
      [1,1,1,1,1,1,1,1,1,1,1],  // wings wide
      [1,1,1,1,0,1,0,1,1,1,1],  // wings
      [0,1,1,0,0,1,0,0,1,1,0],  // lower wings
      [0,0,0,0,0,1,0,0,0,0,0],  // tail
    ];
    addSilhouette(cells, butterflyEasy, -5, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 15 wide x 10 tall
    const butterflyMedium = [
      [0,1,0,0,0,0,0,1,0,0,0,0,0,1,0],  // antennae
      [1,1,0,0,0,0,0,1,0,0,0,0,0,1,1],  // antennae + wing tips
      [0,1,1,1,0,0,0,1,0,0,0,1,1,1,0],  // upper wings
      [1,1,1,1,1,0,0,1,0,0,1,1,1,1,1],  // wings
      [1,1,1,1,1,1,0,1,0,1,1,1,1,1,1],  // wings
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],  // wings wide
      [1,1,1,1,1,1,0,1,0,1,1,1,1,1,1],  // wings
      [0,1,1,1,1,0,0,1,0,0,1,1,1,1,0],  // lower wings
      [0,0,1,1,0,0,0,1,0,0,0,1,1,0,0],  // lower wings
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],  // tail
    ];
    addSilhouette(cells, butterflyMedium, -7, 0, 0);
    // Slight depth for body
    const butterflyMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, butterflyMediumDepth, -7, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 19 wide x 13 tall
    const butterflyHard = [
      [0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,0,1,0,0],  // antennae
      [0,1,1,0,0,0,0,0,0,1,0,0,0,0,0,0,1,1,0],  // antennae
      [1,1,1,1,0,0,0,0,0,1,0,0,0,0,0,1,1,1,1],  // wing tips
      [0,1,1,1,1,1,0,0,0,1,0,0,0,1,1,1,1,1,0],  // upper wings
      [1,1,1,1,1,1,1,0,0,1,0,0,1,1,1,1,1,1,1],  // wings
      [1,1,1,1,1,1,1,1,0,1,0,1,1,1,1,1,1,1,1],  // wings
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],  // wings wide
      [1,1,1,1,1,1,1,1,0,1,0,1,1,1,1,1,1,1,1],  // wings
      [1,1,1,1,1,1,1,0,0,1,0,0,1,1,1,1,1,1,1],  // wings
      [0,1,1,1,1,1,0,0,0,1,0,0,0,1,1,1,1,1,0],  // lower wings
      [0,0,1,1,1,0,0,0,0,1,0,0,0,0,1,1,1,0,0],  // lower wings
      [0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,1,0,0,0],  // lower tips
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],  // tail
    ];
    addSilhouette(cells, butterflyHard, -9, 0, 0);
    const butterflyHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, butterflyHardDepth, -9, 0, 1);
  }

  return parseCells(cells);
}

// ROBOT generator - boxy head, body, arms, legs
function generateRobot(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // Robot standing upright - pixel art style

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 7 wide x 10 tall
    const robotEasy = [
      [0,0,1,1,1,0,0],  // antenna
      [0,1,1,1,1,1,0],  // head
      [0,1,0,1,0,1,0],  // eyes
      [0,1,1,1,1,1,0],  // head
      [1,0,1,1,1,0,1],  // arms + body
      [1,0,1,1,1,0,1],  // arms + body
      [0,0,1,1,1,0,0],  // body
      [0,0,1,0,1,0,0],  // legs
      [0,0,1,0,1,0,0],  // legs
      [0,1,1,0,1,1,0],  // feet
    ];
    addSilhouette(cells, robotEasy, -3, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 9 wide x 14 tall
    const robotMedium = [
      [0,0,0,0,1,0,0,0,0],  // antenna tip
      [0,0,0,1,1,1,0,0,0],  // antenna
      [0,0,1,1,1,1,1,0,0],  // head top
      [0,1,1,1,1,1,1,1,0],  // head
      [0,1,0,1,1,1,0,1,0],  // eyes
      [0,1,1,1,1,1,1,1,0],  // face
      [0,0,1,1,1,1,1,0,0],  // neck
      [1,1,1,1,1,1,1,1,1],  // shoulders + arms
      [1,1,0,1,1,1,0,1,1],  // arms + body
      [1,0,0,1,1,1,0,0,1],  // arms + body
      [0,0,0,1,1,1,0,0,0],  // body
      [0,0,1,1,0,1,1,0,0],  // legs
      [0,0,1,0,0,0,1,0,0],  // legs
      [0,1,1,0,0,0,1,1,0],  // feet
    ];
    addSilhouette(cells, robotMedium, -4, 0, 0);
    // Depth
    const robotMediumDepth = [
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,1,1,1,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, robotMediumDepth, -4, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 11 wide x 18 tall
    const robotHard = [
      [0,0,0,0,0,1,0,0,0,0,0],  // antenna tip
      [0,0,0,0,1,1,1,0,0,0,0],  // antenna
      [0,0,0,1,1,1,1,1,0,0,0],  // head top
      [0,0,1,1,1,1,1,1,1,0,0],  // head
      [0,1,1,1,1,1,1,1,1,1,0],  // head
      [0,1,0,0,1,1,1,0,0,1,0],  // eyes
      [0,1,1,1,1,1,1,1,1,1,0],  // face
      [0,0,1,1,1,1,1,1,1,0,0],  // chin
      [0,0,0,1,1,1,1,1,0,0,0],  // neck
      [1,1,1,1,1,1,1,1,1,1,1],  // shoulders
      [1,1,1,0,1,1,1,0,1,1,1],  // arms + body
      [1,1,0,0,1,1,1,0,0,1,1],  // arms + body
      [1,0,0,0,1,1,1,0,0,0,1],  // arms + body
      [0,0,0,0,1,1,1,0,0,0,0],  // body
      [0,0,0,1,1,0,1,1,0,0,0],  // legs
      [0,0,0,1,0,0,0,1,0,0,0],  // legs
      [0,0,1,1,0,0,0,1,1,0,0],  // legs
      [0,1,1,1,0,0,0,1,1,1,0],  // feet
    ];
    addSilhouette(cells, robotHard, -5, 0, 0);
    const robotHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,0,0,0],
      [0,0,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,0,0],
      [0,0,1,1,1,1,1,1,1,0,0],
      [0,0,0,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0],
      [0,0,0,1,1,1,1,1,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, robotHardDepth, -5, 0, 1);
    addSilhouette(cells, robotHardDepth, -5, 0, 2);
  }

  return parseCells(cells);
}

function generateUnicorn(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // UNICORN - horse-like body with horn, viewed from side
  // Key features: horn on head, flowing mane, elegant body, long tail

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 12 wide x 8 tall
    const unicornEasy = [
      [0,0,0,1,0,0,0,0,0,0,0,0],  // horn tip
      [0,0,0,1,0,0,0,0,0,0,0,0],  // horn
      [0,0,1,1,1,0,0,0,0,0,0,0],  // head top + ear
      [0,0,1,1,1,1,1,1,1,1,1,1],  // neck + body + tail
      [0,0,0,1,1,1,1,1,1,1,1,0],  // body
      [0,0,0,1,0,0,0,1,1,0,0,0],  // legs
      [0,0,0,1,0,0,0,0,1,0,0,0],  // lower legs
      [0,0,0,1,0,0,0,0,1,0,0,0],  // hooves
    ];
    addSilhouette(cells, unicornEasy, -6, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 16 wide x 11 tall
    const unicornMedium = [
      [0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0],  // horn tip
      [0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0],  // horn
      [0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0],  // horn base
      [0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0],  // head + ear
      [0,1,1,1,1,1,0,0,0,0,0,0,0,0,0,1],  // head + mane + tail tip
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1],  // neck + body + tail
      [0,0,0,0,1,1,1,1,1,1,1,1,1,1,0,0],  // body
      [0,0,0,0,1,1,0,0,0,0,1,1,0,0,0,0],  // upper legs
      [0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0],  // lower legs
      [0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0],  // ankles
      [0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0],  // hooves
    ];
    addSilhouette(cells, unicornMedium, -8, 0, 0);
    // Add depth
    const unicornMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0],  // head depth
      [0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0],  // head depth
      [0,0,0,0,1,1,1,1,1,1,1,1,1,0,0,0],  // body depth
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],  // body depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, unicornMediumDepth, -8, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 20 wide x 14 tall - elegant unicorn
    const unicornHard = [
      [0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0],  // horn tip
      [0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0],  // horn
      [0,0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0],  // horn
      [0,0,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0],  // horn base
      [0,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0],  // ear + head top
      [0,0,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,1],  // mane + head + tail
      [0,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,1,1],  // mane + neck + tail
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // neck + body + tail
      [0,0,0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],  // body
      [0,0,0,0,0,1,1,1,0,0,0,0,1,1,1,0,0,0,0,0],  // upper legs
      [0,0,0,0,0,1,1,0,0,0,0,0,0,1,1,0,0,0,0,0],  // legs
      [0,0,0,0,0,1,0,0,0,0,0,0,0,0,1,0,0,0,0,0],  // lower legs
      [0,0,0,0,0,1,0,0,0,0,0,0,0,0,1,0,0,0,0,0],  // ankles
      [0,0,0,0,0,1,0,0,0,0,0,0,0,0,1,0,0,0,0,0],  // hooves
    ];
    addSilhouette(cells, unicornHard, -10, 0, 0);
    // Depth layers
    const unicornHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0],  // head depth
      [0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0],  // head depth
      [0,0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0],  // neck depth
      [0,0,0,0,0,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // body depth
      [0,0,0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0],  // body depth
      [0,0,0,0,0,1,1,0,0,0,0,0,1,1,0,0,0,0,0,0],  // leg depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, unicornHardDepth, -10, 0, 1);
    addSilhouette(cells, unicornHardDepth, -10, 0, 2);
  }

  return parseCells(cells);
}

// GENERIC QUADRUPED - works for pig, cow, sheep, goat, hippo, etc.
// Stocky 4-legged animal with horizontal body
function generateQuadruped(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // Generic stocky 4-legged animal - viewed from side
  // Works for: pig, cow, sheep, goat, hippo, rhino, etc.

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 10 wide x 6 tall - simple stocky animal
    const quadEasy = [
      [0,0,1,1,0,0,0,0,0,0],  // head top / ears
      [0,1,1,1,1,1,1,1,0,0],  // head + body
      [0,1,1,1,1,1,1,1,1,0],  // body
      [0,0,1,0,0,1,1,0,0,0],  // legs
      [0,0,1,0,0,0,1,0,0,0],  // lower legs
    ];
    addSilhouette(cells, quadEasy, -5, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 14 wide x 8 tall - more detailed
    const quadMedium = [
      [0,0,0,1,1,0,0,0,0,0,0,0,0,0],  // ears
      [0,0,1,1,1,1,0,0,0,0,0,0,0,0],  // head top
      [0,1,1,1,1,1,1,1,1,1,1,1,0,0],  // head + body top
      [0,1,1,1,1,1,1,1,1,1,1,1,1,0],  // body (wide/stocky)
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0],  // body bottom
      [0,0,0,1,1,0,0,0,1,1,0,0,0,0],  // upper legs
      [0,0,0,1,0,0,0,0,0,1,0,0,0,0],  // lower legs
      [0,0,0,1,0,0,0,0,0,1,0,0,0,0],  // hooves
    ];
    addSilhouette(cells, quadMedium, -7, 0, 0);
    // Depth for stocky body
    const quadMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,1,1,0,0],  // body depth (thick)
      [0,0,0,1,1,1,1,1,1,1,1,0,0,0],  // body depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, quadMediumDepth, -7, 0, 1);
    addSilhouette(cells, quadMediumDepth, -7, 0, -1);  // Both sides for stocky look
  }
  else {
    // HIGH RESOLUTION: 18 wide x 10 tall - detailed stocky animal
    const quadHard = [
      [0,0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0],  // ears
      [0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0],  // head top
      [0,0,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0],  // head
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // head + body (long)
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // body (wide)
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // body
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // lower body
      [0,0,0,0,1,1,0,0,0,0,1,1,0,0,0,0,0,0],  // upper legs
      [0,0,0,0,1,1,0,0,0,0,1,1,0,0,0,0,0,0],  // legs
      [0,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,0],  // hooves
    ];
    addSilhouette(cells, quadHard, -9, 0, 0);
    // Multiple depth layers for stocky body
    const quadHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0],  // body depth (widest)
      [0,0,0,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0],  // body depth
      [0,0,0,0,1,1,1,1,1,1,1,1,1,0,0,0,0,0],  // body depth
      [0,0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,0,0],  // leg depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, quadHardDepth, -9, 0, 1);
    addSilhouette(cells, quadHardDepth, -9, 0, 2);
    addSilhouette(cells, quadHardDepth, -9, 0, -1);  // Extra depth for stocky
    addSilhouette(cells, quadHardDepth, -9, 0, -2);
  }

  return parseCells(cells);
}

function generateDinosaur(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();
  const scale = difficulty === 'easy' ? 1 : difficulty === 'medium' ? 1.5 : 2;

  // Body
  addEllipsoid(cells, { x: 0, y: 0, z: Math.round(4 * scale) }, { x: Math.round(5 * scale), y: Math.round(2 * scale), z: Math.round(2 * scale) });

  // Neck (curved up)
  for (let i = 0; i < Math.round(4 * scale); i++) {
    addEllipsoid(cells, { x: Math.round(5 * scale) + i, y: 0, z: Math.round(4 * scale) + Math.round(i * 0.5) }, { x: 1, y: 1, z: 1 });
  }

  // Head
  addEllipsoid(cells, { x: Math.round(9 * scale), y: 0, z: Math.round(6 * scale) }, { x: Math.round(1.5 * scale), y: Math.round(1 * scale), z: Math.round(1 * scale) });

  // Legs
  const legPositions = [
    { x: Math.round(-2 * scale), y: Math.round(-1.5 * scale) },
    { x: Math.round(-2 * scale), y: Math.round(1.5 * scale) },
    { x: Math.round(2 * scale), y: Math.round(-1.5 * scale) },
    { x: Math.round(2 * scale), y: Math.round(1.5 * scale) },
  ];
  for (const leg of legPositions) {
    addCylinder(cells, { x: leg.x, y: leg.y, z: 0 }, Math.round(4 * scale), 1);
  }

  // Tail
  for (let i = 0; i < Math.round(6 * scale); i++) {
    cells.add(`${Math.round(-5 * scale) - i},0,${Math.round(4 * scale) - Math.round(i * 0.3)}`);
  }

  // Spikes on back
  if (difficulty !== 'easy') {
    for (let i = -2; i <= 2; i++) {
      cells.add(`${Math.round(i * scale)},0,${Math.round(6 * scale)}`);
      cells.add(`${Math.round(i * scale)},0,${Math.round(7 * scale)}`);
    }
  }

  return parseCells(cells);
}

function generateCar(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();

  // CAR viewed from the side - pixel art style
  // Difficulty = resolution (more detail, same shape)

  if (difficulty === 'easy') {
    // LOW RESOLUTION: 8 wide x 4 tall (simple car)
    const carEasy = [
      [0,0,1,1,1,0,0,0],  // roof
      [0,1,1,1,1,1,1,0],  // cabin + hood
      [1,1,1,1,1,1,1,1],  // body
      [0,1,0,0,0,0,1,0],  // wheels
    ];
    addSilhouette(cells, carEasy, -4, 0, 0);
  }
  else if (difficulty === 'medium') {
    // MEDIUM RESOLUTION: 12 wide x 6 tall
    const carMedium = [
      [0,0,0,0,1,1,1,0,0,0,0,0],  // roof
      [0,0,0,1,1,0,1,1,0,0,0,0],  // windows
      [0,0,1,1,1,1,1,1,1,1,0,0],  // cabin
      [0,1,1,1,1,1,1,1,1,1,1,0],  // body
      [1,1,1,1,1,1,1,1,1,1,1,1],  // lower body
      [0,0,1,1,0,0,0,0,1,1,0,0],  // wheels
    ];
    addSilhouette(cells, carMedium, -6, 0, 0);
    // Add depth
    const carMediumDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,1,1,1,1,1,1,0,0,0],  // cabin depth
      [0,0,1,1,1,1,1,1,1,1,0,0],  // body depth
      [0,1,1,1,1,1,1,1,1,1,1,0],  // body depth
      [0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, carMediumDepth, -6, 0, 1);
  }
  else {
    // HIGH RESOLUTION: 16 wide x 8 tall (detailed)
    const carHard = [
      [0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0],  // roof top
      [0,0,0,0,0,1,1,1,1,1,1,0,0,0,0,0],  // roof
      [0,0,0,0,1,1,0,0,0,1,1,1,0,0,0,0],  // windows
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],  // cabin
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // upper body
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // body
      [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],  // lower body
      [0,0,0,1,1,1,0,0,0,0,1,1,1,0,0,0],  // wheels
    ];
    addSilhouette(cells, carHard, -8, 0, 0);
    // Add multiple depth layers
    const carHardDepth = [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,0,0,0,1,1,1,1,1,1,1,1,0,0,0,0],  // cabin depth
      [0,0,0,1,1,1,1,1,1,1,1,1,1,0,0,0],  // body depth
      [0,0,1,1,1,1,1,1,1,1,1,1,1,1,0,0],  // body depth
      [0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0],  // body depth
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    ];
    addSilhouette(cells, carHardDepth, -8, 0, 1);
    addSilhouette(cells, carHardDepth, -8, 0, 2);
  }

  return parseCells(cells);
}

function generateCastle(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();
  const scale = difficulty === 'easy' ? 1 : difficulty === 'medium' ? 1.5 : 2;

  // Main walls (hollow square)
  const size = Math.round(8 * scale);
  const wallHeight = Math.round(6 * scale);

  for (let i = 0; i <= size; i++) {
    for (let z = 0; z < wallHeight; z++) {
      cells.add(`${i},0,${z}`);
      cells.add(`${i},${size},${z}`);
      cells.add(`0,${i},${z}`);
      cells.add(`${size},${i},${z}`);
    }
  }

  // Corner towers
  const towerHeight = Math.round(8 * scale);
  const corners = [
    { x: 0, y: 0 },
    { x: size, y: 0 },
    { x: 0, y: size },
    { x: size, y: size },
  ];
  for (const corner of corners) {
    addCylinder(cells, { x: corner.x, y: corner.y, z: 0 }, towerHeight, Math.round(1.5 * scale));
    // Crenellations
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        if ((a + b) % 2 === 0) {
          cells.add(`${corner.x + a},${corner.y + b},${towerHeight}`);
        }
      }
    }
  }

  // Gate (remove some wall cells)
  const gateX = Math.round(size / 2);
  for (let z = 0; z < Math.round(3 * scale); z++) {
    cells.delete(`${gateX},0,${z}`);
    cells.delete(`${gateX - 1},0,${z}`);
    cells.delete(`${gateX + 1},0,${z}`);
  }

  // Wall crenellations
  for (let i = 0; i <= size; i += 2) {
    cells.add(`${i},0,${wallHeight}`);
    cells.add(`${i},${size},${wallHeight}`);
    cells.add(`0,${i},${wallHeight}`);
    cells.add(`${size},${i},${wallHeight}`);
  }

  return parseCells(cells);
}

function generateAbstract(difficulty: Difficulty, seed: number): Cell[] {
  const cells = new Set<string>();
  const pieceTarget = difficulty === 'easy' ? 50 : difficulty === 'medium' ? 120 : 300;

  // Seeded random
  let s = seed || Date.now();
  const random = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };

  // Start with a few seed points
  const seedCount = Math.round(3 + random() * 3);
  for (let i = 0; i < seedCount; i++) {
    addEllipsoid(cells,
      { x: Math.round((random() - 0.5) * 10), y: Math.round((random() - 0.5) * 10), z: Math.round(random() * 5) },
      { x: Math.round(2 + random() * 3), y: Math.round(2 + random() * 3), z: Math.round(2 + random() * 3) }
    );
  }

  // Add some connecting bridges
  const bridgeCount = Math.round(2 + random() * 4);
  for (let i = 0; i < bridgeCount; i++) {
    const from = { x: Math.round((random() - 0.5) * 8), y: Math.round((random() - 0.5) * 8), z: Math.round(random() * 8) };
    const to = { x: Math.round((random() - 0.5) * 8), y: Math.round((random() - 0.5) * 8), z: Math.round(random() * 8) };
    addLine(cells, from, to);
  }

  // Trim to target
  const cellArray = parseCells(cells);
  if (cellArray.length > pieceTarget) {
    return cellArray.slice(0, pieceTarget);
  }
  return cellArray;
}

// Simple cube - 1 cell = 6 Kadu pieces (one per face)
function generateCube(): Cell[] {
  return [{ x: 0, y: 0, z: 0 }];
}

// 2x1 block - 2 cells = 10 Kadu pieces (12 faces - 2 shared)
function generateBlock2x1(): Cell[] {
  return [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 }
  ];
}

// 2x2x2 cube - 8 cells = 24 pieces (48 faces - 24 shared)
function generateBlock2x2x2(): Cell[] {
  const cells: Cell[] = [];
  for (let x = 0; x < 2; x++) {
    for (let y = 0; y < 2; y++) {
      for (let z = 0; z < 2; z++) {
        cells.push({ x, y, z });
      }
    }
  }
  return cells;
}

function parseCells(cells: Set<string>): Cell[] {
  return Array.from(cells).map(s => {
    const [x, y, z] = s.split(',').map(Number);
    return { x, y, z };
  });
}

// Assign orientations to make pieces interlock properly in 3D
// Real Kadu pieces connect perpendicularly - creates a 3D lattice structure
function assignOrientations(cells: Cell[]): Cell[] {
  const result: Cell[] = [];

  for (const cell of cells) {
    let orientation: Orientation;

    // Create a 3D checkerboard-like pattern for interlocking
    // Based on position, alternate orientations so adjacent pieces are perpendicular
    const sum = Math.abs(cell.x) + Math.abs(cell.y) + Math.abs(cell.z);

    if (cell.y === 0) {
      // Front layer - mostly facing camera (xy) with some variation
      orientation = (sum % 2 === 0) ? 'xy' : 'yz';
    } else if (cell.y % 2 === 1) {
      // Odd depth layers - use xz (flat/horizontal) to connect front-back
      orientation = (sum % 2 === 0) ? 'xz' : 'xy';
    } else {
      // Even depth layers (y=2,4,...) - alternate pattern
      orientation = (sum % 2 === 0) ? 'yz' : 'xz';
    }

    result.push({ ...cell, orientation });
  }

  return result;
}

// Ensure all cells are connected (BFS)
function ensureConnected(cells: Cell[]): Cell[] {
  if (cells.length === 0) return cells;

  const cellSet = new Set(cells.map(c => `${c.x},${c.y},${c.z}`));
  const visited = new Set<string>();
  const queue: Cell[] = [cells[0]];
  visited.add(`${cells[0].x},${cells[0].y},${cells[0].z}`);

  const directions = [
    { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const dir of directions) {
      const neighbor = { x: current.x + dir.x, y: current.y + dir.y, z: current.z + dir.z };
      const key = `${neighbor.x},${neighbor.y},${neighbor.z}`;
      if (cellSet.has(key) && !visited.has(key)) {
        visited.add(key);
        queue.push(neighbor);
      }
    }
  }

  // Return only connected cells
  return cells.filter(c => visited.has(`${c.x},${c.y},${c.z}`));
}

// Ground cells (shift so min z = 0)
function groundCells(cells: Cell[]): Cell[] {
  if (cells.length === 0) return cells;
  const minZ = Math.min(...cells.map(c => c.z));
  return cells.map(c => ({ ...c, z: c.z - minZ }));
}

// Center cells (shift so center x,y = 0)
function centerCells(cells: Cell[]): Cell[] {
  if (cells.length === 0) return cells;
  const avgX = Math.round(cells.reduce((sum, c) => sum + c.x, 0) / cells.length);
  const avgY = Math.round(cells.reduce((sum, c) => sum + c.y, 0) / cells.length);
  return cells.map(c => ({ ...c, x: c.x - avgX, y: c.y - avgY }));
}

// Generate assembly steps (BFS from bottom)
function generateSteps(cells: Cell[]): Cell[] {
  if (cells.length === 0) return [];

  const cellSet = new Set(cells.map(c => `${c.x},${c.y},${c.z}`));
  const placed = new Set<string>();
  const steps: Cell[] = [];

  // Sort by z first, then prioritize cells with more neighbors
  const sorted = [...cells].sort((a, b) => {
    if (a.z !== b.z) return a.z - b.z;
    return 0;
  });

  const directions = [
    { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 },
  ];

  function countNeighbors(cell: Cell, inSet: Set<string>): number {
    return directions.filter(d =>
      inSet.has(`${cell.x + d.x},${cell.y + d.y},${cell.z + d.z}`)
    ).length;
  }

  function isSupported(cell: Cell): boolean {
    if (cell.z === 0) return true; // Ground level
    return placed.has(`${cell.x},${cell.y},${cell.z - 1}`) || // Below
           countNeighbors(cell, placed) >= 2; // Two side connections
  }

  while (placed.size < cells.length) {
    // Find next placeable cell
    let best: Cell | null = null;
    let bestScore = -1;

    for (const cell of sorted) {
      const key = `${cell.x},${cell.y},${cell.z}`;
      if (placed.has(key)) continue;

      if (placed.size === 0 || isSupported(cell)) {
        const score = countNeighbors(cell, placed) * 10 - cell.z;
        if (score > bestScore) {
          bestScore = score;
          best = cell;
        }
      }
    }

    if (best) {
      placed.add(`${best.x},${best.y},${best.z}`);
      steps.push(best);
    } else {
      // Fallback: place any remaining cell
      for (const cell of sorted) {
        const key = `${cell.x},${cell.y},${cell.z}`;
        if (!placed.has(key)) {
          placed.add(key);
          steps.push(cell);
          break;
        }
      }
    }
  }

  return steps;
}

// Prompt classification
const templates: Record<string, (d: Difficulty, s: number) => Cell[]> = {
  // Test shapes for verifying piece counts
  cube: () => generateCube(),           // 1 cell = 6 pieces
  'single cube': () => generateCube(),
  '2x1': () => generateBlock2x1(),      // 2 cells = 10 pieces
  'block': () => generateBlock2x1(),
  '2x2': () => generateBlock2x2x2(),    // 8 cells = 24 pieces
  '2x2x2': () => generateBlock2x2x2(),
  // Animals
  lion: generateLion,
  cat: generateLion,
  kitten: generateLion,  // cute baby cat
  tiger: generateLion,
  // Dogs - use proper dog generator
  dog: generateDog,
  puppy: generateDog,
  'teddy bear': generateDog,  // similar round shape
  teddy: generateDog,
  plush: generateDog,
  bulldog: generateBulldog,
  'french bulldog': generateBulldog,
  frenchie: generateBulldog,
  pug: generateBulldog,  // similar stocky shape
  // Other animals
  bear: generateDog,  // bear similar body to dog
  bird: generateBird,
  chick: generateBird,  // cute baby bird
  duckling: generateBird,
  eagle: generateBird,
  parrot: generateBird,
  robin: generateBird,
  fish: generateFish,
  shark: generateFish,
  whale: generateFish,
  goldfish: generateFish,
  rabbit: generateRabbit,
  bunny: generateRabbit,
  hare: generateRabbit,
  ship: generateShip,
  boat: generateShip,
  pirate: generateShip,
  rocket: generateRocket,
  spaceship: generateRocket,
  missile: generateRocket,
  tree: generateTree,
  plant: generateTree,
  flower: generateTree,
  house: generateHouse,
  home: generateHouse,
  building: generateHouse,
  dinosaur: generateDinosaur,
  dino: generateDinosaur,
  dragon: generateDinosaur,
  car: generateCar,
  truck: generateCar,
  vehicle: generateCar,
  castle: generateCastle,
  fortress: generateCastle,
  tower: generateCastle,
  deer: generateDeer,
  // New templates
  elephant: generateElephant,
  giraffe: generateElephant,  // similar large animal
  butterfly: generateButterfly,
  moth: generateButterfly,
  insect: generateButterfly,
  robot: generateRobot,
  android: generateRobot,
  bot: generateRobot,
  mech: generateRobot,
  // Fantasy creatures
  unicorn: generateUnicorn,
  pegasus: generateUnicorn,  // similar horse-like shape
  pony: generateUnicorn,
  // Generic quadrupeds (stocky 4-legged animals)
  pig: generateQuadruped,
  piggy: generateQuadruped,
  boar: generateQuadruped,
  cow: generateQuadruped,
  ox: generateQuadruped,
  bull: generateQuadruped,
  sheep: generateQuadruped,
  lamb: generateQuadruped,
  goat: generateQuadruped,
  hippo: generateQuadruped,
  hippopotamus: generateQuadruped,
  rhino: generateQuadruped,
  rhinoceros: generateQuadruped,
  buffalo: generateQuadruped,
  bison: generateQuadruped,
  moose: generateQuadruped,
  horse: generateQuadruped,
  zebra: generateQuadruped,
  donkey: generateQuadruped,
  mule: generateQuadruped,
};

function classifyPrompt(prompt: string): (d: Difficulty, s: number) => Cell[] {
  const lower = prompt.toLowerCase();

  // Sort by keyword length (longest first) to match "french bulldog" before "dog"
  const sortedTemplates = Object.entries(templates).sort((a, b) => b[0].length - a[0].length);

  for (const [keyword, generator] of sortedTemplates) {
    // Use word boundary matching to avoid "hotdog" matching "dog"
    // For multi-word keywords like "french bulldog", check exact inclusion
    if (keyword.includes(' ')) {
      if (lower.includes(keyword)) {
        return generator;
      }
    } else {
      // Single word: use word boundary regex
      const regex = new RegExp(`\\b${keyword}\\b`, 'i');
      if (regex.test(lower)) {
        return generator;
      }
    }
  }
  return generateAbstract;
}

// ============================================
// API ROUTES
// ============================================

// Generate - now with Shape Program Compiler!
app.post('/api/generate', async (req: Request, res: Response) => {
  const { prompt, difficulty, seed, useAI, useShapeProgram } = req.body as {
    prompt: string;
    difficulty: Difficulty;
    seed?: number;
    useAI?: boolean;
    useShapeProgram?: boolean;  // New flag to enable/disable shape programs
  };

  if (!prompt || !difficulty) {
    res.status(400).json({ error: 'Missing prompt or difficulty' });
    return;
  }

  if (!isClean(prompt)) {
    res.status(400).json({
      error: 'Please use kid-friendly words! Try: ship, dragon, cat, castle, rocket, or tree',
      suggestion: ['ship', 'dragon', 'cat', 'castle', 'rocket', 'tree'][Math.floor(Math.random() * 6)]
    });
    return;
  }

  let cells: Cell[] = [];
  let steps: Cell[] = [];
  let aiGenerated = false;
  let shapeProgramUsed = false;

  // ============================================
  // STRATEGY 1: Try Built-in Shape Program Template (FAST - no AI call)
  // Only use for "easy" difficulty - medium/hard should use AI for more complexity
  // ============================================
  if (cells.length === 0 && useShapeProgram !== false && difficulty === 'easy') {
    const template = findTemplate(prompt);
    if (template) {
      try {
        const compiled = compileShapeProgram(template);
        if (compiled.cells.length > 0) {
          cells = compiled.cells.map(c => ({
            x: c.x,
            y: c.y,
            z: c.z,
            orientation: c.orientation
          }));
          steps = compiled.steps.map(c => ({
            x: c.x,
            y: c.y,
            z: c.z,
            orientation: c.orientation
          }));
          shapeProgramUsed = true;
          console.log(`Built-in Shape Program used for "${prompt}": ${cells.length} cells`);
        }
      } catch (error: any) {
        console.error('Built-in Shape Program failed:', error.message);
      }
    }
  }

  // ============================================
  // STRATEGY 2: Try AI Shape Program Compiler
  // ============================================
  if (cells.length === 0 && useShapeProgram !== false && useAI !== false) {
    // Try AI Shape Program generation
    const shapeProgram = await generateShapeProgramWithGemini(prompt, difficulty);
    if (shapeProgram) {
      try {
        const compiled = compileShapeProgram(shapeProgram);
        if (compiled.cells.length > 0) {
          cells = compiled.cells.map(c => ({
            x: c.x,
            y: c.y,
            z: c.z,
            orientation: c.orientation
          }));
          steps = compiled.steps.map(c => ({
            x: c.x,
            y: c.y,
            z: c.z,
            orientation: c.orientation
          }));
          aiGenerated = true;
          shapeProgramUsed = true;
          console.log(`Shape Program compiled: ${cells.length} cells, ${compiled.stats.partsCompiled} parts`);
        }
      } catch (error: any) {
        console.error('Shape Program compilation failed:', error.message);
      }
    }
  }

  // ============================================
  // STRATEGY 3: Fallback to raw coordinate AI (skip if Shape Program was attempted)
  // ============================================
  if (cells.length === 0 && useAI !== false && useShapeProgram === false) {
    const aiCells = await generateWithGeminiAI(prompt, difficulty);
    if (aiCells && aiCells.length > 0) {
      cells = aiCells;
      aiGenerated = true;
    }
  }

  // ============================================
  // STRATEGY 4: Fallback to old procedural templates
  // ============================================
  if (cells.length === 0) {
    const lowerPrompt = prompt.toLowerCase();
    const templateGenerator = classifyPrompt(prompt);
    const hasTemplate = lowerPrompt !== 'surprise me' && templateGenerator !== generateAbstract;

    if (hasTemplate) {
      const actualSeed = seed || Date.now();
      cells = templateGenerator(difficulty, actualSeed);
    }
  }

  // ============================================
  // STRATEGY 5: Final fallback to abstract
  // ============================================
  if (cells.length === 0) {
    // Try abstract Shape Program first
    const abstractProgram = generateAbstractProgram(difficulty);
    try {
      const compiled = compileShapeProgram(abstractProgram);
      if (compiled.cells.length > 0) {
        cells = compiled.cells.map(c => ({
          x: c.x,
          y: c.y,
          z: c.z,
          orientation: c.orientation
        }));
        steps = compiled.steps.map(c => ({
          x: c.x,
          y: c.y,
          z: c.z,
          orientation: c.orientation
        }));
        shapeProgramUsed = true;
      }
    } catch (error: any) {
      // Last resort: old abstract generator
      const actualSeed = seed || Date.now();
      cells = generateAbstract(difficulty, actualSeed);
    }
  }

  // Post-processing if not using Shape Program (old path does its own processing)
  if (!shapeProgramUsed) {
    cells = ensureConnected(cells);
    cells = groundCells(cells);
    cells = centerCells(cells);
    cells = assignOrientations(cells);
    steps = generateSteps(cells);
  }

  // Calculate bounding box
  const bbox = {
    x: cells.length > 0 ? Math.max(...cells.map(c => c.x)) - Math.min(...cells.map(c => c.x)) + 1 : 0,
    y: cells.length > 0 ? Math.max(...cells.map(c => c.y)) - Math.min(...cells.map(c => c.y)) + 1 : 0,
    z: cells.length > 0 ? Math.max(...cells.map(c => c.z)) - Math.min(...cells.map(c => c.z)) + 1 : 0,
  };

  const design: Design = {
    id: randomUUID(),
    name: prompt.charAt(0).toUpperCase() + prompt.slice(1),
    prompt,
    difficulty,
    cells,
    steps,
    stats: { pieceCount: cells.length, bbox },
    createdAt: Date.now(),
    aiGenerated,
  };

  res.json(design);
});

// Save design
app.post('/api/designs', (req: Request, res: Response) => {
  const design = req.body as Design;

  if (!design.id || !design.cells) {
    res.status(400).json({ error: 'Invalid design' });
    return;
  }

  const stmt = db.prepare(`
    INSERT OR REPLACE INTO designs (id, prompt, name, difficulty, json, createdAt, likes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    design.id,
    design.prompt,
    design.name,
    design.difficulty,
    JSON.stringify(design),
    design.createdAt,
    design.likes || 0
  );

  res.json({ ok: true, id: design.id });
});

// List designs
app.get('/api/designs', (req: Request, res: Response) => {
  const sort = (req.query.sort as string) || 'recent';
  const limit = Math.min(parseInt(req.query.limit as string) || 50, 100);

  let orderBy = 'createdAt DESC';
  if (sort === 'likes') orderBy = 'likes DESC, createdAt DESC';
  if (sort === 'fastest') orderBy = 'createdAt DESC'; // Will need join with results

  const stmt = db.prepare(`SELECT json, likes FROM designs ORDER BY ${orderBy} LIMIT ?`);
  const rows = stmt.all(limit) as { json: string; likes: number }[];

  const designs = rows.map(row => {
    const design = JSON.parse(row.json) as Design;
    design.likes = row.likes;
    return design;
  });

  res.json(designs);
});

// Like design
app.post('/api/designs/:id/like', (req: Request, res: Response) => {
  const { id } = req.params;

  const stmt = db.prepare('UPDATE designs SET likes = likes + 1 WHERE id = ?');
  stmt.run(id);

  const result = db.prepare('SELECT likes FROM designs WHERE id = ?').get(id) as { likes: number } | undefined;

  res.json({ likes: result?.likes || 0 });
});

// Record build result
app.post('/api/designs/:id/results', (req: Request, res: Response) => {
  const { id } = req.params;
  const { elapsedMs } = req.body as { elapsedMs: number };

  const stmt = db.prepare(`
    INSERT INTO results (id, designId, elapsedMs, createdAt)
    VALUES (?, ?, ?, ?)
  `);

  stmt.run(randomUUID(), id, elapsedMs, Date.now());

  // Get leaderboard for this design
  const leaderboard = db.prepare(`
    SELECT elapsedMs FROM results WHERE designId = ? ORDER BY elapsedMs ASC LIMIT 10
  `).all(id) as { elapsedMs: number }[];

  res.json({ leaderboard: leaderboard.map(r => r.elapsedMs) });
});

// Get leaderboard
app.get('/api/leaderboard', (req: Request, res: Response) => {
  const results = db.prepare(`
    SELECT r.elapsedMs, r.createdAt, d.name, d.prompt, d.difficulty
    FROM results r
    JOIN designs d ON r.designId = d.id
    ORDER BY r.elapsedMs ASC
    LIMIT 50
  `).all() as { elapsedMs: number; createdAt: number; name: string; prompt: string; difficulty: string }[];

  res.json(results);
});

// Serve index.html for all other routes
app.get('*', (req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Kadu Build Game running on port ${PORT}`);
  console.log(`AI Generation: ${GOOGLE_AI_API_KEY ? 'Enabled (Gemini ' + GEMINI_MODEL + ')' : 'Disabled (using procedural)'}`);
});
