import { MAPS } from './tanks.js';
import type { CraterEvent, MapId } from './types.js';

export const MIN_CLIMB_FEATURE_HEIGHT = 12;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class TerrainMask {
  public readonly mapId: MapId;
  public readonly seed: number;
  public readonly width: number;
  public readonly height: number;
  public readonly cellSize: number;
  public readonly cols: number;
  public readonly rows: number;
  public readonly cells: Uint8Array;
  public readonly craters: CraterEvent[] = [];

  constructor(mapId: MapId, seed: number, craters?: CraterEvent[]) {
    const def = MAPS[mapId];
    this.mapId = mapId;
    this.seed = seed >>> 0;
    this.width = def.width;
    this.height = def.height;
    this.cellSize = def.cellSize;
    this.cols = Math.floor(this.width / this.cellSize);
    this.rows = Math.floor(this.height / this.cellSize);
    this.cells = new Uint8Array(this.cols * this.rows);

    this.generateBaseTerrain();
    if (craters && craters.length > 0) {
      for (const c of craters) {
        this.carveCrater(c);
      }
    }
  }

  private generateBaseTerrain(): void {
    const rng = mulberry32(this.seed);
    const p1 = rng() * Math.PI * 2;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;

    for (let cx = 0; cx < this.cols; cx++) {
      const u = cx / this.cols; // 0..1
      const wx = cx * this.cellSize;

      // Taper edges smoothly near void for bungee cliffs
      const edgeMask = Math.min(1, Math.min(u / 0.06, (1 - u) / 0.06));
      if (wx < 70 || wx > this.width - 70) {
        continue;
      }

      let surfaceWorldY = 720;
      if (this.mapId === 'sky_citadel') {
        const wave =
          Math.sin(u * Math.PI * 3.2 + p1) * 95 +
          Math.sin(u * Math.PI * 7.5 + p2) * 42 +
          Math.cos(u * Math.PI * 13 + p3) * 18;
        // Two dramatic abyss gaps around u=0.31 and u=0.69 for bungee tension
        const gap1 = Math.exp(-Math.pow((u - 0.32) / 0.055, 2));
        const gap2 = Math.exp(-Math.pow((u - 0.68) / 0.055, 2));
        surfaceWorldY = 670 + wave + (gap1 + gap2) * 320;
      } else if (this.mapId === 'volcano') {
        const centerPeak = -260 * Math.exp(-Math.pow((u - 0.5) / 0.16, 2));
        const calderaDip = 120 * Math.exp(-Math.pow((u - 0.5) / 0.045, 2));
        const ridges =
          Math.sin(u * Math.PI * 5 + p1) * 55 +
          Math.cos(u * Math.PI * 11 + p2) * 28;
        surfaceWorldY = 740 + centerPeak + calderaDip + ridges;
      } else {
        // sunset_canyon: stepped mesas + canyon dip
        const raw =
          Math.sin(u * Math.PI * 4 + p1) * 110 +
          Math.sin(u * Math.PI * 9 + p2) * 35;
        const stepped = Math.round(raw / 45) * 45;
        const canyon = 170 * Math.exp(-Math.pow((u - 0.5) / 0.09, 2));
        surfaceWorldY = 670 + stepped + canyon + Math.cos(u * 24 + p3) * 10;
      }

      const dropFromEdge = (1 - edgeMask) * 240;
      const topRow = Math.max(
        40,
        Math.min(this.rows - 15, Math.floor((surfaceWorldY + dropFromEdge) / this.cellSize)),
      );
      const bottomRow =
        this.mapId === 'sky_citadel'
          ? Math.min(this.rows - 8, topRow + 150 + Math.floor(Math.sin(u * 14 + p2) * 24))
          : this.rows - 1;

      if (surfaceWorldY < this.height - 65) {
        for (let cy = topRow; cy <= bottomRow; cy++) {
          this.cells[cy * this.cols + cx] = 1;
        }
      }
    }

    // Add map-specific floating platforms / natural bridges
    if (this.mapId === 'sky_citadel') {
      this.addFloatingIsland(this.width * 0.32, 430, 175, 42);
      this.addFloatingIsland(this.width * 0.68, 430, 175, 42);
      this.addFloatingIsland(this.width * 0.5, 310, 145, 36);
    } else if (this.mapId === 'volcano') {
      this.addFloatingIsland(this.width * 0.24, 460, 130, 34);
      this.addFloatingIsland(this.width * 0.76, 460, 130, 34);
    } else {
      this.addFloatingIsland(this.width * 0.5, 440, 190, 38);
    }
  }

  private addFloatingIsland(centerX: number, centerY: number, halfW: number, halfH: number): void {
    const minCx = Math.max(0, Math.floor((centerX - halfW) / this.cellSize));
    const maxCx = Math.min(this.cols - 1, Math.ceil((centerX + halfW) / this.cellSize));
    const minCy = Math.max(0, Math.floor((centerY - halfH) / this.cellSize));
    const maxCy = Math.min(this.rows - 1, Math.ceil((centerY + halfH) / this.cellSize));

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const dx = (cx * this.cellSize - centerX) / halfW;
        const dy = (cy * this.cellSize - centerY) / halfH;
        // Flat top plateau, rounded underside
        const arch = dy < 0 ? dx * dx * 0.75 + dy * dy * 2.2 : dx * dx + dy * dy;
        if (arch <= 1.0) {
          this.cells[cy * this.cols + cx] = 1;
        }
      }
    }
  }

  public isSolidCell(cx: number, cy: number): boolean {
    if (cx < 0 || cx >= this.cols || cy < 0 || cy >= this.rows) {
      return false;
    }
    return this.cells[cy * this.cols + cx] === 1;
  }

  public isSolidWorld(wx: number, wy: number): boolean {
    const cx = Math.floor(wx / this.cellSize);
    const cy = Math.floor(wy / this.cellSize);
    return this.isSolidCell(cx, cy);
  }

  public carveCrater(crater: CraterEvent): void {
    this.craters.push({ ...crater });
    const shape = crater.shape ?? 'circle';

    if (shape === 'vertical_beam') {
      const halfW = crater.radius * 0.62;
      const minCx = Math.max(0, Math.floor((crater.x - halfW) / this.cellSize));
      const maxCx = Math.min(this.cols - 1, Math.ceil((crater.x + halfW) / this.cellSize));
      const maxCy = Math.min(this.rows - 1, Math.ceil((crater.y + crater.radius * 1.15) / this.cellSize));
      for (let cy = 0; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const dx = Math.abs(cx * this.cellSize - crater.x);
          const wy = cy * this.cellSize;
          if (wy <= crater.y) {
            if (dx <= halfW) this.cells[cy * this.cols + cx] = 0;
          } else {
            const dy = wy - crater.y;
            if ((dx / halfW) ** 2 + (dy / (crater.radius * 1.15)) ** 2 <= 1) {
              this.cells[cy * this.cols + cx] = 0;
            }
          }
        }
      }
      return;
    }

    const rSq = crater.radius * crater.radius;
    const minCx = Math.max(0, Math.floor((crater.x - crater.radius) / this.cellSize));
    const maxCx = Math.min(this.cols - 1, Math.ceil((crater.x + crater.radius) / this.cellSize));
    const minCy = Math.max(0, Math.floor((crater.y - crater.radius) / this.cellSize));
    const maxCy = Math.min(this.rows - 1, Math.ceil((crater.y + crater.radius) / this.cellSize));

    for (let cy = minCy; cy <= maxCy; cy++) {
      const wy = cy * this.cellSize;
      const dy = wy - crater.y;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const wx = cx * this.cellSize;
        const dx = wx - crater.x;
        if (dx * dx + dy * dy <= rSq) {
          this.cells[cy * this.cols + cx] = 0;
        }
      }
    }
  }

  public findSurfaceBelow(wx: number, startWorldY: number): number | null {
    const cx = Math.floor(wx / this.cellSize);
    if (cx < 0 || cx >= this.cols) return null;
    const startCy = Math.max(0, Math.floor(startWorldY / this.cellSize));
    for (let cy = startCy; cy < this.rows; cy++) {
      if (this.cells[cy * this.cols + cx] === 1) {
        return cy * this.cellSize;
      }
    }
    return null;
  }

  public findTopSurface(wx: number): number | null {
    return this.findSurfaceBelow(wx, 0);
  }

  public computeSlopeDeg(wx: number, footY: number): number {
    const leftY = this.findSurfaceBelow(wx - 10, Math.max(0, footY - 26));
    const rightY = this.findSurfaceBelow(wx + 10, Math.max(0, footY - 26));
    if (leftY === null || rightY === null) return 0;
    const dy = rightY - leftY;
    return (Math.atan2(dy, 20) * 180) / Math.PI;
  }

  public findGroundedY(
    wx: number,
    currentFootY: number,
    maxStepUpPx = 18,
    climbAngleDeg = 90,
    dir: -1 | 1 = 1,
    stepRunPx = 4,
  ): { y: number; grounded: boolean; slopeDeg: number } {
    if (wx < 12 || wx > this.width - 12) {
      return { y: currentFootY, grounded: false, slopeDeg: 0 };
    }
    const tanMax = climbAngleDeg >= 89 ? 999 : Math.tan((climbAngleDeg * Math.PI) / 180);
    // Allow probing high enough for tank treads to clear small surface bumps/pebbles <= MIN_CLIMB_FEATURE_HEIGHT
    const searchUp = Math.max(maxStepUpPx, MIN_CLIMB_FEATURE_HEIGHT + 4);
    const probeStart = Math.max(0, currentFootY - searchUp);

    // If solid rock blocks the upper tread/hull clearance above small pebbles, reject immediately (wall/overhang)
    if (this.isSolidWorld(wx, probeStart)) {
      return { y: currentFootY, grounded: false, slopeDeg: 0 };
    }

    const surfaceY = this.findSurfaceBelow(wx, probeStart);
    if (surfaceY === null) {
      return { y: currentFootY, grounded: false, slopeDeg: 0 };
    }

    // Require clear air directly above landing surface and hull headroom
    if (
      (surfaceY >= this.cellSize && this.isSolidWorld(wx, surfaceY - this.cellSize)) ||
      (surfaceY >= 14 && this.isSolidWorld(wx, surfaceY - 14)) ||
      (surfaceY >= 22 && this.isSolidWorld(wx, surfaceY - 22))
    ) {
      return { y: currentFootY, grounded: false, slopeDeg: 0 };
    }

    // Uphill climb slope verification: small bumps/pebbles (<= MIN_CLIMB_FEATURE_HEIGHT) are rolled over by treads;
    // real terrain features taller than MIN_CLIMB_FEATURE_HEIGHT strictly enforce tank climbAngleDeg
    if (climbAngleDeg < 89 && surfaceY < currentFootY) {
      const stepRise = currentFootY - surfaceY;
      let peakAheadRise = stepRise;
      const lookProbeY = Math.max(0, currentFootY - Math.max(searchUp + 18, 36));
      const lookOffsets = [6, 12, 16];

      for (const offset of lookOffsets) {
        const lx = wx + dir * offset;
        if (lx < 12 || lx > this.width - 12) continue;
        // Solid rock well above tread clearance indicates a tall cliff or cave wall directly ahead
        if (this.isSolidWorld(lx, lookProbeY) && this.isSolidWorld(lx, Math.max(0, currentFootY - 14))) {
          return { y: currentFootY, grounded: false, slopeDeg: 0 };
        }
        const lookSurface = this.findSurfaceBelow(lx, lookProbeY);
        if (lookSurface !== null) {
          const localRise = currentFootY - lookSurface;
          if (localRise > peakAheadRise) peakAheadRise = localRise;
          const localRun = stepRunPx + offset;
          if (localRise > MIN_CLIMB_FEATURE_HEIGHT && localRise > localRun * tanMax + 2) {
            return { y: currentFootY, grounded: false, slopeDeg: 0 };
          }
        }
      }

      // Also enforce step-level slope if the terrain rise itself exceeds pebble clearance
      if (peakAheadRise > MIN_CLIMB_FEATURE_HEIGHT && stepRise > stepRunPx * tanMax + 2.5) {
        return { y: currentFootY, grounded: false, slopeDeg: 0 };
      }
    }

    if (surfaceY <= currentFootY + MIN_CLIMB_FEATURE_HEIGHT) {
      return {
        y: surfaceY,
        grounded: true,
        slopeDeg: this.computeSlopeDeg(wx, surfaceY),
      };
    }
    return { y: currentFootY, grounded: false, slopeDeg: 0 };
  }

  public findSpawnPositions(count: number): Array<{ x: number; y: number; facing: 1 | -1 }> {
    // Collect valid safe surface points spaced cleanly across the map
    const candidates: Array<{ x: number; y: number }> = [];
    for (let wx = 160; wx <= this.width - 160; wx += 22) {
      // Check both upper floating islands and lower main ground by scanning downward from y=120
      let y = this.findSurfaceBelow(wx, 120);
      if (y !== null && y < this.height - 95) {
        // Verify solid support thickness (>= 24px beneath) so nobody spawns on 2px dust
        const solidDeep =
          this.isSolidWorld(wx - 10, y + 18) &&
          this.isSolidWorld(wx + 10, y + 18) &&
          this.isSolidWorld(wx, y + 26);
        if (solidDeep) {
          candidates.push({ x: wx, y });
        }
      }
    }

    if (candidates.length === 0) {
      return Array.from({ length: count }, (_, i) => ({
        x: 240 + i * 220,
        y: 500,
        facing: i % 2 === 0 ? 1 : -1,
      }));
    }

    const chosen: Array<{ x: number; y: number; facing: 1 | -1 }> = [];
    const step = Math.max(1, Math.floor(candidates.length / Math.max(1, count)));

    for (let i = 0; i < count; i++) {
      const targetIdx = Math.min(
        candidates.length - 1,
        Math.floor(((i + 0.5) / count) * candidates.length),
      );
      let pick = candidates[targetIdx];
      // Ensure minimum horizontal spacing of 110px from already chosen spawns
      for (let offset = 0; offset < candidates.length; offset++) {
        const probe = candidates[(targetIdx + offset) % candidates.length];
        if (chosen.every((c) => Math.abs(c.x - probe.x) >= Math.min(130, step * 16))) {
          pick = probe;
          break;
        }
      }
      chosen.push({
        x: pick.x,
        y: pick.y,
        facing: pick.x < this.width / 2 ? 1 : -1,
      });
    }

    // Shuffle spawn order deterministically so player 1 isn't always far left
    const rng = mulberry32(this.seed ^ 0x9e3779b9);
    for (let i = chosen.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = chosen[i];
      chosen[i] = chosen[j];
      chosen[j] = tmp;
    }

    return chosen;
  }

  public clone(): TerrainMask {
    const copy = Object.create(TerrainMask.prototype) as TerrainMask;
    Object.assign(copy, {
      mapId: this.mapId,
      seed: this.seed,
      width: this.width,
      height: this.height,
      cellSize: this.cellSize,
      cols: this.cols,
      rows: this.rows,
      cells: new Uint8Array(this.cells),
      craters: this.craters.map((c) => ({ ...c })),
    });
    return copy;
  }
}
