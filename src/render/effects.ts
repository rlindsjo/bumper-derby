import { CAR, turnRate } from '../sim/car';
import { forwardSpeed, type BumpEvent, type CarState, type ContactEvent, type DropEvent } from '../sim/types';

/**
 * Visual feedback for hits: sparks, comic "BONK!" pops, camera shake for the local car,
 * and skid marks while a car slides or brakes hard. Lives in render/, so it may use randomness, but the
 * random source is injectable and drawing is kept apart from the logic so it can be tested.
 */
export const FX = {
  /** Hits softer than this (closing speed, px/s) make no sparks. */
  sparkMinStrength: 40,
  /** Sparks per px/s of closing speed. */
  sparksPerStrength: 1 / 22,
  maxSparks: 28,
  /** Seconds a spark lives, min and max. */
  sparkLife: [0.2, 0.5] as const,
  /** How fast sparks slow down (1/s). */
  sparkDrag: 6,
  /** Pop words for car hits, hardest first: [min strength, word]. */
  carWords: [
    [420, 'CRASH!'],
    [240, 'BAM!'],
    [110, 'BONK!'],
  ] as const,
  /** Car hits in bump mode pop this word from this strength on, however hard they are. */
  poweredWord: 'KA-POW!',
  poweredMinStrength: 60,
  /** A car hit by an express train pops this word, however soft the hit. */
  trainWord: 'CHOO CHOO!',
  /** An express train puffs about this many smoke clouds per second from its chimney, each living this long (s). */
  smokeRate: 22,
  smokeLife: 0.9,
  /** A spark going off pops this word, throws this many electric sparks and shakes the shocked local car this much (trauma). */
  zapWord: 'ZAP!',
  zapSparks: 18,
  zapShake: 0.45,
  /** A reverse charge going off pops this word, throws this many swirling sparks and shakes the hit local car this much. */
  reverseWord: 'SWAP!',
  reverseSparks: 14,
  reverseShake: 0.3,
  /** A slow charge going off pops this word, splats this many goo drops and shakes the hit local car this much. */
  slowWord: 'GLOOP!',
  slowSparks: 12,
  slowShake: 0.3,
  /** Driving into oil pops this word, splashes this many oil drops and shakes the local car this much. */
  oilWord: 'SLICK!',
  oilSparks: 14,
  oilShake: 0.35,
  /** Driving into sand pops this word, throws up this many grains and shakes the local car this much. */
  sandWord: 'SCRUNCH!',
  sandSparks: 18,
  sandShake: 0.4,
  /** Dropping a patch splashes this many drops/grains (no pop). */
  dropSparks: 5,
  /** A car bogged down in sand kicks up about this many grains per second while moving faster than `sandDustSpeed`. */
  sandDustRate: 40,
  sandDustSpeed: 40,
  /** Kerb hits only pop when they are really hard. */
  wallWords: [[330, 'THUD!']] as const,
  /** Seconds a pop stays up. */
  popLife: 0.8,
  /** Peak opacity of a pop, so it doesn't hide the cars underneath. */
  popOpacity: 0.6,
  /** A new pop this close (px) to a young one is skipped, so repeated contacts don't spam. */
  popSpacing: 70,
  popCooldown: 0.3,
  /** Camera shake: trauma (0..1) per px/s of closing speed; offset = maxShake · trauma². */
  shakePerStrength: 1 / 450,
  maxShake: 14,
  /** Trauma lost per second. */
  shakeDecay: 1.8,
  /** Kerb hits shake less than car hits. */
  wallShakeScale: 0.5,
  /** A car leaves skid marks while sliding sideways faster than this (px/s), or skidding after a bump. */
  slideSpeed: 70,
  /** Minimum speed for a bump skid to leave marks (a stopped, skidding car does not). */
  skidMarkMinSpeed: 40,
  /**
   * Hard braking leaves marks too: brakes on while rolling forward faster than this (px/s),
   * kept up for `brakeHold` seconds so a dab of the brake doesn't. From top speed the marks
   * run until the car is down to this speed (about 0.4 s, 130 px).
   */
  brakeMarkSpeed: 120,
  brakeHold: 0.08,
  /** Seconds until a skid mark has faded away. */
  markLife: 6,
  maxMarks: 900,
  /** A mark keeps going this long (s) after the slide stops, so a flickering slide draws one line. */
  markGrace: 0.12,
  /** Distance (px) a wheel moves before the next mark segment is laid. */
  markSpacing: 5,
  /** Rear wheels relative to the car centre (sprite is 44 × 25 px, facing +x). */
  rearAxle: -14,
  wheelTrack: 9,
  /** Local hits at least this hard vibrate the phone (where supported). */
  hapticMinStrength: 90,
};

