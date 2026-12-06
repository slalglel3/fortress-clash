import type { ProjectileImpact, ProjectileSeed, TankId } from '../engine/types';

export interface VfxParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  kind?: 'spark' | 'smoke' | 'debris' | 'ember' | 'acid';
}

export interface VfxFireball {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface VfxShockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface VfxBeam {
  x: number;
  y: number;
  width: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface VfxLightningArc {
  points: Array<{ x: number; y: number }>;
  color: string;
  width: number;
  life: number;
  maxLife: number;
}

export interface VfxWorldBuffers {
  particles: VfxParticle[];
  fireballs: VfxFireball[];
  shockwaves: VfxShockwave[];
  beams: VfxBeam[];
  lightningArcs: VfxLightningArc[];
}

export function spawnSignatureMuzzleVfx(
  buf: VfxWorldBuffers,
  x: number,
  y: number,
  angleRad: number,
  seed: ProjectileSeed,
): void {
  const v = seed.projectileVisual;

  // 1) Phoenix: roaring flame-jet cone
  if (v === 'phoenix_fire' || v === 'phoenix_napalm') {
    for (let i = 0; i < 20; i++) {
      const spread = (Math.random() - 0.5) * 0.65;
      const ang = angleRad + spread;
      const spd = 95 + Math.random() * 195;
      buf.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 5 + Math.random() * 5.5,
        color: i % 3 === 0 ? '#fef08a' : i % 2 === 0 ? '#fb923c' : '#ef4444',
        alpha: 0.95,
        life: 0.32 + Math.random() * 0.22,
        maxLife: 0.54,
        gravity: -35,
        kind: 'ember',
      });
    }
    return;
  }

  // 2) Gauss: expanding cyan-violet magnetic rail rings + plasma flash
  if (v === 'gauss_plasma' || v === 'gauss_vortex') {
    buf.shockwaves.push({
      x: x + Math.cos(angleRad) * 6,
      y: y + Math.sin(angleRad) * 6,
      radius: 4,
      maxRadius: 28,
      color: v === 'gauss_vortex' ? '#c084fc' : '#67e8f9',
      life: 0.24,
      maxLife: 0.24,
    });
    for (let i = 0; i < 16; i++) {
      const ang = angleRad + (Math.random() - 0.5) * 0.55;
      const spd = 110 + Math.random() * 180;
      buf.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 2.8 + Math.random() * 3.5,
        color: i % 2 === 0 ? '#67e8f9' : '#c084fc',
        alpha: 1,
        life: 0.28 + Math.random() * 0.14,
        maxLife: 0.42,
        gravity: 0,
        kind: 'spark',
      });
    }
    return;
  }

  // 3) Bolt: crackling Tesla muzzle lightning forks
  if (v === 'bolt_arc' || v === 'bolt_emp') {
    for (let i = 0; i < 3; i++) {
      const ang = angleRad + (Math.random() - 0.5) * 1.1;
      const reach = 26 + Math.random() * 20;
      buf.lightningArcs.push({
        points: buildJaggedBolt(x, y, x + Math.cos(ang) * reach, y + Math.sin(ang) * reach, 4, 9),
        color: v === 'bolt_emp' && i === 0 ? '#fde047' : '#67e8f9',
        width: 2.2,
        life: 0.2,
        maxLife: 0.2,
      });
    }
    for (let i = 0; i < 12; i++) {
      const ang = angleRad + (Math.random() - 0.5) * 0.9;
      const spd = 80 + Math.random() * 130;
      buf.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 2.5 + Math.random() * 3,
        color: i % 2 === 0 ? '#fef08a' : '#38bdf8',
        alpha: 1,
        life: 0.25,
        maxLife: 0.25,
        gravity: 0,
        kind: 'spark',
      });
    }
    return;
  }

  // 4) Venom & Gecko: pressurized bio-acid spray mist & droplets
  if (v === 'venom_acid' || v === 'gecko_acid' || v === 'gecko_mortar') {
    for (let i = 0; i < 14; i++) {
      const ang = angleRad + (Math.random() - 0.5) * 0.85;
      const spd = 65 + Math.random() * 125;
      buf.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 3.5 + Math.random() * 4.5,
        color: i % 3 === 0 ? '#ecfccb' : i % 2 === 0 ? '#a3e635' : '#22c55e',
        alpha: 0.92,
        life: 0.34 + Math.random() * 0.2,
        maxLife: 0.54,
        gravity: 90,
        kind: 'acid',
      });
    }
    return;
  }

  // 5) Aquila Orbital Beacon: golden uplink pulse ring
  if (v === 'aquila_beacon') {
    buf.shockwaves.push({
      x,
      y,
      radius: 4,
      maxRadius: 34,
      color: '#fde047',
      life: 0.3,
      maxLife: 0.3,
    });
  }

  // 6) Spectre Stealth: sleek emerald Mach shock cone
  if (v === 'spectre_stealth' || v === 'spectre_homing') {
    buf.shockwaves.push({
      x: x + Math.cos(angleRad) * 8,
      y: y + Math.sin(angleRad) * 8,
      radius: 3,
      maxRadius: 22,
      color: '#34d399',
      life: 0.2,
      maxLife: 0.2,
    });
  }

  // 7) Heavy siege / rocket / autocannon default tailored blast
  const isHeavy = v === 'titan_heavy' || v === 'titan_ap' || v === 'hammer_siege' || v === 'hammer_quake';
  const isRapid = v === 'cyclone_bullet' || v === 'cyclone_storm';
  if (isHeavy) {
    buf.shockwaves.push({
      x,
      y,
      radius: 4,
      maxRadius: 28,
      color: seed.color,
      life: 0.24,
      maxLife: 0.24,
    });
  }
  const count = isRapid ? 8 : isHeavy ? 18 : 13;
  for (let i = 0; i < count; i++) {
    const ang = angleRad + (Math.random() - 0.5) * (isRapid ? 0.55 : 0.95);
    const spd = (isRapid ? 95 : 70) + Math.random() * (isHeavy ? 165 : 135);
    buf.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      radius: (isRapid ? 2.6 : 3.8) + Math.random() * (isHeavy ? 6 : 4.5),
      color: i % 2 === 0 ? '#fef08a' : seed.color,
      alpha: 1,
      life: (isRapid ? 0.2 : 0.32) + Math.random() * 0.18,
      maxLife: 0.5,
      gravity: -15,
      kind: isHeavy && i % 3 === 0 ? 'smoke' : 'spark',
    });
  }
}

