import type { TankId } from '../engine/types';

export interface TankSpriteMetrics {
  drawW: number;
  drawH: number;
  nativeAngleDeg: number;
}

export const TANK_SPRITE_METRICS: Record<TankId, TankSpriteMetrics> = {
  venom: { drawW: 82, drawH: 52, nativeAngleDeg: 18 },
  titan: { drawW: 88, drawH: 38, nativeAngleDeg: 8 },
  bolt: { drawW: 86, drawH: 34, nativeAngleDeg: 8 },
  aquila: { drawW: 80, drawH: 59, nativeAngleDeg: 12 },
  grizzly: { drawW: 84, drawH: 46, nativeAngleDeg: 14 },
  spectre: { drawW: 88, drawH: 41, nativeAngleDeg: 10 },
  phoenix: { drawW: 88, drawH: 39, nativeAngleDeg: 10 },
  cyclone: { drawW: 84, drawH: 47, nativeAngleDeg: 8 },
  stinger: { drawW: 82, drawH: 53, nativeAngleDeg: 16 },
  gauss: { drawW: 86, drawH: 40, nativeAngleDeg: 8 },
  gecko: { drawW: 82, drawH: 54, nativeAngleDeg: 22 },
  hammer: { drawW: 84, drawH: 49, nativeAngleDeg: 14 },
};