/** How a car is steered, which decides how hard it must corner to leave marks. */
export type SteeringKind = 'digital' | 'analog';

/**
 * Hard cornering also leaves marks: sideways acceleration (speed × turn rate, px/s²) above
 * `accel`, kept up for `hold` seconds. Top speed × full lock is 400 × 2.3 = 920; the AI tops
 * out around 650, so it never marks from cornering.
 */
export const CORNER_MARKS: Record<SteeringKind, { accel: number; hold: number }> = {
  /**
   * Keyboard and touch buttons snap to full lock, so any turn would be "hard": ask for full
   * lock above ~357 px/s, held long enough that a quick tap doesn't mark. Also used for AI cars.
   */
  digital: { accel: 820, hold: 0.3 },
  /** Tilt: full lock is a deliberate choice, so it marks sooner (full lock above ~313 px/s). */
  analog: { accel: 720, hold: 0.12 },
};

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  /** Blue-white electric spark (from a spark charge) instead of a hot orange one. */
  electric?: boolean;
  /** Purple swirl (from a reverse charge). */
  swirl?: boolean;
  /** Green goo drop (from a slow charge). */
  goo?: boolean;
  /** Black oil drop (from an oil patch). */
  oil?: boolean;
  /** Sand grain (from a sand patch). */
  sand?: boolean;
  /** Smoke cloud (from an express train's chimney): grows and fades. */
  smoke?: boolean;
}

export interface Pop {
  x: number;
  y: number;
  word: string;
  /** Font size in world px. */
  size: number;
  /** Slight tilt (rad), comic style. */
  tilt: number;
  age: number;
}

export interface SkidMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  age: number;
}

/** The word to pop up for a hit, or null for none. `powered`: a car hit in bump mode; `train`: hit by an express train. */
export function popWord(kind: BumpEvent['kind'], strength: number, powered = false, train = false): string | null {
  if (train && kind === 'car') return FX.trainWord;
  if (powered && kind === 'car' && strength >= FX.poweredMinStrength) return FX.poweredWord;
  const words = kind === 'car' ? FX.carWords : FX.wallWords;
  for (const [min, word] of words) if (strength >= min) return word;
  return null;
}

export function sparkCount(strength: number): number {
  if (strength < FX.sparkMinStrength) return 0;
  return Math.min(Math.round(3 + (strength - FX.sparkMinStrength) * FX.sparksPerStrength), FX.maxSparks);
}

/** Vibration length (ms) for a hit on the local car, 0 for none. */
export function hapticMs(strength: number): number {
  return strength < FX.hapticMinStrength ? 0 : Math.round(Math.min(15 + strength / 12, 60));
}

/** Speed across the car's heading (px/s, positive = to the right). */
function sideSpeed(car: CarState): number {
  return -car.vx * Math.sin(car.angle) + car.vy * Math.cos(car.angle);
}

/**
 * How hard the car is cornering from steering (px/s²): speed × turn rate, with the turn rate
 * worked out the same way as in stepCar. Bump spin doesn't count; that shows up as sliding.
 */
export function turnAccel(car: CarState): number {
  const speed = Math.abs(forwardSpeed(car));
  const rate = Math.abs(car.steering) * turnRate(car) * Math.min(speed / CAR.fullTurnSpeed, 1);
  return speed * rate;
}

