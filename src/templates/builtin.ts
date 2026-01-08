/**
 * Built-in Shape Programs
 *
 * Pre-defined shape programs for common objects that can be used as fallbacks.
 */

import { ShapeProgram, Difficulty } from '../shape-program/types.js';

// === ANIMAL TEMPLATES ===

export const dogProgram: ShapeProgram = {
  version: "1.0",
  name: "Dog",
  parts: [
    {
      id: "body",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: 0, cz: 3, rx: 4, ry: 2, rz: 2 }
      ]
    },
    {
      id: "head",
      ops: [
        { op: "fillEllipsoid", cx: -5, cy: 0, cz: 4, rx: 2, ry: 1.5, rz: 2 }
      ]
    },
    {
      id: "ears",
      ops: [
        { op: "fillBox", x0: -6, y0: -1, z0: 6, w: 1, h: 1, d: 2 },
        { op: "fillBox", x0: -6, y0: 1, z0: 6, w: 1, h: 1, d: 2 }
      ]
    },
    {
      id: "legs",
      ops: [
        { op: "fillCylinderZ", cx: -2, cy: -1, z0: 0, height: 2, radius: 1 },
        { op: "fillCylinderZ", cx: -2, cy: 1, z0: 0, height: 2, radius: 1 },
        { op: "fillCylinderZ", cx: 3, cy: -1, z0: 0, height: 2, radius: 1 },
        { op: "fillCylinderZ", cx: 3, cy: 1, z0: 0, height: 2, radius: 1 }
      ]
    },
    {
      id: "tail",
      ops: [
        { op: "fillPolyline", points: [
          { x: 4, y: 0, z: 4 },
          { x: 6, y: 0, z: 5 },
          { x: 7, y: 0, z: 6 }
        ], thickness: 0 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

export const catProgram: ShapeProgram = {
  version: "1.0",
  name: "Cat",
  parts: [
    {
      id: "body",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: 0, cz: 3, rx: 3, ry: 2, rz: 2 }
      ]
    },
    {
      id: "head",
      ops: [
        { op: "fillEllipsoid", cx: -4, cy: 0, cz: 4, rx: 2, ry: 1.5, rz: 2 }
      ]
    },
    {
      id: "ears",
      ops: [
        { op: "fillBox", x0: -5, y0: -1, z0: 6, w: 1, h: 1, d: 2 },
        { op: "fillBox", x0: -5, y0: 1, z0: 6, w: 1, h: 1, d: 2 }
      ]
    },
    {
      id: "legs",
      ops: [
        { op: "fillCylinderZ", cx: -2, cy: -1, z0: 0, height: 2, radius: 1 },
        { op: "fillCylinderZ", cx: -2, cy: 1, z0: 0, height: 2, radius: 1 },
        { op: "fillCylinderZ", cx: 2, cy: -1, z0: 0, height: 2, radius: 1 },
        { op: "fillCylinderZ", cx: 2, cy: 1, z0: 0, height: 2, radius: 1 }
      ]
    },
    {
      id: "tail",
      ops: [
        { op: "fillPolyline", points: [
          { x: 3, y: 0, z: 3 },
          { x: 5, y: 0, z: 4 },
          { x: 6, y: 1, z: 5 },
          { x: 6, y: 2, z: 6 }
        ], thickness: 0 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

export const birdProgram: ShapeProgram = {
  version: "1.0",
  name: "Bird",
  parts: [
    {
      id: "body",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: 0, cz: 3, rx: 2, ry: 2, rz: 3 }
      ]
    },
    {
      id: "head",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: -2, cz: 5, rx: 1.5, ry: 1.5, rz: 1.5 }
      ]
    },
    {
      id: "beak",
      ops: [
        { op: "fillBox", x0: -1, y0: -4, z0: 5, w: 2, h: 2, d: 1 }
      ]
    },
    {
      id: "wings",
      ops: [
        { op: "fillBox", x0: -5, y0: 0, z0: 3, w: 3, h: 1, d: 2 },
        { op: "fillBox", x0: 2, y0: 0, z0: 3, w: 3, h: 1, d: 2 }
      ]
    },
    {
      id: "tail",
      ops: [
        { op: "fillBox", x0: -1, y0: 2, z0: 2, w: 2, h: 3, d: 1 }
      ]
    },
    {
      id: "legs",
      ops: [
        { op: "fillCylinderZ", cx: -1, cy: 0, z0: 0, height: 2, radius: 0.5 },
        { op: "fillCylinderZ", cx: 1, cy: 0, z0: 0, height: 2, radius: 0.5 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

export const fishProgram: ShapeProgram = {
  version: "1.0",
  name: "Fish",
  parts: [
    {
      id: "body",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: 0, cz: 2, rx: 5, ry: 1, rz: 2 }
      ]
    },
    {
      id: "tail",
      ops: [
        { op: "fillBox", x0: 5, y0: 0, z0: 1, w: 3, h: 1, d: 3 }
      ]
    },
    {
      id: "dorsal",
      ops: [
        { op: "fillBox", x0: -1, y0: 0, z0: 4, w: 2, h: 1, d: 2 }
      ]
    },
    {
      id: "fins",
      ops: [
        { op: "fillBox", x0: -2, y0: -2, z0: 2, w: 1, h: 1, d: 1 },
        { op: "fillBox", x0: -2, y0: 2, z0: 2, w: 1, h: 1, d: 1 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

// === VEHICLE TEMPLATES ===

export const carProgram: ShapeProgram = {
  version: "1.0",
  name: "Car",
  parts: [
    {
      id: "wheels",
      ops: [
        { op: "fillCylinderZ", cx: -3, cy: -2, z0: 0, height: 1, radius: 1 },
        { op: "fillCylinderZ", cx: -3, cy: 2, z0: 0, height: 1, radius: 1 },
        { op: "fillCylinderZ", cx: 3, cy: -2, z0: 0, height: 1, radius: 1 },
        { op: "fillCylinderZ", cx: 3, cy: 2, z0: 0, height: 1, radius: 1 }
      ]
    },
    {
      id: "body",
      ops: [
        { op: "fillBox", x0: -4, y0: -2, z0: 1, w: 9, h: 4, d: 2 }
      ]
    },
    {
      id: "cabin",
      ops: [
        { op: "fillBox", x0: -2, y0: -1, z0: 3, w: 4, h: 2, d: 2 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

export const rocketProgram: ShapeProgram = {
  version: "1.0",
  name: "Rocket",
  parts: [
    {
      id: "body",
      ops: [
        { op: "fillCylinderZ", cx: 0, cy: 0, z0: 0, height: 10, radius: 2 }
      ]
    },
    {
      id: "nose",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: 0, cz: 11, rx: 2, ry: 2, rz: 3 }
      ]
    },
    {
      id: "fins",
      ops: [
        { op: "fillBox", x0: -4, y0: 0, z0: 0, w: 2, h: 1, d: 4 },
        { op: "fillBox", x0: 2, y0: 0, z0: 0, w: 2, h: 1, d: 4 },
        { op: "fillBox", x0: 0, y0: -4, z0: 0, w: 1, h: 2, d: 4 },
        { op: "fillBox", x0: 0, y0: 2, z0: 0, w: 1, h: 2, d: 4 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

export const shipProgram: ShapeProgram = {
  version: "1.0",
  name: "Ship",
  parts: [
    {
      id: "hull",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: 0, cz: 1, rx: 6, ry: 2, rz: 2 },
        { op: "cutBox", x0: -6, y0: -3, z0: 2, w: 12, h: 6, d: 3 }
      ]
    },
    {
      id: "deck",
      ops: [
        { op: "fillBox", x0: -5, y0: -1, z0: 2, w: 10, h: 2, d: 1 }
      ]
    },
    {
      id: "cabin",
      ops: [
        { op: "fillBox", x0: -2, y0: 0, z0: 3, w: 3, h: 1, d: 3 }
      ]
    },
    {
      id: "mast",
      ops: [
        { op: "fillCylinderZ", cx: 1, cy: 0, z0: 3, height: 6, radius: 0.5 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

// === BUILDING TEMPLATES ===

export const houseProgram: ShapeProgram = {
  version: "1.0",
  name: "House",
  parts: [
    {
      id: "walls",
      ops: [
        { op: "fillBox", x0: -4, y0: -3, z0: 0, w: 8, h: 6, d: 5 },
        { op: "cutBox", x0: -3, y0: -2, z0: 1, w: 6, h: 4, d: 4 }
      ]
    },
    {
      id: "door",
      ops: [
        { op: "cutBox", x0: -1, y0: -3, z0: 0, w: 2, h: 1, d: 3 }
      ]
    },
    {
      id: "roof",
      ops: [
        { op: "fillBox", x0: -5, y0: -4, z0: 5, w: 10, h: 8, d: 1 },
        { op: "fillBox", x0: -4, y0: -3, z0: 6, w: 8, h: 6, d: 1 },
        { op: "fillBox", x0: -3, y0: -2, z0: 7, w: 6, h: 4, d: 1 },
        { op: "fillBox", x0: -2, y0: -1, z0: 8, w: 4, h: 2, d: 1 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

export const treeProgram: ShapeProgram = {
  version: "1.0",
  name: "Tree",
  parts: [
    {
      id: "trunk",
      ops: [
        { op: "fillCylinderZ", cx: 0, cy: 0, z0: 0, height: 5, radius: 1 }
      ]
    },
    {
      id: "foliage",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: 0, cz: 7, rx: 4, ry: 4, rz: 4 }
      ]
    }
  ],
  assembly: { strategy: "foundationFirst" }
};

// === SIMPLE SHAPES ===

export const cubeProgram: ShapeProgram = {
  version: "1.0",
  name: "Cube",
  parts: [
    {
      id: "cube",
      ops: [
        { op: "fillBox", x0: -2, y0: -2, z0: 0, w: 4, h: 4, d: 4 }
      ]
    }
  ],
  assembly: { strategy: "bottomUp" }
};

export const sphereProgram: ShapeProgram = {
  version: "1.0",
  name: "Sphere",
  parts: [
    {
      id: "sphere",
      ops: [
        { op: "fillEllipsoid", cx: 0, cy: 0, cz: 3, rx: 3, ry: 3, rz: 3 }
      ]
    }
  ],
  assembly: { strategy: "bottomUp" }
};

// === TEMPLATE REGISTRY ===

export const BUILTIN_TEMPLATES: Record<string, ShapeProgram> = {
  dog: dogProgram,
  puppy: dogProgram,
  cat: catProgram,
  kitten: catProgram,
  bird: birdProgram,
  eagle: birdProgram,
  parrot: birdProgram,
  fish: fishProgram,
  car: carProgram,
  rocket: rocketProgram,
  spaceship: rocketProgram,
  ship: shipProgram,
  boat: shipProgram,
  house: houseProgram,
  tree: treeProgram,
  cube: cubeProgram,
  sphere: sphereProgram,
  ball: sphereProgram
};

/**
 * Find a matching template for a prompt
 */
export function findTemplate(prompt: string): ShapeProgram | null {
  const lower = prompt.toLowerCase();

  // Check for exact matches first
  for (const [key, program] of Object.entries(BUILTIN_TEMPLATES)) {
    if (lower.includes(key)) {
      return { ...program, prompt };
    }
  }

  return null;
}

/**
 * Generate an abstract shape program based on difficulty
 */
export function generateAbstractProgram(difficulty: Difficulty): ShapeProgram {
  const sizes: Record<Difficulty, { r: number; h: number }> = {
    easy: { r: 3, h: 4 },
    medium: { r: 5, h: 6 },
    hard: { r: 7, h: 8 }
  };

  const { r, h } = sizes[difficulty];

  return {
    version: "1.0",
    name: "Abstract Shape",
    difficulty,
    parts: [
      {
        id: "base",
        ops: [
          { op: "fillCylinderZ", cx: 0, cy: 0, z0: 0, height: h, radius: r }
        ]
      },
      {
        id: "top",
        ops: [
          { op: "fillEllipsoid", cx: 0, cy: 0, cz: h + r, rx: r, ry: r, rz: r }
        ]
      }
    ],
    assembly: { strategy: "foundationFirst" }
  };
}
