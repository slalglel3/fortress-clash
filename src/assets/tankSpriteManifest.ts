import type { TankId } from '../engine/types';

export interface TankSpriteMetrics {
  origW: number;
  origH: number;
  hullOffsetX: number;
  hullOffsetY: number;
  hullW: number;
  hullH: number;
  barrelOffsetX: number;
  barrelOffsetY: number;
  barrelW: number;
  barrelH: number;
  pivotX: number;
  pivotY: number;
  nativeAngleDeg: number;
  barrelLength: number;
}

export const TANK_SPRITE_METRICS: Record<TankId, TankSpriteMetrics> = {
  "cannon": {
    "origW": 240.0,
    "origH": 228.46,
    "hullOffsetX": 0.0,
    "hullOffsetY": 24.67,
    "hullW": 239,
    "hullH": 204,
    "barrelOffsetX": 154.45,
    "barrelOffsetY": 0.0,
    "barrelW": 86,
    "barrelH": 77,
    "pivotX": 172.39,
    "pivotY": 56.72,
    "nativeAngleDeg": 32.0,
    "barrelLength": 70.96
  },
  "carrot": {
    "origW": 240.0,
    "origH": 189.33,
    "hullOffsetX": 0.0,
    "hullOffsetY": 4.33,
    "hullW": 240,
    "hullH": 185,
    "barrelOffsetX": 129.0,
    "barrelOffsetY": 0.0,
    "barrelW": 102,
    "barrelH": 60,
    "pivotX": 142.67,
    "pivotY": 43.33,
    "nativeAngleDeg": 21.0,
    "barrelLength": 90.13
  },
  "missile": {
    "origW": 240.0,
    "origH": 151.28,
    "hullOffsetX": 0.0,
    "hullOffsetY": 0.0,
    "hullW": 240,
    "hullH": 151,
    "barrelOffsetX": 147.47,
    "barrelOffsetY": 12.37,
    "barrelW": 80,
    "barrelH": 32,
    "pivotX": 153.42,
    "pivotY": 34.73,
    "nativeAngleDeg": 13.0,
    "barrelLength": 73.5
  },
  "duke": {
    "origW": 240.0,
    "origH": 172.2,
    "hullOffsetX": 0.0,
    "hullOffsetY": 0.0,
    "hullW": 240,
    "hullH": 172,
    "barrelOffsetX": 149.69,
    "barrelOffsetY": 4.88,
    "barrelW": 71,
    "barrelH": 52,
    "pivotX": 164.34,
    "pivotY": 36.88,
    "nativeAngleDeg": 17.0,
    "barrelLength": 54.11
  },
  "ion": {
    "origW": 240.0,
    "origH": 124.19,
    "hullOffsetX": 0.0,
    "hullOffsetY": 6.35,
    "hullW": 215,
    "hullH": 118,
    "barrelOffsetX": 127.49,
    "barrelOffsetY": 0.0,
    "barrelW": 113,
    "barrelH": 46,
    "pivotX": 138.41,
    "pivotY": 32.51,
    "nativeAngleDeg": 10.0,
    "barrelLength": 97.95
  },
  "supertank": {
    "origW": 240.0,
    "origH": 144.61,
    "hullOffsetX": 0.0,
    "hullOffsetY": 10.85,
    "hullW": 239,
    "hullH": 134,
    "barrelOffsetX": 134.76,
    "barrelOffsetY": 0.0,
    "barrelW": 105,
    "barrelH": 54,
    "pivotX": 147.89,
    "pivotY": 36.85,
    "nativeAngleDeg": 16.0,
    "barrelLength": 86.35
  }
};