/** True when the car corners hard enough to mark (if it keeps it up for the hold time). */
export function cornersHard(car: CarState, kind: SteeringKind = 'digital'): boolean {
  return turnAccel(car) > CORNER_MARKS[kind].accel;
}

/** True when the car brakes hard enough to mark (if it keeps it up for the hold time). */
export function brakesHard(car: CarState): boolean {
  return car.braking && forwardSpeed(car) > FX.brakeMarkSpeed;
}

/** True when the car's tyres are sliding enough to leave marks. */
export function isSliding(car: CarState): boolean {
  if (Math.abs(sideSpeed(car)) > FX.slideSpeed) return true;
  return car.skid > 0 && Math.hypot(car.vx, car.vy) > FX.skidMarkMinSpeed;
}

/** World positions of the two rear wheels. */
export function rearWheels(car: CarState): [{ x: number; y: number }, { x: number; y: number }] {
  const c = Math.cos(car.angle);
  const s = Math.sin(car.angle);
  const ax = car.x + c * FX.rearAxle;
  const ay = car.y + s * FX.rearAxle;
  return [
    { x: ax - s * FX.wheelTrack, y: ay + c * FX.wheelTrack },
    { x: ax + s * FX.wheelTrack, y: ay - c * FX.wheelTrack },
  ];
}

export class Effects {
  readonly sparks: Spark[] = [];
  readonly pops: Pop[] = [];
  readonly marks: SkidMark[] = [];
  /** 0..1; camera shake grows with its square. */
  trauma = 0;
  /** Per car: where the current mark's wheels were last laid, and how long since it last slid. */
  private readonly trails = new Map<string, { wheels: ReturnType<typeof rearWheels>; idle: number }>();
  /** Per car: seconds it has been cornering hard without a break. */
  private readonly cornering = new Map<string, number>();
  /** Per car: seconds it has been braking hard without a break. */
  private readonly braking = new Map<string, number>();
  /** Per car: how it is steered; cars not listed count as digital. */
  private readonly steering = new Map<string, SteeringKind>();

  /** `rng` returns numbers in [0, 1). */
  constructor(private readonly rng: () => number = Math.random) {}

  clear(): void {
    this.sparks.length = 0;
    this.pops.length = 0;
    this.marks.length = 0;
    this.trauma = 0;
    this.trails.clear();
    this.cornering.clear();
    this.braking.clear();
    this.steering.clear();
  }

  /**
   * Spawn effects for one tick's hits. Returns the strength of the hardest hit on
   * `localId` (0 if none), e.g. for haptics.
   */
  addBumps(events: readonly BumpEvent[], localId: string): number {
    let local = 0;
    for (const e of events) {
      this.addSparks(e);
      this.addPop(e);
      if (e.cars.includes(localId)) {
        local = Math.max(local, e.strength);
        const scale = e.kind === 'wall' ? FX.wallShakeScale : 1;
        this.trauma = Math.min(this.trauma + e.strength * FX.shakePerStrength * scale, 1);
      }
    }
    return local;
  }