export function drawCustomProjectile(
  ctx: CanvasRenderingContext2D,
  seed: ProjectileSeed,
  angleRad: number,
  nowMs: number,
): void {
  const v = seed.projectileVisual;
  const pulse = 0.85 + Math.sin(nowMs * 0.025) * 0.15;

  ctx.save();
  ctx.rotate(angleRad);

  if (v === 'teleport') {
    ctx.fillStyle = '#38bdf8';
    ctx.shadowColor = '#7dd3fc';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(0, 0, 7 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    return;
  }

  switch (v) {
    case 'venom_acid':
    case 'gecko_acid': {
      // Glowing toxic green rocket / acid pod
      ctx.shadowColor = '#84cc16';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#1a2e05';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-8, -5.5);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-8, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#84cc16';
      ctx.beginPath();
      ctx.ellipse(2, 0, 7.5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ecfccb';
      ctx.beginPath();
      ctx.arc(4, -1, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'bolt_arc':
    case 'bolt_emp': {
      // High-voltage Tesla sphere with crackling aura
      const r = v === 'bolt_emp' ? 9.5 : 7.5;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.55 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = v === 'bolt_emp' ? '#fde047' : '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6 + nowMs * 0.015;
        const rx = Math.cos(a) * r * 1.15;
        const ry = Math.sin(a) * r * 1.15;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.stroke();
      break;
    }

    case 'phoenix_fire':
    case 'phoenix_napalm': {
      // Roaring flame comet warhead
      const scale = v === 'phoenix_napalm' ? 1.25 : 1.0;
      ctx.scale(scale, scale);
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.quadraticCurveTo(0, -8, -14, -3);
      ctx.lineTo(-9, 0);
      ctx.lineTo(-14, 3);
      ctx.quadraticCurveTo(0, 8, 11, 0);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(3, 0, 4.5 * pulse, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'gauss_plasma':
    case 'gauss_vortex': {
      // Purple-cyan hyper-velocity rail slug with glowing plasma rings
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-2, 0, 3, 7.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = v === 'gauss_vortex' ? '#c084fc' : '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-9, -4.2);
      ctx.lineTo(-9, 4.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(6, 0, 2.3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'spectre_stealth':
    case 'spectre_homing': {
      // Angular stealth rail dart with emerald visor glow
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(-10, -5);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-10, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6ee7b7';
      ctx.fillRect(-3, -1.5, 7, 3);
      break;
    }

    case 'cyclone_bullet':
    case 'cyclone_storm': {
      // High-velocity golden tracer bullet / spinning storm slug
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 8;
      ctx.fillStyle = v === 'cyclone_storm' ? '#e2e8f0' : '#facc15';
      ctx.fillRect(-8, -2.5, 16, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -1.5, 7, 3);
      break;
    }

    case 'stinger_rocket':
    case 'stinger_homing': {
      // Desert/crimson finned missile
      ctx.shadowColor = '#fb923c';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-7, -2.8, 12, 5.6);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(4, -3.5);
      ctx.lineTo(4, 3.5);
      ctx.closePath();
      ctx.fill();
      // Tail fins
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(-10, -5, 4, 2.5);
      ctx.fillRect(-10, 2.5, 4, 2.5);
      break;
    }

    case 'aquila_beacon': {
      // Pulsing golden satellite lock-on beacon
      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 10 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'hammer_siege':
    case 'hammer_quake':
    case 'titan_ap':
    case 'titan_heavy': {
      // Massive heavy artillery siege round with bright shock cap
      const big = v === 'hammer_quake' || v === 'titan_ap' ? 1.2 : 1.0;
      ctx.scale(big, big);
      ctx.shadowColor = seed.color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(0, 0, 9.5, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = seed.color;
      ctx.beginPath();
      ctx.arc(4, 0, 4, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      break;
    }

    default: {
      // grizzly_he / grizzly_cluster / aquila_shell / gecko_mortar
      ctx.shadowColor = seed.color;
      ctx.shadowBlur = 8;
      ctx.fillStyle = seed.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(3, -1, 2.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export function spawnFlightTrailParticle(
  particles: VfxParticle[],
  seed: ProjectileSeed,
  px: number,
  py: number,
): void {
  const v = seed.projectileVisual;
  if (Math.random() > 0.86) return;

  if (v === 'phoenix_fire' || v === 'phoenix_napalm' || v === 'grizzly_he') {
    particles.push({
      x: px + (Math.random() - 0.5) * 6,
      y: py + (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 28,
      vy: -12 - Math.random() * 25,
      radius: 4 + Math.random() * 4.5,
      color: Math.random() < 0.5 ? '#fde047' : '#f97316',
      alpha: 0.9,
      life: 0.36,
      maxLife: 0.36,
      gravity: -25,
      kind: 'ember',
    });
    return;
  }

  if (v === 'bolt_arc' || v === 'bolt_emp' || v === 'gauss_plasma' || v === 'gauss_vortex') {
    particles.push({
      x: px + (Math.random() - 0.5) * 9,
      y: py + (Math.random() - 0.5) * 9,
      vx: (Math.random() - 0.5) * 52,
      vy: (Math.random() - 0.5) * 52,
      radius: 2.2 + Math.random() * 2.4,
      color: v.startsWith('gauss') ? (Math.random() < 0.5 ? '#c084fc' : '#67e8f9') : '#67e8f9',
      alpha: 0.95,
      life: 0.28,
      maxLife: 0.28,
      gravity: 0,
      kind: 'spark',
    });
    return;
  }

  particles.push({
    x: px,
    y: py,
    vx: (Math.random() - 0.5) * 20,
    vy: (Math.random() - 0.5) * 20,
    radius: v === 'hammer_quake' ? 5.5 : 3.2 + Math.random() * 2.6,
    color: seed.trailColor,
    alpha: 0.85,
    life: 0.38,
    maxLife: 0.38,
    gravity: -14,
    kind: 'smoke',
  });
}

function buildJaggedBolt(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segments = 6,
  jitter = 18,
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    pts.push({
      x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
      y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter,
    });
  }
  pts.push({ x: x2, y: y2 });
  return pts;
}

export function spawnSignatureExplosion(
  buf: VfxWorldBuffers,
  imp: ProjectileImpact,
  seed: ProjectileSeed,
): void {
  const blastR = Math.max(24, seed.explosionRadius || 30);
  const v = seed.projectileVisual;

  // Orbital vertical beam for Aquila beacon & orbital strike
  if (seed.special === 'orbital' || v === 'aquila_beacon') {
    buf.beams.push({
      x: imp.x,
      y: imp.y,
      width: blastR * 1.45,
      color: '#fde047',
      life: 0.9,
      maxLife: 0.9,
    });
  }

  // Signature primary fireball color
  const fireballColor =
    v === 'venom_acid' || v === 'gecko_acid'
      ? '#84cc16'
      : v === 'bolt_arc' || v === 'bolt_emp'
        ? '#38bdf8'
        : v === 'gauss_plasma' || v === 'gauss_vortex'
          ? '#a855f7'
          : v === 'spectre_stealth' || v === 'spectre_homing'
            ? '#10b981'
            : v === 'hammer_siege' || v === 'hammer_quake' || v === 'titan_ap'
              ? '#38bdf8'
              : '#f97316';

  buf.fireballs.push({
    x: imp.x,
    y: imp.y,
    radius: 12,
    maxRadius: blastR * (v === 'hammer_quake' ? 1.7 : 1.45),
    color: fireballColor,
    life: 0.5,
    maxLife: 0.5,
  });

  // Double/triple concentric shockwaves
  buf.shockwaves.push({
    x: imp.x,
    y: imp.y,
    radius: 8,
    maxRadius: blastR * 1.75,
    color: v.startsWith('venom') || v.startsWith('gecko') ? '#bef264' : '#fef08a',
    life: 0.36,
    maxLife: 0.36,
  });
  buf.shockwaves.push({
    x: imp.x,
    y: imp.y,
    radius: 14,
    maxRadius: blastR * (v === 'hammer_quake' ? 2.85 : 2.25),
    color: seed.color,
    life: 0.65,
    maxLife: 0.65,
  });

  // Signature lightning bolts for Bolt / Gauss
  if (v === 'bolt_arc' || v === 'bolt_emp' || v === 'gauss_vortex') {
    const boltCount = v === 'bolt_emp' ? 7 : 5;
    for (let i = 0; i < boltCount; i++) {
      const ang = (Math.PI * 2 * i) / boltCount + (Math.random() - 0.5) * 0.4;
      const reach = blastR * (1.5 + Math.random() * 0.9);
      buf.lightningArcs.push({
        points: buildJaggedBolt(
          imp.x,
          imp.y,
          imp.x + Math.cos(ang) * reach,
          imp.y + Math.sin(ang) * reach,
          6,
          20,
        ),
        color: i % 2 === 0 ? '#67e8f9' : v === 'gauss_vortex' ? '#e879f9' : '#fde047',
        width: v === 'bolt_emp' ? 3.5 : 2.5,
        life: 0.45 + Math.random() * 0.18,
        maxLife: 0.63,
      });
    }
    if (v === 'bolt_emp') {
      // Sky-to-impact thunderbolt!
      buf.lightningArcs.push({
        points: buildJaggedBolt(imp.x + (Math.random() - 0.5) * 40, Math.max(0, imp.y - 260), imp.x, imp.y, 9, 26),
        color: '#ffffff',
        width: 4.5,
        life: 0.52,
        maxLife: 0.52,
      });
    }
  }

  // Seismic triple ground-shatter shock ring for Hammer quake & Titan AP
  if (v === 'hammer_quake' || v === 'titan_ap') {
    buf.shockwaves.push({
      x: imp.x,
      y: imp.y,
      radius: 18,
      maxRadius: blastR * 3.1,
      color: '#bae6fd',
      life: 0.8,
      maxLife: 0.8,
    });
  }

  // Gauss singularity vortex: inward-pulling purple gravity core & implosion particles
  if (v === 'gauss_vortex') {
    buf.shockwaves.push({
      x: imp.x,
      y: imp.y,
      radius: 10,
      maxRadius: blastR * 2.5,
      color: '#c084fc',
      life: 0.72,
      maxLife: 0.72,
    });
    for (let i = 0; i < 22; i++) {
      const ang = (Math.PI * 2 * i) / 22 + Math.random() * 0.25;
      const dist = blastR * (1.2 + Math.random() * 0.9);
      const sx = imp.x + Math.cos(ang) * dist;
      const sy = imp.y + Math.sin(ang) * dist;
      buf.particles.push({
        x: sx,
        y: sy,
        vx: (imp.x - sx) * 2.4,
        vy: (imp.y - sy) * 2.4,
        radius: 3 + Math.random() * 3.5,
        color: i % 2 === 0 ? '#e879f9' : '#67e8f9',
        alpha: 0.95,
        life: 0.44,
        maxLife: 0.44,
        gravity: 0,
        kind: 'spark',
      });
    }
  }

  // Spectre stealth / homing emerald precision reticle ring
  if (v === 'spectre_stealth' || v === 'spectre_homing') {
    buf.shockwaves.push({
      x: imp.x,
      y: imp.y,
      radius: 4,
      maxRadius: blastR * 2.2,
      color: '#34d399',
      life: 0.45,
      maxLife: 0.45,
    });
  }

  // Sparks, debris, fire pillars & toxic splatter
  const sparkCount = v === 'cyclone_bullet' ? 20 : v === 'hammer_quake' ? 46 : 34;
  for (let i = 0; i < sparkCount; i++) {
    const ang = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.35;
    const spd =
      v === 'phoenix_napalm' && i % 2 === 0
        ? 60 + Math.random() * 140
        : 90 + Math.random() * (v === 'hammer_quake' ? 340 : 265);
    const isDebris = i % 4 === 0 && v !== 'bolt_emp';
    const isRisingFire = (v === 'phoenix_fire' || v === 'phoenix_napalm') && i % 3 === 0;
    const isAcidDrop = (v === 'venom_acid' || v === 'gecko_acid') && i % 2 === 0;

    buf.particles.push({
      x: imp.x,
      y: imp.y,
      vx: Math.cos(ang) * spd * (isRisingFire ? 0.55 : 1),
      vy: isRisingFire ? -150 - Math.random() * 170 : Math.sin(ang) * spd - 95,
      radius: isDebris ? 4.5 + Math.random() * 4.5 : 3 + Math.random() * 6,
      color: isDebris
        ? '#44403c'
        : isAcidDrop
          ? i % 4 === 0
            ? '#bef264'
            : '#22c55e'
          : i % 3 === 0
            ? '#fef08a'
            : seed.color,
      alpha: 1,
      life: 0.65 + Math.random() * 0.45,
      maxLife: 1.1,
      gravity: isDebris ? 460 : isRisingFire ? -40 : 280,
      kind: isDebris ? 'debris' : isAcidDrop ? 'acid' : isRisingFire ? 'ember' : 'spark',
    });
  }

  // Billowing smoke plume
  const smokeCount = v === 'cyclone_bullet' ? 7 : 14;
  for (let i = 0; i < smokeCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = Math.random() * blastR * 0.5;
    buf.particles.push({
      x: imp.x + Math.cos(ang) * dist,
      y: imp.y + Math.sin(ang) * dist * 0.6,
      vx: (Math.random() - 0.5) * 45,
      vy: -45 - Math.random() * 65,
      radius: 12 + Math.random() * 14,
      color:
        v === 'venom_acid' || v === 'gecko_acid'
          ? '#15803d'
          : v === 'phoenix_napalm'
            ? '#7c2d12'
            : i % 2 === 0
              ? '#334155'
              : '#475569',
      alpha: 0.68,
      life: 0.95 + Math.random() * 0.55,
      maxLife: 1.5,
      gravity: -22,
      kind: 'smoke',
    });
  }
}

export function drawLightningArcs(ctx: CanvasRenderingContext2D, arcs: VfxLightningArc[]): void {
  for (const arc of arcs) {
    if (arc.points.length < 2) continue;
    const a = Math.max(0, arc.life / arc.maxLife);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.strokeStyle = arc.color;
    ctx.shadowColor = arc.color;
    ctx.shadowBlur = 14;
    ctx.lineWidth = arc.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(arc.points[0].x, arc.points[0].y);
    for (let i = 1; i < arc.points.length; i++) {
      ctx.lineTo(arc.points[i].x, arc.points[i].y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, arc.width * 0.42);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Renders live code-driven tank signature effects (separated cleanly from static tank chassis sprites).
 * Called inside the tank's facing & slope transform right after drawing its chassis.
 */
export function drawTankAmbientEffects(
  ctx: CanvasRenderingContext2D,
  tankId: TankId,
  slotIndex: number,
  drawW: number,
  drawH: number,
  recoil: number,
  nowMs: number,
  isActive: boolean,
): void {
  const t = nowMs * 0.001 + slotIndex * 1.37;
  const boost = isActive ? 1.25 : 0.85;
  ctx.save();
  ctx.translate(-recoil, 0);

  if (tankId === 'bolt') {
    // Crackling cyan/white Tesla arcs over coil barrel & rear hover pod
    const flicker = Math.sin(t * 22) * 0.5 + 0.5;
    ctx.strokeStyle = flicker > 0.5 ? '#67e8f9' : '#bae6fd';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 10 * boost;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let b = 0; b < 3; b++) {
      const startX = b === 0 ? drawW * 0.08 : b === 1 ? -drawW * 0.28 : drawW * 0.14;
      const startY = b === 0 ? -drawH * 0.62 : b === 1 ? -drawH * 0.42 : -drawH * 0.25;
      const endX = b === 0 ? drawW * 0.48 : b === 1 ? drawW * 0.02 : drawW * 0.44;
      const endY = b === 0 ? -drawH * 0.64 : b === 1 ? -drawH * 0.72 : -drawH * 0.48;
      ctx.lineWidth = b === 0 ? 1.9 * boost : 1.35 * boost;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      for (let s = 1; s < 5; s++) {
        const f = s / 5;
        const jx = Math.sin(t * (28 + b * 7) + s * 4.1) * 4.5;
        const jy = Math.cos(t * (31 + b * 9) + s * 5.3) * 5.5;
        ctx.lineTo(startX + (endX - startX) * f + jx, startY + (endY - startY) * f + jy);
      }
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }

    // Glowing plasma tip around Tesla muzzle
    const tipGrad = ctx.createRadialGradient(drawW * 0.44, -drawH * 0.62, 1, drawW * 0.44, -drawH * 0.62, 11 * boost);
    tipGrad.addColorStop(0, 'rgba(224, 242, 254, 0.92)');
    tipGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.48)');
    tipGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = tipGrad;
    ctx.beginPath();
    ctx.arc(drawW * 0.44, -drawH * 0.62, 11 * boost, 0, Math.PI * 2);
    ctx.fill();
  } else if (tankId === 'phoenix') {
    // Flickering muzzle flame jet & rear booster thruster plume
    const fl1 = 0.8 + Math.sin(t * 24) * 0.22;
    const fl2 = 0.8 + Math.cos(t * 29) * 0.2;

    // Muzzle pilot flame
    const mx = drawW * 0.48;
    const my = -drawH * 0.66;
    const mGrad = ctx.createRadialGradient(mx + 4, my, 1, mx + 6, my, 15 * fl1 * boost);
    mGrad.addColorStop(0, 'rgba(254, 249, 195, 0.95)');
    mGrad.addColorStop(0.45, 'rgba(249, 115, 22, 0.78)');
    mGrad.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = mGrad;
    ctx.beginPath();
    ctx.ellipse(mx + 6 * fl1, my, 14 * fl1 * boost, 6.5 * fl2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rear jet flare
    const rx = -drawW * 0.36;
    const ry = -drawH * 0.62;
    const rGrad = ctx.createRadialGradient(rx, ry, 1, rx - 5, ry, 12 * fl2 * boost);
    rGrad.addColorStop(0, 'rgba(254, 240, 138, 0.85)');
    rGrad.addColorStop(0.55, 'rgba(249, 115, 22, 0.55)');
    rGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = rGrad;
    ctx.beginPath();
    ctx.ellipse(rx - 4 * fl2, ry, 11 * fl2 * boost, 5.5, -0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (tankId === 'gauss') {
    // Pulsing cyan-violet coilgun orb at muzzle tip
    const pulse = 0.78 + Math.sin(t * 7) * 0.22;
    const gx = drawW * 0.44;
    const gy = -drawH * 0.66;
    const gGrad = ctx.createRadialGradient(gx, gy, 1, gx, gy, 14 * pulse * boost);
    gGrad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
    gGrad.addColorStop(0.38, 'rgba(103, 232, 249, 0.62)');
    gGrad.addColorStop(0.75, 'rgba(168, 85, 247, 0.32)');
    gGrad.addColorStop(1, 'rgba(168, 85, 247, 0)');
    ctx.fillStyle = gGrad;
    ctx.beginPath();
    ctx.arc(gx, gy, 14 * pulse * boost, 0, Math.PI * 2);
    ctx.fill();
  } else if (tankId === 'cyclone') {
    // Rotating top turbine wind shimmer
    const spin = t * 8;
    ctx.strokeStyle = `rgba(226, 232, 240, ${isActive ? 0.5 : 0.3})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, -drawH * 0.88, 17, 4.2, 0, spin, spin + Math.PI * 1.45);
    ctx.stroke();
  } else if (tankId === 'aquila') {
    // Radar dish pulse sweep arc
    const sweep = (t * 2.4) % 1;
    ctx.strokeStyle = `rgba(190, 242, 100, ${(1 - sweep) * 0.6})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(-drawW * 0.08, -drawH * 0.78, 5 + sweep * 14, -Math.PI * 0.45, Math.PI * 0.1);
    ctx.stroke();
  } else if (tankId === 'spectre') {
    // Stealth emerald HUD glow glint
    const pulse = 0.35 + Math.sin(t * 5) * 0.25;
    ctx.fillStyle = `rgba(52, 211, 153, ${pulse})`;
    ctx.beginPath();
    ctx.arc(-drawW * 0.14, -drawH * 0.82, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (tankId === 'venom' || tankId === 'gecko') {
    // Subtle toxic acid shimmer orb near launcher pod when active
    if (isActive) {
      const pulse = 0.5 + Math.sin(t * 6) * 0.3;
      ctx.fillStyle = `rgba(132, 204, 22, ${pulse * 0.45})`;
      ctx.beginPath();
      ctx.arc(drawW * 0.12, -drawH * 0.72, 6.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

interface TrackWheelSpec {
  x: number;
  y: number;
  r: number;
  isSprocket?: boolean;
}

interface TankTrackProfile {
  wheels: TrackWheelSpec[];
  loop: {
    leftBotX: number;
    rightBotX: number;
    leftTopX: number;
    rightTopX: number;
    botY: number;
    topY: number;
    skirtedTop: boolean;
  };
}

const TRACK_PROFILES: Partial<Record<TankId, TankTrackProfile>> = {
  venom: {
    wheels: [
      { x: -0.39, y: -0.19, r: 0.068, isSprocket: true },
      { x: -0.27, y: -0.12, r: 0.08 },
      { x: -0.1, y: -0.12, r: 0.08 },
      { x: 0.07, y: -0.12, r: 0.08 },
      { x: 0.23, y: -0.12, r: 0.08 },
      { x: 0.37, y: -0.17, r: 0.068, isSprocket: true },
    ],
    loop: { leftBotX: -0.31, rightBotX: 0.27, leftTopX: -0.43, rightTopX: 0.4, botY: -0.025, topY: -0.22, skirtedTop: true },
  },
  titan: {
    wheels: [
      { x: -0.36, y: -0.16, r: 0.07, isSprocket: true },
      { x: -0.22, y: -0.12, r: 0.078 },
      { x: -0.07, y: -0.12, r: 0.078 },
      { x: 0.09, y: -0.12, r: 0.078 },
      { x: 0.24, y: -0.12, r: 0.078 },
      { x: 0.37, y: -0.16, r: 0.07, isSprocket: true },
    ],
    loop: { leftBotX: -0.34, rightBotX: 0.31, leftTopX: -0.43, rightTopX: 0.41, botY: -0.025, topY: -0.21, skirtedTop: true },
  },
  bolt: {
    wheels: [
      { x: -0.35, y: -0.15, r: 0.07, isSprocket: true },
      { x: -0.21, y: -0.11, r: 0.075 },
      { x: -0.06, y: -0.11, r: 0.075 },
      { x: 0.09, y: -0.11, r: 0.075 },
      { x: 0.23, y: -0.11, r: 0.075 },
      { x: 0.35, y: -0.15, r: 0.07, isSprocket: true },
    ],
    loop: { leftBotX: -0.34, rightBotX: 0.31, leftTopX: -0.43, rightTopX: 0.41, botY: -0.025, topY: -0.21, skirtedTop: true },
  },
  aquila: {
    wheels: [
      { x: -0.37, y: -0.14, r: 0.058, isSprocket: true },
      { x: -0.24, y: -0.095, r: 0.062 },
      { x: -0.09, y: -0.095, r: 0.062 },
      { x: 0.06, y: -0.095, r: 0.062 },
      { x: 0.21, y: -0.095, r: 0.062 },
      { x: 0.36, y: -0.14, r: 0.058, isSprocket: true },
    ],
    loop: { leftBotX: -0.31, rightBotX: 0.28, leftTopX: -0.42, rightTopX: 0.41, botY: -0.02, topY: -0.18, skirtedTop: true },
  },
  grizzly: {
    wheels: [
      { x: -0.41, y: -0.23, r: 0.085, isSprocket: true },
      { x: -0.29, y: -0.13, r: 0.09 },
      { x: -0.13, y: -0.13, r: 0.09 },
      { x: 0.04, y: -0.13, r: 0.09 },
      { x: 0.2, y: -0.13, r: 0.09 },
      { x: 0.31, y: -0.22, r: 0.082, isSprocket: true },
    ],
    loop: { leftBotX: -0.34, rightBotX: 0.26, leftTopX: -0.46, rightTopX: 0.36, botY: -0.025, topY: -0.29, skirtedTop: false },
  },
  spectre: {
    wheels: [
      { x: -0.37, y: -0.18, r: 0.072, isSprocket: true },
      { x: -0.26, y: -0.12, r: 0.082 },
      { x: -0.13, y: -0.12, r: 0.082 },
      { x: 0.0, y: -0.12, r: 0.082 },
      { x: 0.13, y: -0.12, r: 0.082 },
      { x: 0.26, y: -0.12, r: 0.082 },
      { x: 0.36, y: -0.18, r: 0.072, isSprocket: true },
    ],
    loop: { leftBotX: -0.32, rightBotX: 0.29, leftTopX: -0.43, rightTopX: 0.41, botY: -0.025, topY: -0.22, skirtedTop: true },
  },
  phoenix: {
    wheels: [
      { x: -0.38, y: -0.16, r: 0.07, isSprocket: true },
      { x: -0.25, y: -0.115, r: 0.08 },
      { x: -0.1, y: -0.115, r: 0.08 },
      { x: 0.04, y: -0.115, r: 0.08 },
      { x: 0.19, y: -0.115, r: 0.08 },
      { x: 0.32, y: -0.14, r: 0.07, isSprocket: true },
    ],
    loop: { leftBotX: -0.33, rightBotX: 0.31, leftTopX: -0.44, rightTopX: 0.41, botY: -0.025, topY: -0.21, skirtedTop: true },
  },
  cyclone: {
    wheels: [
      { x: -0.37, y: -0.15, r: 0.068, isSprocket: true },
      { x: -0.26, y: -0.1, r: 0.072 },
      { x: -0.13, y: -0.1, r: 0.072 },
      { x: 0.0, y: -0.1, r: 0.072 },
      { x: 0.13, y: -0.1, r: 0.072 },
      { x: 0.25, y: -0.1, r: 0.072 },
      { x: 0.36, y: -0.15, r: 0.068, isSprocket: true },
    ],
    loop: { leftBotX: -0.32, rightBotX: 0.3, leftTopX: -0.43, rightTopX: 0.41, botY: -0.02, topY: -0.19, skirtedTop: true },
  },
  stinger: {
    wheels: [
      { x: -0.4, y: -0.19, r: 0.075, isSprocket: true },
      { x: -0.27, y: -0.11, r: 0.08 },
      { x: -0.12, y: -0.11, r: 0.08 },
      { x: 0.04, y: -0.11, r: 0.08 },
      { x: 0.19, y: -0.11, r: 0.08 },
      { x: 0.33, y: -0.18, r: 0.075, isSprocket: true },
    ],
    loop: { leftBotX: -0.33, rightBotX: 0.27, leftTopX: -0.45, rightTopX: 0.39, botY: -0.02, topY: -0.23, skirtedTop: true },
  },
  gauss: {
    wheels: [
      { x: -0.41, y: -0.2, r: 0.075, isSprocket: true },
      { x: -0.29, y: -0.12, r: 0.085 },
      { x: -0.14, y: -0.12, r: 0.085 },
      { x: 0.02, y: -0.12, r: 0.085 },
      { x: 0.18, y: -0.12, r: 0.085 },
      { x: 0.33, y: -0.19, r: 0.075, isSprocket: true },
    ],
    loop: { leftBotX: -0.34, rightBotX: 0.27, leftTopX: -0.45, rightTopX: 0.39, botY: -0.02, topY: -0.23, skirtedTop: true },
  },
  hammer: {
    wheels: [
      { x: -0.39, y: -0.18, r: 0.072, isSprocket: true },
      { x: -0.27, y: -0.11, r: 0.08 },
      { x: -0.15, y: -0.11, r: 0.08 },
      { x: -0.02, y: -0.11, r: 0.08 },
      { x: 0.11, y: -0.11, r: 0.08 },
      { x: 0.23, y: -0.11, r: 0.08 },
      { x: 0.34, y: -0.18, r: 0.072, isSprocket: true },
    ],
    loop: { leftBotX: -0.34, rightBotX: 0.29, leftTopX: -0.44, rightTopX: 0.39, botY: -0.02, topY: -0.22, skirtedTop: true },
  },
};

/**
 * Renders physically synced closed-loop caterpillar track cleats and spinning roadwheels/sprockets,
 * plus alternating articulated leg-stride feedback for Gecko.
 * Runs inside the local scaled/rotated chassis transform.
 */
export function drawTankWheelMotion(
  ctx: CanvasRenderingContext2D,
  tankId: TankId,
  drawW: number,
  drawH: number,
  wheelPhase: number,
  moveActivity: number,
): void {
  if (moveActivity <= 0.02) return;
  const alpha = Math.min(0.92, moveActivity * 0.92);

  // Gecko: 4-legged spider mech gait indicators (alternating foot pad step rings + joint pulse)
  if (tankId === 'gecko') {
    const footXs = [-0.4 * drawW, -0.16 * drawW, 0.15 * drawW, 0.41 * drawW];
    ctx.save();
    for (let i = 0; i < footXs.length; i++) {
      const phaseOffset = i % 2 === 0 ? 0 : Math.PI;
      const lift = Math.max(0, Math.sin(wheelPhase * 1.4 + phaseOffset));
      if (lift > 0.1) {
        ctx.strokeStyle = `rgba(163, 230, 53, ${alpha * lift * 0.7})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(footXs[i], -1, 5 + lift * 2.5, 2.2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Subtle hydraulic knee glint
      ctx.fillStyle = `rgba(217, 249, 157, ${alpha * (0.35 + 0.5 * lift)})`;
      ctx.beginPath();
      ctx.arc(footXs[i] * 0.76, -drawH * (0.28 + lift * 0.03), 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  const profile = TRACK_PROFILES[tankId] ?? TRACK_PROFILES.titan!;
  ctx.save();

  // 1) Rotating roadwheels & raised drive sprockets with spokes + orbiting lug bolts
  const baseWheelR = Math.max(3.6, drawH * 0.08);
  for (let wIdx = 0; wIdx < profile.wheels.length; wIdx++) {
    const w = profile.wheels[wIdx];
    const wx = w.x * drawW;
    const wy = w.y * drawH;
    const r = Math.max(3.2, w.r * drawH);
    // Sprockets slightly smaller -> spin proportionally faster to match track linear speed
    const ang = wheelPhase * (baseWheelR / r) + wIdx * 0.18;

    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(ang);

    const spokeColor =
      tankId === 'gauss'
        ? `rgba(103, 232, 249, ${alpha * 0.9})`
        : w.isSprocket
          ? `rgba(253, 224, 71, ${alpha * 0.55})`
          : `rgba(226, 232, 240, ${alpha * 0.62})`;

    ctx.strokeStyle = spokeColor;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-r * 0.68, 0);
    ctx.lineTo(r * 0.68, 0);
    ctx.moveTo(0, -r * 0.68);
    ctx.lineTo(0, r * 0.68);
    ctx.stroke();

    // 4 orbiting lug rivets on wheel hub
    ctx.fillStyle = `rgba(248, 250, 252, ${alpha * 0.68})`;
    for (let b = 0; b < 4; b++) {
      const ba = (Math.PI * 0.5) * b + Math.PI * 0.25;
      ctx.beginPath();
      ctx.arc(Math.cos(ba) * r * 0.42, Math.sin(ba) * r * 0.42, 0.95, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2) Closed-loop caterpillar track belt parameterized by arc-length (zero ground slippage!)
  const { leftBotX, rightBotX, leftTopX, rightTopX, botY, topY, skirtedTop } = profile.loop;
  const pRB = { x: rightBotX * drawW, y: botY * drawH };
  const pLB = { x: leftBotX * drawW, y: botY * drawH };
  const pLT = { x: leftTopX * drawW, y: topY * drawH };
  const pRT = { x: rightTopX * drawW, y: topY * drawH };

  // Segments in rolling forward direction (+x):
  // Bottom (+x -> -x), Rear ramp (-x bottom -> top), Top return (-x -> +x), Front ramp (+x top -> bottom)
  const segments: Array<{ ax: number; ay: number; bx: number; by: number; len: number; isTop: boolean }> = [
    { ax: pRB.x, ay: pRB.y, bx: pLB.x, by: pLB.y, len: Math.hypot(pLB.x - pRB.x, pLB.y - pRB.y), isTop: false },
    { ax: pLB.x, ay: pLB.y, bx: pLT.x, by: pLT.y, len: Math.hypot(pLT.x - pLB.x, pLT.y - pLB.y), isTop: false },
    { ax: pLT.x, ay: pLT.y, bx: pRT.x, by: pRT.y, len: Math.hypot(pRT.x - pLT.x, pRT.y - pLT.y), isTop: true },
    { ax: pRT.x, ay: pRT.y, bx: pRB.x, by: pRB.y, len: Math.hypot(pRB.x - pRT.x, pRB.y - pRT.y), isTop: false },
  ];
  const perimeter = segments.reduce((sum, s) => sum + s.len, 0);
  const cleatCount = 22;
  const step = perimeter / cleatCount;
  // Exact linear belt distance matched to wheel rim rotation: wheelPhase * baseWheelR
  const linearTravel = wheelPhase * Math.max(4.2, baseWheelR);
  const shift = ((linearTravel % step) + step) % step;

  for (let i = 0; i < cleatCount; i++) {
    const distOnLoop = (i * step + shift) % perimeter;
    let rem = distOnLoop;
    for (const seg of segments) {
      if (rem <= seg.len || seg === segments[segments.length - 1]) {
        if (seg.isTop && skirtedTop) break;
        const frac = seg.len > 0 ? Math.min(1, rem / seg.len) : 0;
        const lx = seg.ax + (seg.bx - seg.ax) * frac;
        const ly = seg.ay + (seg.by - seg.ay) * frac;
        const tangAngle = Math.atan2(seg.by - seg.ay, seg.bx - seg.ax);

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(tangAngle);
        ctx.fillStyle = `rgba(12, 10, 9, ${alpha * 0.85})`;
        ctx.fillRect(-1.8, -1.6, 3.6, 3.0);
        ctx.fillStyle =
          tankId === 'gauss'
            ? `rgba(103, 232, 249, ${alpha * 0.65})`
            : `rgba(214, 211, 209, ${alpha * 0.55})`;
        ctx.fillRect(-1.3, 0.4, 2.6, 1.0);
        ctx.restore();
        break;
      }
      rem -= seg.len;
    }
  }

  ctx.restore();
}
