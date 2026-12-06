// Rubik's Cube solver — my own implementation of Herbert Kociemba's two-phase
// algorithm, written in this session for the make.fun bounty
// "rubiks-cube-solver-01-run-20261206".
//
// The program answers a whole set of 10 scrambled cubes in one run: it reads
// /input/<id>/cube.txt (a 54-letter facelet string, Kociemba order, faces
// U,R,F,D,L,B) and writes /output/<id>/solution.txt for each, a whitespace
// separated move string in the half-turn metric.
//
// Method: phase 1 drives the cube into the subgroup <U, D, R2, F2, L2, B2>
// (all corners and edges oriented, the four slice edges in the slice), phase 2
// solves inside that subgroup. Both phases are guided by pruning tables built
// at start-up from the cube's coordinates, and the search is an iterative
// deepening over the phase-1 depth that keeps every shorter solution it finds.
// The search is bounded by a fixed number of nodes per cube, never by the
// clock, so two runs on the same set produce byte-identical output.
//
// Node 22, standard library only, no network, no clock, no environment reads
// apart from the documented MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR overrides
// (the grader runs with /input and /output).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ the cube

const FACES = 'URFDLB';

// Corner slots URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edge slots UR, UF, UL,
// UB, DR, DF, DL, DB, FR, FL, BL, BR. A cubie is named by the faces of its
// home slot, in the order the facelet string lists them.
const CORNER_HOME = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_HOME = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// facelet index (0-based) of each corner's three stickers, in the order the
// corner's home name lists its faces; likewise each edge's two stickers.
const faceIdx = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELETS: number[][] = [
  [faceIdx('U', 9), faceIdx('R', 1), faceIdx('F', 3)],
  [faceIdx('U', 7), faceIdx('F', 1), faceIdx('L', 3)],
  [faceIdx('U', 1), faceIdx('L', 1), faceIdx('B', 3)],
  [faceIdx('U', 3), faceIdx('B', 1), faceIdx('R', 3)],
  [faceIdx('D', 3), faceIdx('F', 9), faceIdx('R', 7)],
  [faceIdx('D', 1), faceIdx('L', 9), faceIdx('F', 7)],
  [faceIdx('D', 7), faceIdx('B', 9), faceIdx('L', 7)],
  [faceIdx('D', 9), faceIdx('R', 9), faceIdx('B', 7)],
];
const EDGE_FACELETS: number[][] = [
  [faceIdx('U', 6), faceIdx('R', 2)],
  [faceIdx('U', 8), faceIdx('F', 2)],
  [faceIdx('U', 4), faceIdx('L', 2)],
  [faceIdx('U', 2), faceIdx('B', 2)],
  [faceIdx('D', 6), faceIdx('R', 8)],
  [faceIdx('D', 2), faceIdx('F', 8)],
  [faceIdx('D', 4), faceIdx('L', 8)],
  [faceIdx('D', 8), faceIdx('B', 8)],
  [faceIdx('F', 6), faceIdx('R', 4)],
  [faceIdx('F', 4), faceIdx('L', 6)],
  [faceIdx('B', 6), faceIdx('L', 4)],
  [faceIdx('B', 4), faceIdx('R', 6)],
];

// The six quarter turns, as cubie permutations and orientation deltas.
// cp[to] is the slot the cubie now at `to` came from; co[to] is the twist
// added to it; likewise ep / eo for edges. These are the definitions of the
// face turns: U cycles the top layer, R the right layer, and so on.
const TURNS = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