  /**
   * Spawn effects for one tick's contact charges going off (spark shocks, ...). Returns
   * true when `localId` was hit (or hit someone), e.g. for haptics.
   */
  addContacts(events: readonly ContactEvent[], localId: string): boolean {
    let local = false;
    for (const e of events) {
      switch (e.kind) {
        case 'spark':
          for (let i = 0; i < FX.zapSparks; i++) {
            const a = this.rng() * Math.PI * 2;
            const speed = 120 + 260 * this.rng();
            this.sparks.push({ x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, age: 0, life: 0.15 + 0.3 * this.rng(), electric: true });
          }
          this.pushPop(e.x, e.y, FX.zapWord, 30);
          if (e.to === localId) this.trauma = Math.min(this.trauma + FX.zapShake, 1);
          break;
        case 'reverse':
          for (let i = 0; i < FX.reverseSparks; i++) {
            // Flung out at an angle, so they look like a whirl
            const a = (i / FX.reverseSparks) * Math.PI * 2 + this.rng() * 0.3;
            const speed = 140 + 120 * this.rng();
            const dir = a + 1.1;
            this.sparks.push({ x: e.x + Math.cos(a) * 6, y: e.y + Math.sin(a) * 6, vx: Math.cos(dir) * speed, vy: Math.sin(dir) * speed, age: 0, life: 0.3 + 0.2 * this.rng(), swirl: true });
          }
          this.pushPop(e.x, e.y, FX.reverseWord, 30);
          if (e.to === localId) this.trauma = Math.min(this.trauma + FX.reverseShake, 1);
          break;
        case 'slow':
          for (let i = 0; i < FX.slowSparks; i++) {
            // Splat: slow, short-flung drops that hang about
            const a = this.rng() * Math.PI * 2;
            const speed = 50 + 90 * this.rng();
            this.sparks.push({ x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, age: 0, life: 0.4 + 0.3 * this.rng(), goo: true });
          }
          this.pushPop(e.x, e.y, FX.slowWord, 30);
          if (e.to === localId) this.trauma = Math.min(this.trauma + FX.slowShake, 1);
          break;
      }
      if (e.to === localId || e.from === localId) local = true;
    }
    return local;
  }

  /**
   * Spawn effects for one tick's oil and sand patches: a small splash where one is dropped,
   * a pop and a spray where a car drives into one. Returns true when `localId` drove into one.
   */
  addDrops(events: readonly DropEvent[], localId: string): boolean {
    let local = false;
    for (const e of events) {
      const oil = e.kind === 'oil';
      const n = e.hit ? (oil ? FX.oilSparks : FX.sandSparks) : FX.dropSparks;
      for (let i = 0; i < n; i++) {
        const a = this.rng() * Math.PI * 2;
        const speed = (e.hit ? 70 : 30) + (oil ? 110 : 170) * this.rng();
        this.sparks.push({
          x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, age: 0, life: 0.3 + 0.3 * this.rng(),
          ...(oil ? { oil: true } : { sand: true }),
        });
      }
      if (!e.hit) continue;
      this.pushPop(e.x, e.y, oil ? FX.oilWord : FX.sandWord, 28);
      if (e.car === localId) {
        this.trauma = Math.min(this.trauma + (oil ? FX.oilShake : FX.sandShake), 1);
        local = true;
      }
    }
    return local;
  }

  private addSparks(e: BumpEvent): void {
    const n = sparkCount(e.strength);
    const base = Math.min(e.strength, 600) * 0.7;
    for (let i = 0; i < n; i++) {
      const a = this.rng() * Math.PI * 2;
      let dx = Math.cos(a);
      let dy = Math.sin(a);
      // Kerb sparks fly back over the road, not into the grass
      if (e.kind === 'wall' && dx * e.nx + dy * e.ny < 0) {
        dx = -dx;
        dy = -dy;
      }
      const speed = 60 + base * (0.3 + 0.7 * this.rng());
      const [minLife, maxLife] = FX.sparkLife;
      this.sparks.push({
        x: e.x, y: e.y, vx: dx * speed, vy: dy * speed, age: 0, life: minLife + (maxLife - minLife) * this.rng(),
      });
    }
  }

  private addPop(e: BumpEvent): void {
    const word = popWord(e.kind, e.strength, e.powered, e.train);
    if (!word) return;
    this.pushPop(e.x, e.y, word, e.powered ? 34 : Math.min(18 + e.strength / 40, 32));
  }

  private pushPop(x: number, y: number, word: string, size: number): void {
    const crowded = this.pops.some((p) => p.age < FX.popCooldown && Math.hypot(p.x - x, p.y - y) < FX.popSpacing);
    if (crowded) return;
    this.pops.push({ x, y: y - 20, word, size, tilt: (this.rng() - 0.5) * 0.5, age: 0 });
  }

  /** Tell how a car is being steered (e.g. the local player switching between keys and tilt). */
  setSteering(carId: string, kind: SteeringKind): void {
    this.steering.set(carId, kind);
  }

