import type { TankId } from '../engine/types';

export interface TankSpriteMetrics {
  drawW: number;
  drawH: number;
  nativeAngleDeg: number;
}

export const TANK_SPRITE_METRICS: Record<TankId, TankSpriteMetrics> = {
  venom: { drawW: 82, drawH: 52, nativeAngleDeg: 18 },
  titan: { drawW: 90, drawH: 43, nativeAngleDeg: 8 },
  bolt: { drawW: 88, drawH: 43, nativeAngleDeg: 8 },
  aquila: { drawW: 82, drawH: 64, nativeAngleDeg: 12 },
  grizzly: { drawW: 86, drawH: 46, nativeAngleDeg: 14 },
  spectre: { drawW: 90, drawH: 42, nativeAngleDeg: 10 },
  phoenix: { drawW: 88, drawH: 46, nativeAngleDeg: 10 },
  cyclone: { drawW: 86, drawH: 53, nativeAngleDeg: 8 },
  stinger: { drawW: 82, drawH: 53, nativeAngleDeg: 16 },
  gauss: { drawW: 86, drawH: 40, nativeAngleDeg: 8 },
  gecko: { drawW: 82, drawH: 54, nativeAngleDeg: 22 },
  hammer: { drawW: 86, drawH: 49, nativeAngleDeg: 14 },
};
