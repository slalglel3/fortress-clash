import type { ItemId, MapId, TankId } from '../engine/types';

export interface LoadedAssets {
  tanks: Record<
    TankId,
    {
      full: HTMLImageElement;
      hull: HTMLImageElement;
      barrel: HTMLImageElement;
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
    img.onerror = () => resolve(img); // Graceful fallback without blocking
    img.src = src;
  });
}

let cachedPromise: Promise<LoadedAssets> | null = null;

export function loadAllGameAssets(): Promise<LoadedAssets> {
  if (cachedPromise) return cachedPromise;

  const tankIds: TankId[] = ['cannon', 'carrot', 'missile', 'duke', 'ion', 'supertank'];
  const mapIds: MapId[] = ['sky_citadel', 'volcano', 'sunset_canyon'];

  cachedPromise = (async () => {
    const tankEntries = await Promise.all(
      tankIds.map(async (id) => {
        const [full, hull, barrel] = await Promise.all([
          loadImage(`/assets/tanks/${id}_full.png`),
          loadImage(`/assets/tanks/${id}_hull.png`),
          loadImage(`/assets/tanks/${id}_barrel.png`),
        ]);
        return [id, { full, hull, barrel }] as const;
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

export function getProjectilePropKey(tankId: TankId): keyof LoadedAssets['props'] {
  if (tankId === 'carrot' || tankId === 'missile') return 'proj_carrot';
  if (tankId === 'duke') return 'proj_bio';
  if (tankId === 'ion') return 'proj_plasma';
  return 'proj_cannonball';
}

export function getItemPropUrl(itemId: ItemId): string {
  return `/assets/props/item_${itemId}.png`;
}