  /** Age everything by dt seconds and lay skid marks behind sliding and hard-braking cars. */
  update(cars: readonly CarState[], dt: number): void {
    for (const s of this.sparks) {
      s.age += dt;
      const drag = Math.exp(-FX.sparkDrag * dt);
      s.vx *= drag;
      s.vy *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    removeWhere(this.sparks, (s) => s.age >= s.life);
    for (const p of this.pops) p.age += dt;
    removeWhere(this.pops, (p) => p.age >= FX.popLife);
    for (const m of this.marks) m.age += dt;
    removeWhere(this.marks, (m) => m.age >= FX.markLife);
    this.trauma = Math.max(this.trauma - FX.shakeDecay * dt, 0);

    for (const car of cars) {
      if (car.trainTime > 0 && this.rng() < FX.smokeRate * dt) {
        // From the chimney near the front, drifting back and out
        const c = Math.cos(car.angle);
        const sn = Math.sin(car.angle);
        const side = (this.rng() - 0.5) * 60;
        this.sparks.push({
          x: car.x + c * 12, y: car.y + sn * 12, vx: car.vx * 0.15 - sn * side, vy: car.vy * 0.15 + c * side,
          age: 0, life: FX.smokeLife * (0.7 + 0.3 * this.rng()), smoke: true,
        });
      }
      if (car.sandedTime > 0 && Math.hypot(car.vx, car.vy) > FX.sandDustSpeed && this.rng() < FX.sandDustRate * dt) {
        for (const w of rearWheels(car)) {
          const a = car.angle + Math.PI + (this.rng() - 0.5) * 1.4; // thrown up behind
          const speed = 60 + 80 * this.rng();
          this.sparks.push({ x: w.x, y: w.y, vx: car.vx * 0.3 + Math.cos(a) * speed, vy: car.vy * 0.3 + Math.sin(a) * speed, age: 0, life: 0.35, sand: true });
        }
      }
      const kind = this.steering.get(car.id) ?? 'digital';
      const corner = cornersHard(car, kind) ? (this.cornering.get(car.id) ?? 0) + dt : 0;
      this.cornering.set(car.id, corner);
      const brake = brakesHard(car) ? (this.braking.get(car.id) ?? 0) + dt : 0;
      this.braking.set(car.id, brake);
      const trail = this.trails.get(car.id);
      if (isSliding(car) || corner >= CORNER_MARKS[kind].hold || brake >= FX.brakeHold) {
        if (!trail) {
          this.trails.set(car.id, { wheels: rearWheels(car), idle: 0 });
          continue;
        }
        trail.idle = 0;
      } else {
        if (!trail) continue;
        trail.idle += dt;
        if (trail.idle > FX.markGrace) {
          this.trails.delete(car.id); // lifted off: the next slide starts a new mark
          continue;
        }
      }
      const now = rearWheels(car);
      const last = trail.wheels;
      if (Math.hypot(now[0].x - last[0].x, now[0].y - last[0].y) < FX.markSpacing) continue;
      for (let i = 0; i < 2; i++) {
        this.marks.push({ x1: last[i]!.x, y1: last[i]!.y, x2: now[i]!.x, y2: now[i]!.y, age: 0 });
      }
      trail.wheels = now;
    }
    if (this.marks.length > FX.maxMarks) this.marks.splice(0, this.marks.length - FX.maxMarks);
  }

  /** True while the car is laying skid marks (sliding, cornering or braking hard), e.g. for the skid sound. */
  isMarking(carId: string): boolean {
    return this.trails.get(carId)?.idle === 0;
  }

  /** Camera offset for this frame (world px). */
  shake(): { x: number; y: number } {
    const amount = FX.maxShake * this.trauma * this.trauma;
    if (amount === 0) return { x: 0, y: 0 };
    return { x: (this.rng() * 2 - 1) * amount, y: (this.rng() * 2 - 1) * amount };
  }

  /** Skid marks; draw on top of the track, under the cars. */
  drawMarks(ctx: CanvasRenderingContext2D): void {
    if (this.marks.length === 0) return;
    // A few alpha buckets instead of one stroke per segment
    const BUCKETS = 6;
    const paths = Array.from({ length: BUCKETS }, () => new Path2D());
    for (const m of this.marks) {
      const b = Math.min(Math.floor((m.age / FX.markLife) * BUCKETS), BUCKETS - 1);
      paths[b]!.moveTo(m.x1, m.y1);
      paths[b]!.lineTo(m.x2, m.y2);
    }
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#1a1a1a';
    paths.forEach((path, b) => {
      ctx.globalAlpha = 0.4 * (1 - b / BUCKETS);
      ctx.stroke(path);
    });
    ctx.restore();
  }

  /** Sparks and pops; draw over the cars. */
  drawOver(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.5;
    for (const s of this.sparks) {
      const t = s.age / s.life;
      ctx.globalAlpha = 1 - t;
      if (s.electric) ctx.strokeStyle = t < 0.4 ? '#ffffff' : '#64d2ff';
      else if (s.swirl) ctx.strokeStyle = t < 0.3 ? '#f3dcff' : '#bf5af2';
      else if (s.smoke) {
        ctx.globalAlpha = 0.55 * (1 - t);
        ctx.fillStyle = t < 0.15 ? '#f2f2f2' : '#b8b8be';
        ctx.beginPath();
        ctx.arc(s.x, s.y, 5 + 13 * t, 0, Math.PI * 2);
        ctx.fill();
        continue;
      } else if (s.goo || s.oil || s.sand) {
        // Drops and grains, not streaks
        ctx.fillStyle = s.goo ? (t < 0.3 ? '#c8ffd4' : '#30d158') : s.oil ? '#121216' : t < 0.3 ? '#f4dea4' : '#c9a050';
        ctx.beginPath();
        ctx.arc(s.x, s.y, (s.sand ? 2.8 : 3.5) * (1 - 0.5 * t), 0, Math.PI * 2);
        ctx.fill();
        continue;
      } else ctx.strokeStyle = t < 0.3 ? '#fff6c8' : t < 0.6 ? '#ffd23f' : '#ff8a1f';
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035);
      ctx.stroke();
    }
    for (const p of this.pops) drawPop(ctx, p);
    ctx.restore();
  }
}

