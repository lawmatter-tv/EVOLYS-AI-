import React, { useEffect, useRef } from 'react';
import type { AppLanguage } from '../types';
import type { SeasonalEventId } from '../utils/seasonalEvents';

interface SeasonalMiniSceneProps {
  eventId: SeasonalEventId;
  enabled: boolean;
  language: AppLanguage;
  className?: string;
}

interface Skater {
  x: number;
  y: number;
  vx: number;
  vy: number;
  team: 'red' | 'teal';
  homeX: number;
  homeY: number;
  stridePhase: number;
  facing: number;
  celebrate: number;
}

interface IceTrail {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
}

interface SnowDot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
}

interface FireworkBurst {
  x: number;
  y: number;
  particles: Array<{ x: number; y: number; vx: number; vy: number; color: string; life: number }>;
}

const VIRTUAL_W = 360;
const VIRTUAL_H = 74;

/**
 * Miniature frosted-glass pixel-art seasonal diorama scene.
 * For Noël/Winter: tiny autonomous ice-hockey match (red/cream vs teal/navy skaters,
 * striped goal nets, animated goalies, bouncing puck, curved skate scratch trails & snow).
 * Clicking the ice shoots the puck toward the cursor!
 */
export const SeasonalMiniScene: React.FC<SeasonalMiniSceneProps> = ({
  eventId,
  enabled,
  language,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const puckRef = useRef<{ x: number; y: number; vx: number; vy: number }>({
    x: VIRTUAL_W / 2,
    y: VIRTUAL_H * 0.62,
    vx: 42,
    vy: -14,
  });
  const isEn = language === 'en';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = VIRTUAL_W * dpr;
    canvas.height = VIRTUAL_H * dpr;

    const reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    // Initialize ice hockey world
    const skaters: Skater[] = [
      { x: 112, y: 46, vx: 0, vy: 0, team: 'red', homeX: 120, homeY: 44, stridePhase: 0, facing: 1, celebrate: 0 },
      { x: 158, y: 55, vx: 0, vy: 0, team: 'red', homeX: 156, homeY: 56, stridePhase: 2, facing: 1, celebrate: 0 },
      { x: 202, y: 46, vx: 0, vy: 0, team: 'teal', homeX: 204, homeY: 44, stridePhase: 1, facing: -1, celebrate: 0 },
      { x: 248, y: 56, vx: 0, vy: 0, team: 'teal', homeX: 244, homeY: 56, stridePhase: 3, facing: -1, celebrate: 0 },
    ];
    const goalieLeft = { x: 46, y: 49, vy: 0, celebrate: 0 };
    const goalieRight = { x: VIRTUAL_W - 46, y: 49, vy: 0, celebrate: 0 };
    const trails: IceTrail[] = [];
    const snow: SnowDot[] = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 53 + 17) % VIRTUAL_W),
      y: ((i * 29 + 9) % VIRTUAL_H),
      vx: -6 + ((i * 7) % 13),
      vy: 6 + ((i * 5) % 12),
      r: i % 5 === 0 ? 1.4 : 0.9,
      a: 0.25 + ((i * 11) % 50) / 100,
    }));

    // Subtle static frost cracks matching the frosted ice look
    const iceCracks = [
      { x1: 6, y1: 52, x2: 78, y2: 49, cx: 42, cy: 56 },
      { x1: 120, y1: 63, x2: 262, y2: 59, cx: 192, cy: 67 },
      { x1: 274, y1: 22, x2: 344, y2: 4, cx: 306, cy: 12 },
      { x1: 92, y1: 14, x2: 140, y2: 42, cx: 118, cy: 25 },
    ];

    const fireworks: FireworkBurst[] = [];
    let goalFlash = 0;
    let scoreTimer = 0;
    let animId = 0;
    let lastTime = performance.now();

    const drawGoalNet = (x: number, y: number, side: 'left' | 'right') => {
      const dir = side === 'left' ? -1 : 1;
      const topY = y - 14;
      // Soft ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(side === 'left' ? x - 11 : x - 1, y + 3, 12, 3);

      // Net mesh backing
      ctx.fillStyle = 'rgba(241,245,249,0.28)';
      ctx.fillRect(side === 'left' ? x - 10 : x, topY + 2, 10, 15);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 0.6;
      for (let gx = 2; gx < 10; gx += 3) {
        ctx.beginPath();
        ctx.moveTo(x + dir * gx, topY + 2);
        ctx.lineTo(x + dir * gx, topY + 17);
        ctx.stroke();
      }
      for (let gy = 4; gy < 17; gy += 3) {
        ctx.beginPath();
        ctx.moveTo(x, topY + gy);
        ctx.lineTo(x + dir * 10, topY + gy);
        ctx.stroke();
      }

      // Red & white striped goal posts
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(x - 1, topY, 2.5, 18);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(x - 1, topY + 4, 2.5, 3);
      ctx.fillRect(x - 1, topY + 11, 2.5, 3);
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(side === 'left' ? x - 10 : x, topY, 10, 2);
    };

    const drawPixelPlayer = (
      x: number,
      y: number,
      team: 'red' | 'teal',
      facing: number,
      stride: number,
      isGoalie: boolean,
      celebrate: number
    ) => {
      const px = Math.round(x);
      const py = Math.round(y);
      const bob = Math.abs(Math.sin(stride)) * 1.4;
      const bodyColor = team === 'red' ? '#DC2626' : '#0F766E';
      const trimColor = team === 'red' ? '#FEF3C7' : '#BAE6FD';
      const helmetColor = team === 'red' ? '#991B1B' : '#134E4A';
      const padColor = '#F1F5F9';

      // Shadow
      ctx.fillStyle = 'rgba(2, 10, 20, 0.35)';
      ctx.fillRect(px - 4, py + 1, 8, 2);

      // Skates & legs
      const legShift = isGoalie ? 0 : Math.round(Math.sin(stride) * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(px - 3 + legShift, py - 2, 2.5, 3);
      ctx.fillRect(px + 0.5 - legShift, py - 2, 2.5, 3);
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(px - 3.5 + legShift, py + 0.5, 3.5, 1);
      ctx.fillRect(px + 0.5 - legShift, py + 0.5, 3.5, 1);

      // Jersey torso
      const ty = py - 9 - bob;
      ctx.fillStyle = bodyColor;
      ctx.fillRect(px - (isGoalie ? 4.5 : 3.5), ty, isGoalie ? 9 : 7, 7);
      // Cream/ice stripe across jersey
      ctx.fillStyle = trimColor;
      ctx.fillRect(px - (isGoalie ? 4.5 : 3.5), ty + 3, isGoalie ? 9 : 7, 2);

      if (isGoalie) {
        // Goalie pads
        ctx.fillStyle = padColor;
        ctx.fillRect(px - 4, py - 4, 3, 4);
        ctx.fillRect(px + 1, py - 4, 3, 4);
      }

      // Head + helmet
      ctx.fillStyle = '#FCD9B6';
      ctx.fillRect(px - 2.5, ty - 4.5, 5, 4);
      ctx.fillStyle = helmetColor;
      ctx.fillRect(px - 3, ty - 6, 6, 2.5);
      ctx.fillStyle = trimColor;
      ctx.fillRect(px - 1, ty - 6.5, 2, 1);

      // Hockey stick (raised during goal celebration!)
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      if (celebrate > 0) {
        ctx.moveTo(px + facing * 3, ty + 2);
        ctx.lineTo(px + facing * 7, ty - 7);
      } else {
        ctx.moveTo(px + facing * 2, ty + 3);
        ctx.lineTo(px + facing * 8, py + 0.5);
        ctx.lineTo(px + facing * 10.5, py + 0.5);
      }
      ctx.stroke();
    };

    const drawHockeyFrame = (dt: number) => {
      // Translucent frosted ice-rink background gradient matching the reference video
      const bg = ctx.createLinearGradient(0, 0, 0, VIRTUAL_H);
      bg.addColorStop(0, '#0f2336');
      bg.addColorStop(0.55, '#19354c');
      bg.addColorStop(1, '#264863');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

      // Subtle icy sheen spot at top-right & bottom-left
      const glow = ctx.createRadialGradient(VIRTUAL_W * 0.5, VIRTUAL_H * 0.48, 10, VIRTUAL_W * 0.5, VIRTUAL_H * 0.48, 170);
      glow.addColorStop(0, goalFlash > 0 ? `rgba(251,191,36,${0.26 * goalFlash})` : 'rgba(186,230,253,0.14)');
      glow.addColorStop(1, 'rgba(15,35,54,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

      // Subtle etched rink cracks
      ctx.strokeStyle = 'rgba(224,242,254,0.22)';
      ctx.lineWidth = 0.7;
      for (const c of iceCracks) {
        ctx.beginPath();
        ctx.moveTo(c.x1, c.y1);
        ctx.quadraticCurveTo(c.cx, c.cy, c.x2, c.y2);
        ctx.stroke();
      }

      // Faint horizon line for skating plane
      ctx.strokeStyle = 'rgba(224,242,254,0.16)';
      ctx.beginPath();
      ctx.moveTo(0, VIRTUAL_H * 0.68);
      ctx.lineTo(VIRTUAL_W, VIRTUAL_H * 0.68);
      ctx.stroke();

      // Persistent curved skate trails
      for (let i = trails.length - 1; i >= 0; i -= 1) {
        const t = trails[i];
        t.alpha -= dt * 0.14;
        if (t.alpha <= 0.01) {
          trails.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(240,249,255,${t.alpha * 0.55})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(t.x1, t.y1);
        ctx.lineTo(t.x2, t.y2);
        ctx.stroke();
      }

      // Update puck physics
      const puck = puckRef.current;
      if (scoreTimer > 0) {
        scoreTimer -= dt;
        if (scoreTimer <= 0) {
          puck.x = VIRTUAL_W / 2;
          puck.y = VIRTUAL_H * 0.64;
          puck.vx = (Math.random() > 0.5 ? 1 : -1) * 48;
          puck.vy = (Math.random() - 0.5) * 20;
        }
      } else {
        puck.x += puck.vx * dt;
        puck.y += puck.vy * dt;
        puck.vx *= Math.pow(0.72, dt);
        puck.vy *= Math.pow(0.72, dt);

        if (puck.y < 38) {
          puck.y = 38;
          puck.vy = Math.abs(puck.vy) * 0.85;
        }
        if (puck.y > VIRTUAL_H - 9) {
          puck.y = VIRTUAL_H - 9;
          puck.vy = -Math.abs(puck.vy) * 0.85;
        }

        // Goal check!
        if (puck.x <= 34) {
          if (Math.abs(puck.y - goalieLeft.y) < 11) {
            goalFlash = 1;
            scoreTimer = 1.4;
            goalieRight.celebrate = 1.3;
            skaters.forEach((s) => {
              if (s.team === 'teal') s.celebrate = 1.3;
            });
          } else {
            puck.x = 34;
            puck.vx = Math.abs(puck.vx) * 0.9 + 25;
          }
        } else if (puck.x >= VIRTUAL_W - 34) {
          if (Math.abs(puck.y - goalieRight.y) < 11) {
            goalFlash = 1;
            scoreTimer = 1.4;
            goalieLeft.celebrate = 1.3;
            skaters.forEach((s) => {
              if (s.team === 'red') s.celebrate = 1.3;
            });
          } else {
            puck.x = VIRTUAL_W - 34;
            puck.vx = -Math.abs(puck.vx) * 0.9 - 25;
          }
        }
      }
      if (goalFlash > 0) goalFlash = Math.max(0, goalFlash - dt * 1.4);

      // Move goalies toward puck Y
      const trackGoalie = (g: { x: number; y: number; vy: number; celebrate: number }) => {
        const targetY = Math.max(41, Math.min(60, puck.y));
        g.y += (targetY - g.y) * Math.min(1, dt * 4.5);
        if (g.celebrate > 0) g.celebrate = Math.max(0, g.celebrate - dt);
      };
      trackGoalie(goalieLeft);
      trackGoalie(goalieRight);

      // Move skaters autonomously toward puck or tactical home spot
      const closestRed = skaters
        .filter((s) => s.team === 'red')
        .sort((a, b) => Math.hypot(a.x - puck.x, a.y - puck.y) - Math.hypot(b.x - puck.x, b.y - puck.y))[0];
      const closestTeal = skaters
        .filter((s) => s.team === 'teal')
        .sort((a, b) => Math.hypot(a.x - puck.x, a.y - puck.y) - Math.hypot(b.x - puck.x, b.y - puck.y))[0];

      for (const s of skaters) {
        if (s.celebrate > 0) s.celebrate = Math.max(0, s.celebrate - dt);
        const prevX = s.x;
        const prevY = s.y;
        const chasing = s === closestRed || s === closestTeal;
        const tx = chasing ? puck.x + (s.team === 'red' ? -7 : 7) : s.homeX + (puck.x - VIRTUAL_W / 2) * 0.35;
        const ty = chasing ? puck.y : Math.max(40, Math.min(62, s.homeY + (puck.y - 50) * 0.45));

        const dx = tx - s.x;
        const dy = ty - s.y;
        const dist = Math.hypot(dx, dy) || 1;
        const maxSpeed = chasing ? 48 : 30;
        const desiredVx = (dx / dist) * Math.min(maxSpeed, dist * 2.2);
        const desiredVy = (dy / dist) * Math.min(maxSpeed, dist * 2.2);
        s.vx += (desiredVx - s.vx) * Math.min(1, dt * 4);
        s.vy += (desiredVy - s.vy) * Math.min(1, dt * 4);
        s.x = Math.max(58, Math.min(VIRTUAL_W - 58, s.x + s.vx * dt));
        s.y = Math.max(39, Math.min(VIRTUAL_H - 9, s.y + s.vy * dt));
        if (Math.abs(s.vx) > 4) s.facing = s.vx >= 0 ? 1 : -1;
        s.stridePhase += Math.hypot(s.vx, s.vy) * dt * 0.22;

        if (Math.hypot(s.x - prevX, s.y - prevY) > 0.35 && trails.length < 180) {
          trails.push({ x1: prevX, y1: prevY + 1, x2: s.x, y2: s.y + 1, alpha: 0.9 });
        }

        // Hit / shoot puck when close
        if (scoreTimer <= 0 && Math.hypot(s.x - puck.x, s.y - puck.y) < 11) {
          const targetGoalX = s.team === 'red' ? VIRTUAL_W - 28 : 28;
          const gDx = targetGoalX - puck.x;
          const gDy = 46 + (Math.random() - 0.5) * 18 - puck.y;
          const gDist = Math.hypot(gDx, gDy) || 1;
          const power = 72 + Math.random() * 44;
          puck.vx = (gDx / gDist) * power;
          puck.vy = (gDy / gDist) * power * 0.55;
        }
      }

      // Draw goals
      drawGoalNet(36, 49, 'left');
      drawGoalNet(VIRTUAL_W - 36, 49, 'right');

      // Depth-sorted entities (goalies + skaters + puck)
      const entities: Array<{ y: number; draw: () => void }> = [
        {
          y: goalieLeft.y,
          draw: () =>
            drawPixelPlayer(goalieLeft.x, goalieLeft.y, 'red', 1, 0, true, goalieLeft.celebrate),
        },
        {
          y: goalieRight.y,
          draw: () =>
            drawPixelPlayer(goalieRight.x, goalieRight.y, 'teal', -1, 0, true, goalieRight.celebrate),
        },
        ...skaters.map((s) => ({
          y: s.y,
          draw: () => drawPixelPlayer(s.x, s.y, s.team, s.facing, s.stridePhase, false, s.celebrate),
        })),
        {
          y: puck.y + 0.5,
          draw: () => {
            ctx.fillStyle = '#020617';
            ctx.beginPath();
            ctx.ellipse(puck.x, puck.y, 2.6, 1.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(226,232,240,0.45)';
            ctx.fillRect(puck.x - 1.5, puck.y - 1.2, 3, 0.7);
          },
        },
      ];
      entities.sort((a, b) => a.y - b.y);
      entities.forEach((e) => e.draw());

      // Drifting frost snow specks
      for (const d of snow) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (d.y > VIRTUAL_H + 2) {
          d.y = -2;
          d.x = Math.random() * VIRTUAL_W;
        }
        if (d.x < -2) d.x = VIRTUAL_W + 2;
        if (d.x > VIRTUAL_W + 2) d.x = -2;
        ctx.fillStyle = `rgba(240,249,255,${d.a})`;
        ctx.fillRect(Math.round(d.x), Math.round(d.y), d.r, d.r);
      }
    };

    const drawFireworksFrame = (dt: number) => {
      const bg = ctx.createLinearGradient(0, 0, 0, VIRTUAL_H);
      bg.addColorStop(0, '#0b1628');
      bg.addColorStop(0.7, '#162844');
      bg.addColorStop(1, '#1e3a5f');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

      // Tiny skyline silhouettes
      ctx.fillStyle = '#070f1d';
      for (let bx = 0; bx < VIRTUAL_W; bx += 18) {
        const bh = 10 + ((bx * 7) % 16);
        ctx.fillRect(bx, VIRTUAL_H - bh, 15, bh);
        ctx.fillStyle = 'rgba(253,230,138,0.45)';
        ctx.fillRect(bx + 3, VIRTUAL_H - bh + 3, 2, 2);
        ctx.fillRect(bx + 9, VIRTUAL_H - bh + 6, 2, 2);
        ctx.fillStyle = '#070f1d';
      }

      if (Math.random() < dt * 1.4 && fireworks.length < 4) {
        const cx = 40 + Math.random() * (VIRTUAL_W - 80);
        const cy = 12 + Math.random() * 28;
        const colors = ['#FBBF24', '#38BDF8', '#FDE68A', '#FB7185'];
        const color = colors[Math.floor(Math.random() * colors.length)];
        fireworks.push({
          x: cx,
          y: cy,
          particles: Array.from({ length: 14 }, (_, idx) => {
            const ang = (idx / 14) * Math.PI * 2;
            const spd = 16 + Math.random() * 22;
            return { x: cx, y: cy, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, color, life: 1 };
          }),
        });
      }

      for (let i = fireworks.length - 1; i >= 0; i -= 1) {
        const f = fireworks[i];
        let alive = 0;
        for (const p of f.particles) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 12 * dt;
          p.life -= dt * 0.9;
          if (p.life > 0) {
            alive += 1;
            ctx.fillStyle = p.color;
            ctx.globalAlpha = p.life;
            ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
          }
        }
        ctx.globalAlpha = 1;
        if (alive === 0) fireworks.splice(i, 1);
      }
    };

    const drawMeadowOrThemeFrame = (dt: number) => {
      const top =
        eventId === 'saint_valentin'
          ? '#3b152a'
          : eventId === 'halloween'
            ? '#1a122e'
            : '#0d2b2b';
      const bottom =
        eventId === 'saint_valentin'
          ? '#702045'
          : eventId === 'halloween'
            ? '#2d1b4e'
            : '#145345';
      const bg = ctx.createLinearGradient(0, 0, 0, VIRTUAL_H);
      bg.addColorStop(0, top);
      bg.addColorStop(1, bottom);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

      const palette =
        eventId === 'saint_valentin'
          ? ['#FB7185', '#FDA4AF', '#FFFFFF']
          : eventId === 'halloween'
            ? ['#F97316', '#FACC15', '#A855F7']
            : ['#34D399', '#F9A8D4', '#FDE68A'];

      for (let i = 0; i < snow.length; i += 1) {
        const d = snow[i];
        d.x += (eventId === 'halloween' ? -14 : 10) * dt;
        d.y += (eventId === 'saint_valentin' ? -9 : 5 * Math.sin(performance.now() / 600 + i)) * dt;
        if (d.x > VIRTUAL_W + 4) d.x = -4;
        if (d.x < -4) d.x = VIRTUAL_W + 4;
        if (d.y < -4) d.y = VIRTUAL_H + 4;
        if (d.y > VIRTUAL_H + 4) d.y = -4;
        ctx.fillStyle = palette[i % palette.length];
        ctx.globalAlpha = 0.65;
        ctx.fillRect(Math.round(d.x), Math.round(d.y), d.r + 1, d.r + 1);
      }
      ctx.globalAlpha = 1;
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
      lastTime = now;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.imageSmoothingEnabled = false;

      if (eventId === 'noel') {
        drawHockeyFrame(dt);
      } else if (eventId === 'nouvel_an') {
        drawFireworksFrame(dt);
      } else {
        drawMeadowOrThemeFrame(dt);
      }

      ctx.restore();
    };

    // Draw initial crisp frame immediately
    renderFrame(performance.now());

    if (!enabled || reducedMotion) return;

    const loop = (now: number) => {
      if (!document.hidden) {
        renderFrame(now);
      } else {
        lastTime = now;
      }
      animId = window.requestAnimationFrame(loop);
    };
    animId = window.requestAnimationFrame(loop);

    return () => {
      if (animId) window.cancelAnimationFrame(animId);
    };
  }, [eventId, enabled]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (eventId !== 'noel') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const targetX = ((e.clientX - rect.left) / rect.width) * VIRTUAL_W;
    const targetY = ((e.clientY - rect.top) / rect.height) * VIRTUAL_H;
    const puck = puckRef.current;
    const dx = targetX - puck.x;
    const dy = Math.max(38, Math.min(VIRTUAL_H - 9, targetY)) - puck.y;
    const dist = Math.hypot(dx, dy) || 1;
    puck.vx = (dx / dist) * 115;
    puck.vy = (dy / dist) * 75;
  };

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-sky-200/30 dark:border-sky-300/20 shadow-inner ${className}`}
      title={
        eventId === 'noel'
          ? isEn
            ? 'Click on the ice to shoot the puck!'
            : 'Cliquez sur la glace pour tirer le palet !'
          : undefined
      }
    >
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        className={`block w-full h-[64px] sm:h-[76px] ${eventId === 'noel' ? 'cursor-pointer' : ''}`}
        style={{ imageRendering: 'pixelated' }}
        aria-hidden="true"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/15"
      />
    </div>
  );
};