type Cubies = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCubies(): Cubies {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCubies(c: Cubies): Cubies {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Apply one basic quarter turn (face 0..5) to the cubies, in place.
function applyTurn(c: Cubies, face: number): void {
  const t = TURNS[face];
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  for (let to = 0; to < 8; to++) {
    const from = t.cp[to];
    cp[to] = c.cp[from];
    co[to] = (c.co[from] + t.co[to]) % 3;
  }
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let to = 0; to < 12; to++) {
    const from = t.ep[to];
    ep[to] = c.ep[from];
    eo[to] = (c.eo[from] + t.eo[to]) % 2;
  }
  c.cp = cp;
  c.co = co;
  c.ep = ep;
  c.eo = eo;
}

// Move number m: face m/3, power m%3 (0 quarter, 1 half, 2 counter-quarter).
function applyMove(c: Cubies, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyTurn(c, face);
}

const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

function isSolved(c: Cubies): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// The facelet string of a cubie state, for self-checking a solution.
function toFacelets(c: Cubies): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELETS[i][(n + c.co[i]) % 3]] = CORNER_HOME[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELETS[i][(n + c.eo[i]) % 2]] = EDGE_HOME[c.ep[i]][n];
  }
  return out.join('');
}

// Parse a 54-letter facelet string into cubies, or null if it names no cube.
function fromFacelets(s: string): Cubies | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubies();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELETS[i][ori]] !== 'U' && s[CORNER_FACELETS[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELETS[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELETS[i][(ori + 2) % 3]];
    const home = s[CORNER_FACELETS[i][ori]] + col1 + col2;
    const j = CORNER_HOME.indexOf(home);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELETS[i][0]];
    const b = s[EDGE_FACELETS[i][1]];
    let j = EDGE_HOME.indexOf(a + b);
    let o = 0;
    if (j < 0) {
      j = EDGE_HOME.indexOf(b + a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ------------------------------------------------------------- coordinates

function cnk(n: number, k: number): number {
  if (k < 0 || n < k) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = n, j = 1; j <= k; i--, j++) s = (s * i) / j;
  return s;
}

function fact(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function rotLeft(a: number[], l: number, r: number): void {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
}

function rotRight(a: number[], l: number, r: number): void {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
}

// A coordinate for the positions of a tracked subset of cubies: the index
// packs a combination (which slots hold the tracked cubies, counted with
// binomial coefficients) and a permutation (their order among those slots,
// counted in the factorial number system). `fromEnd` reads the slots from
// the far end, which is how the slice-edge coordinate counts.
type PermCoord = { get: (perm: number[]) => number; set: (perm: number[], index: number) => void };

function makePermCoord(isCorner: boolean, start: number, end: number, fromEnd: boolean): PermCoord {
  const k = end - start; // tracked cubies minus one
  const maxB = fact(k + 1);
  const nPos = isCorner ? 8 : 12;
  const our = new Array<number>(k + 1);
  return {
    get(perm: number[]): number {
      for (let i = 0; i <= k; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = nPos - 1; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += cnk(nPos - 1 - j, x + 1);
            our[k - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j < nPos; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = k; j >= 0; j--) {
        let t = 0;
        while (our[j] !== start + j) {
          rotLeft(our, 0, j);
          t++;
        }
        b = (j + 1) * b + t;
      }
      return a * maxB + b;
    },
    set(perm: number[], index: number): void {
      for (let i = 0; i <= k; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      for (let i = 0; i < nPos; i++) perm[i] = -1;
      for (let j = 1; j <= k; j++) {
        let t = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (t > 0) {
          rotRight(our, 0, j);
          t--;
        }
      }
      let x = k;
      if (fromEnd) {
        for (let j = 0; j < nPos; j++) {
          const c = cnk(nPos - 1 - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[k - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = nPos - 1; j >= 0; j--) {
          const c = cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
    },
  };
}

// Corner twist: base-3 number of the first seven corners' twists; the
// eighth follows from the twist sum being 0 mod 3. Edge flip likewise,
// base-2 over the first eleven edges.
const twistOf = (c: Cubies): number => {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + c.co[i];
  return v;
};
const setTwist = (c: Cubies, v: number): void => {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = v % 3;
    v = (v / 3) | 0;
    parity += c.co[i];
  }
  c.co[7] = (3 - (parity % 3)) % 3;
};
const flipOf = (c: Cubies): number => {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i];
  return v;
};
const setFlip = (c: Cubies, v: number): void => {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = v % 2;
    v = (v / 2) | 0;
    parity += c.eo[i];
  }
  c.eo[11] = (2 - (parity % 2)) % 2;
};

const cornerParity = (c: Cubies): number => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};

// The coordinates the search works in.
const COORD = {
  twist: { get: twistOf, set: setTwist },
  flip: { get: flipOf, set: setFlip },
  sliceEdges: makePermCoord(false, 8, 11, true), // FR, FL, BL, BR among the 12 edge slots: 11880 values
  topCorners: makePermCoord(true, 0, 5, false), // URF..DLF among the 8 corner slots: 20160
  topEdges: makePermCoord(false, 0, 5, false), // UR..DF among the 12 edge slots: 20160
  urToUl: makePermCoord(false, 0, 2, false), // UR, UF, UL: 1320
  ubToDf: makePermCoord(false, 3, 5, false), // UB, DR, DF: 1320
};

// Sizes of each coordinate's range.
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE_EDGES = 11880;
const N_SLICE = 495; // slice-edge coordinate / 24: which slots hold the slice edges
const N_SLICE_POS = 24; // the order of the slice edges within their slots
const N_TOP_CORNERS = 20160;
const N_TOP_EDGES = 20160;
const N_UR_TO_UL = 1320;
const N_UB_TO_DF = 1320;

// ------------------------------------------------------------------- tables

// Phase 2 moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Flipping the corner parity on a move: a quarter turn of U, F, L or B flips
// it, a half turn or a U/D/R move does not (R and D quarter turns preserve
// it through the corner cycle's parity; U and D quarter turns are even).
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

// Moves allowed after a move of face `last` (7 = no previous move): never
// the same face twice running, and opposite faces only in the order U D,
// R L, F B, so each unordered pair of opposite faces is tried once.
function nextMoves(phase2: boolean): Int8Array[] {
  const pool = phase2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  const out: Int8Array[] = [];
  for (let last = 0; last < 7; last++) {
    const list: number[] = [];
    for (const m of pool) {
      const face = (m / 3) | 0;
      if (last === 6 || (face !== last && face !== last - 3)) list.push(m);
    }
    out.push(Int8Array.from(list));
  }
  return out;
}

type Tables = {
  twist: Int32Array;
  flip: Int32Array;
  sliceEdges: Int32Array;
  topCorners: Int32Array;
  topEdges: Int32Array;
  urToUl: Int32Array;
  ubToDf: Int32Array;
  merge: Int32Array; // (urToUl, ubToDf) -> topEdges, or -1
  sliceTwist: Uint8Array; // (twist, slice) -> phase-1 depth
  sliceFlip: Uint8Array; // (flip, slice) -> phase-1 depth
  sliceTopCornersParity: Uint8Array; // (topCorners, slicePos, parity) -> phase-2 depth
  sliceTopEdgesParity: Uint8Array; // (topEdges, slicePos, parity) -> phase-2 depth
};

// A move table for one coordinate: new coordinate after each of the 18 moves.
// `coord` works on whole cubies; `arr` picks the array (corners or edges)
// a permutation coordinate reads and writes.
function buildMoveTable(
  coord: { get: (c: Cubies) => number; set: (c: Cubies, v: number) => void },
  size: number,
): Int32Array {
  const table = new Int32Array(size * 18);
  const c = solvedCubies();
  for (let i = 0; i < size; i++) {
    coord.set(c, i);
    for (let face = 0; face < 6; face++) {
      for (let p = 0; p < 3; p++) {
        applyTurn(c, face);
        table[i * 18 + face * 3 + p] = coord.get(c);
      }
      applyTurn(c, face); // fourth turn restores the cube
    }
  }
  return table;
}

// Adapt a permutation coordinate (which reads/writes one cubie array) to
// the whole-cubies interface the move-table builder takes.
function asCubiesCoord(coord: PermCoord, isCorner: boolean): { get: (c: Cubies) => number; set: (c: Cubies, v: number) => void } {
  return {
    get: (c) => coord.get(isCorner ? c.cp : c.ep),
    set: (c, v) => coord.set(isCorner ? c.cp : c.ep, v),
  };
}

// A pruning table by breadth-first search from 0, frontier by frontier.
function buildPruningTable(size: number, moves: number[], next: (i: number, m: number) => number): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let frontier = [0];
  let depth = 0;
  while (frontier.length > 0) {
    depth++;
    const nextFrontier: number[] = [];
    for (const i of frontier) {
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth;
          nextFrontier.push(j);
        }
      }
    }
    frontier = nextFrontier;
  }
  return table;
}

function buildTables(): Tables {
  const twist = buildMoveTable(COORD.twist, N_TWIST);
  const flip = buildMoveTable(COORD.flip, N_FLIP);
  const sliceEdges = buildMoveTable(asCubiesCoord(COORD.sliceEdges, false), N_SLICE_EDGES);
  const topCorners = buildMoveTable(asCubiesCoord(COORD.topCorners, true), N_TOP_CORNERS);
  const topEdges = buildMoveTable(asCubiesCoord(COORD.topEdges, false), N_TOP_EDGES);
  const urToUl = buildMoveTable(asCubiesCoord(COORD.urToUl, false), N_UR_TO_UL);
  const ubToDf = buildMoveTable(asCubiesCoord(COORD.ubToDf, false), N_UB_TO_DF);

  // Merge the two half edge coordinates into the full one. The two halves
  // name disjoint slots, so together they fix all six top edges.
  const merge = new Int32Array(336 * 336);
  const a = solvedCubies();
  const b = solvedCubies();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.urToUl.set(a.ep, x);
      COORD.ubToDf.set(b.ep, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            bad = true;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      merge[x * 336 + y] = bad ? -1 : COORD.topEdges.get(b.ep);
    }
  }

  const allMoves = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  // Phase-1 depth from (twist, slice) and from (flip, slice).
  const sliceTwist = buildPruningTable(N_SLICE * N_TWIST, allMoves, (i, m) => {
    const slice = i % N_SLICE;
    const tw = (i / N_SLICE) | 0;
    return twist[tw * 18 + m] * N_SLICE + ((sliceEdges[slice * 24 * 18 + m] / 24) | 0);
  });
  const sliceFlip = buildPruningTable(N_SLICE * N_FLIP, allMoves, (i, m) => {
    const slice = i % N_SLICE;
    const fl = (i / N_SLICE) | 0;
    return flip[fl * 18 + m] * N_SLICE + ((sliceEdges[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase-2 depth from (topCorners, slice position, parity) and from
  // (topEdges, slice position, parity), over phase-2 moves only.
  const sliceTopCornersParity = buildPruningTable(N_SLICE_POS * N_TOP_CORNERS * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE_POS;
    const tc = (i / 2 / N_SLICE_POS) | 0;
    return (topCorners[tc * 18 + m] * N_SLICE_POS + sliceEdges[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  const sliceTopEdgesParity = buildPruningTable(N_SLICE_POS * N_TOP_EDGES * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE_POS;
    const te = (i / 2 / N_SLICE_POS) | 0;
    return (topEdges[te * 18 + m] * N_SLICE_POS + sliceEdges[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });

  return {
    twist, flip, sliceEdges, topCorners, topEdges, urToUl, ubToDf, merge,
    sliceTwist, sliceFlip, sliceTopCornersParity, sliceTopEdgesParity,
  };
}

// ------------------------------------------------------------------ search

const NEXT1 = nextMoves(false);
const NEXT2 = nextMoves(true);

// Solve one cube. Keeps the shortest solution found within `nodeBudget`
// search nodes (counted deterministically, never by the clock), up to 22
// moves. Returns the move numbers, or null when nothing fits.
function solveCube(T: Tables, cube: Cubies, nodeBudget: number): number[] | null {
  const flip0 = flipOf(cube);
  const twist0 = twistOf(cube);
  const sliceEdges0 = COORD.sliceEdges.get(cube.ep);
  const slice0 = (sliceEdges0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const topCorners0 = COORD.topCorners.get(cube.cp);
  const urToUl0 = COORD.urToUl.get(cube.ep);
  const ubToDf0 = COORD.ubToDf.get(cube.ep);

  const path = new Int8Array(64);
  let best: number[] | null = null;
  let bestLen = 23; // one past the longest solution we accept
  let spent = 0;
  let stop = false;

  // Lower bounds on the moves still needed: phase 1 from (flip, twist,
  // slice), phase 2 from (topEdges, topCorners, slice position, parity).
  const dist1 = (flip: number, twist: number, slice: number): number =>
    Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice]);
  const dist2 = (topEdges: number, topCorners: number, slicePos: number, parity: number): number =>
    Math.max(
      T.sliceTopEdgesParity[(N_SLICE_POS * topEdges + slicePos) * 2 + parity],
      T.sliceTopCornersParity[(N_SLICE_POS * topCorners + slicePos) * 2 + parity],
    );

  // Phase 2: solve inside the subgroup from the state the phase-1 path
  // reached. Returns true when a solution of `togo` moves was found.
  function phase2(
    depth: number, togo: number, topEdges: number, topCorners: number,
    slicePos: number, parity: number, last: number,
  ): boolean {
    if (++spent > nodeBudget) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(topEdges, topCorners, slicePos, parity) === 0;
    if (dist2(topEdges, topCorners, slicePos, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1,
        T.topEdges[topEdges * 18 + m], T.topCorners[topCorners * 18 + m],
        T.sliceEdges[slicePos * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  // From a phase-1 path of length d1 that reached the subgroup, try phase 2
  // at every length that could still beat the best solution so far.
  function startPhase2(d1: number): void {
    let topCorners = topCorners0;
    let slicePos = sliceEdges0;
    let parity = parity0;
    let urToUl = urToUl0;
    let ubToDf = ubToDf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      topCorners = T.topCorners[topCorners * 18 + m];
      slicePos = T.sliceEdges[slicePos * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urToUl = T.urToUl[urToUl * 18 + m];
      ubToDf = T.ubToDf[ubToDf * 18 + m];
    }
    const topEdges = T.merge[urToUl * 336 + ubToDf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(topEdges, topCorners, slicePos, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, topEdges, topCorners, slicePos, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  // Phase 1: all paths of exactly `togo` moves that can still reach the
  // subgroup, by iterative deepening on the depth.
  function phase1(depth: number, togo: number, flip: number, twist: number, slice: number, last: number): void {
    if (++spent > nodeBudget) {
      stop = true;
      return;
    }
    if (togo === 0) {
      // In the subgroup, unless the path ends in a phase-2 move: that
      // solution belongs to a shorter phase-1 path and would be found twice.
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        T.flip[flip * 18 + m], T.twist[twist * 18 + m],
        (T.sliceEdges[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return best;
}

// -------------------------------------------------------------------- driver

// Fixed work budget per cube, in search nodes. The whole set's wall time is
// bounded by ten times the slowest single-cube search plus table building,
// with no clock read anywhere, so two runs agree byte for byte. On the
// practice set the first solution of a cube costs at most ~2.6M nodes, so
// 20M leaves a wide margin for the search to shorten it, and the whole run
// takes about 10 s on this machine — about a sixth of the 60 s wall.
const NODES_PER_CUBE = 20_000_000;
// If a cube ever found nothing within the budget (never seen on practice),
// one retry with a larger budget, rather than leaving it unanswered.
const NODES_RETRY = 60_000_000;

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const tables = buildTables();
  for (const id of readdirSync(inputDir).sort()) {
    const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(facelets);
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    let moves = solveCube(tables, cube, NODES_PER_CUBE);
    if (moves === null) moves = solveCube(tables, cube, NODES_RETRY) ?? [];
    // Self-check: only ever write a solution that really solves the cube.
    const check = cloneCubies(cube);
    for (const m of moves) applyMove(check, m);
    const text = isSolved(check) ? moves.map(moveName).join(' ') : '';
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), text + '\n');
  }
}

main();