/** Scale of a pop over its life: overshoots in, settles, then holds. */
export function popScale(age: number): number {
  const t = age / FX.popLife;
  if (t < 0.12) return (t / 0.12) * 1.3;
  if (t < 0.25) return 1.3 - ((t - 0.12) / 0.13) * 0.3;
  return 1;
}

/** Opacity of a pop over its life: see-through from the start, fading out at the end. */
export function popAlpha(age: number): number {
  const t = age / FX.popLife;
  const fade = t > 0.65 ? Math.max(1 - (t - 0.65) / 0.35, 0) : 1;
  return FX.popOpacity * fade;
}

function drawPop(ctx: CanvasRenderingContext2D, p: Pop): void {
  const t = p.age / FX.popLife;
  ctx.save();
  ctx.globalAlpha = popAlpha(p.age);
  ctx.translate(p.x, p.y - 28 * t);
  ctx.rotate(p.tilt);
  const s = popScale(p.age);
  ctx.scale(s, s);

  ctx.font = `900 ${p.size}px system-ui, sans-serif`;
  const w = ctx.measureText(p.word).width;
  // Comic burst behind the word
  const rx = w * 0.5 + p.size * 0.6;
  const ry = p.size * 1.05;
  const spikes = 12;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const k = i % 2 === 0 ? 1 : 0.72;
    ctx.lineTo(Math.cos(a) * rx * k, Math.sin(a) * ry * k);
  }
  ctx.closePath();
  ctx.fillStyle = '#ffd60a';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#3a2a00';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#fff';
  ctx.strokeText(p.word, 0, 1);
  ctx.fillStyle = '#e0201b';
  ctx.fillText(p.word, 0, 1);
  ctx.restore();
}

function removeWhere<T>(items: T[], dead: (item: T) => boolean): void {
  let n = 0;
  for (const item of items) if (!dead(item)) items[n++] = item;
  items.length = n;
}
