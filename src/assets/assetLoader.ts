import type { ItemId, MapId, ProjectileVisual, TankId } from '../engine/types';

export interface LoadedAssets {
  tanks: Record<
    TankId,
    {
      quarter: HTMLImageElement;
      side: HTMLImageElement;
    }
  >;
  backgrounds: Record<MapId, HTMLImageElement>;
  props: {
    proj_cannonball: HTMLImageElement;
    proj_carrot: HTMLImageElement;
    proj_bio: HTMLImageElement;
    proj_plasma: HTMLImageElement;
    item_double: HTMLImageElement;
    item_power: HTMLImageElement;
    item_repair: HTMLImageElement;
    item_teleport: HTMLImageElement;
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(img);
    img.src = src;
  });
}

let cachedPromise: Promise<LoadedAssets> | null = null;

export const ALL_TANK_IDS: TankId[] = [
  'venom',
  'titan',
  'bolt',
  'aquila',
  'grizzly',
  'spectre',
  'phoenix',
  'cyclone',
  'stinger',
  'gauss',
  'gecko',
  'hammer',
];

export function loadAllGameAssets(): Promise<LoadedAssets> {
  if (cachedPromise) return cachedPromise;

  const mapIds: MapId[] = ['sky_citadel', 'volcano', 'sunset_canyon'];

  cachedPromise = (async () => {
    const tankEntries = await Promise.all(
      ALL_TANK_IDS.map(async (id) => {
        const [quarter, side] = await Promise.all([
          loadImage(`/assets/tanks/${id}_quarter.png`),
          loadImage(`/assets/tanks/${id}_side.png`),
        ]);
        return [id, { quarter, side }] as const;
      }),
    );

    const bgEntries = await Promise.all(
      mapIds.map(async (id) => {
        const img = await loadImage(`/assets/backgrounds/bg_${id}.jpg`);
        return [id, img] as const;
      }),
    );

    const [
      proj_cannonball,
      proj_carrot,
      proj_bio,
      proj_plasma,
      item_double,
      item_power,
      item_repair,
      item_teleport,
    ] = await Promise.all([
      loadImage('/assets/props/proj_cannonball.png'),
      loadImage('/assets/props/proj_carrot.png'),
      loadImage('/assets/props/proj_bio.png'),
      loadImage('/assets/props/proj_plasma.png'),
      loadImage('/assets/props/item_double.png'),
      loadImage('/assets/props/item_power.png'),
      loadImage('/assets/props/item_repair.png'),
      loadImage('/assets/props/item_teleport.png'),
    ]);

    return {
      tanks: Object.fromEntries(tankEntries) as LoadedAssets['tanks'],
      backgrounds: Object.fromEntries(bgEntries) as LoadedAssets['backgrounds'],
      props: {
        proj_cannonball,
        proj_carrot,
        proj_bio,
        proj_plasma,
        item_double,
        item_power,
        item_repair,
        item_teleport,
      },
    };
  })();

  return cachedPromise;
}

export function getProjectilePropKey(visual: ProjectileVisual | TankId): keyof LoadedAssets['props'] {
  if (visual === 'teleport') return 'item_teleport';
  if (visual === 'venom_acid' || visual === 'gecko_acid') return 'proj_bio';
  if (visual === 'gauss_plasma' || visual === 'gauss_vortex' || visual === 'bolt_arc' || visual === 'bolt_emp') {
    return 'proj_plasma';
  }
  if (visual === 'stinger_rocket' || visual === 'stinger_homing' || visual === 'spectre_homing') {
    return 'proj_carrot';
  }
  return 'proj_cannonball';
}

export function getItemPropUrl(itemId: ItemId): string {
  return `/assets/props/item_${itemId}.png`;
}
