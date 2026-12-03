// A single swimmer. Species fish and user-created sprites share this brain:
// personality traits, a small behaviour state machine (cruise, school, feed,
// play, hide, inspect, explore, rest), rock avoidance and a soft steering model.

import { resolvePalette, pickFishName } from "./species.js";

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

function turnToward(current, target, maxStep) {
  let d = ((target - current + Math.PI * 3) % TAU) - Math.PI;
  if (Math.abs(d) <= maxStep) return target;
  return current + Math.sign(d) * maxStep;
}

const MOOD = {
  cruise: "cruising",
  feed: "hunting food",
  play: "playing tag",
  hide: "hiding",
  inspect: "watching you",
  explore: "exploring",
  rest: "resting",
};

export class Fish {
  constructor(opts, world) {
    this.def = opts.def || null;
    this.defId = this.def ? this.def.id : null;
    this.custom = opts.custom || null;
    this.customId = opts.customId || null;

    this.variantId = opts.variant || "base";
    this.palette = this.def ? resolvePalette(this.def, this.variantId) : null;
    this.name = opts.name || (this.def ? pickFishName(this.def) : this.custom ? this.custom.name : "swimmer");

    const sizeVar = rand(0.9, 1.12);
    this.baseSize = (this.def ? this.def.size * 1.15 : this.custom.width * 0.42) * sizeVar;
    this.baseSpeed = this.def ? this.def.speed * rand(0.92, 1.08) : (this.custom.speed || 34) * rand(0.94, 1.06);
    this.speedVar = rand(0.9, 1.1);

    this.x = rand(world.w * 0.12, world.w * 0.88);
    this.y = rand(world.surface + 80, world.h * 0.62);
    this.vx = rand(-1, 1) * this.baseSpeed * 0.6;
    this.vy = rand(-0.3, 0.3) * this.baseSpeed * 0.6;
    this.angle = Math.atan2(this.vy, this.vx);
    this.phase = rand(0, TAU);
    this.seed = rand(0, 100);
    this.wander = this.angle;
    this.hunger = rand(0.2, 0.85);
    this.excite = 0;
    this.depth = rand(0.16, 0.8);
    this.agility = rand(2.1, 3.3);
    this.turnRate = rand(2.2, 3.6);
    this.size = this.baseSize * world.scale;
    this.pitch = 0;
    this.age = 0;
    this.meals = 0;

    // Personality: species baseline, then an individual wobble.
    const base = this.def && this.def.traits
      ? this.def.traits
      : { curiosity: 0.68, bold: 0.5, social: 0.4, energy: 0.7 };
    const spread = this.isCustom ? 0.1 : 0.16;
    this.traits = {
      curiosity: clamp(base.curiosity + rand(-spread, spread), 0, 1),
      bold: clamp(base.bold + rand(-spread, spread), 0, 1),
      social: clamp(base.social + rand(-spread, spread), 0, 1),
      energy: clamp(base.energy + rand(-spread, spread), 0, 1),
    };
    this.restWindow = (this.def && this.def.rest) || [22, 6];

    this.state = "cruise";
    this.stateTimer = rand(1.4, 3.6);
    this.resting = false;
    this.schooling = false;
    this.restSpot = null;
    this.hideSpot = null;
    this.exploreTarget = null;
    this.mate = null;
    this.role = "chase";
    this.hideArrived = false;
  }

  get isCustom() {
    return !!this.custom;
  }

  get mood() {
    return MOOD[this.state] || "cruising";
  }

  // ------------------------------------------------------------ behaviour

  inRest(hour) {
    const [a, b] = this.restWindow;
    if (a === b) return false;
    if (a < b) return hour >= a && hour < b;
    return hour >= a || hour < b;
  }

  enter(state, duration) {
    if (this.state === "play" && state !== "play") this.mate = null;
    if (state !== "rest") this.resting = false;
    if (state !== "hide") this.hideArrived = false;
    this.state = state;
    this.stateTimer = duration;
    const w = this._world;
    if (!w) return;
    if (state === "rest") this.restSpot = this.pickRestSpot(w);
    if (state === "hide") this.hideSpot = this.pickHideSpot(w);
    if (state === "explore") this.exploreTarget = this.pickExploreTarget(w);
  }

  pickRestSpot(w) {
    const scale = w.scale;
    const plants = (w.plants || []).concat(w.frontPlants || []);
    if (plants.length && Math.random() < 0.6) {
      const plant = plants[Math.floor(Math.random() * plants.length)];
      return {
        x: clamp(plant.x + rand(-16, 16) * scale, 24, w.w - 24),
        y: w.sand(plant.x) - rand(30, 74) * scale,
      };
    }
    const x = rand(w.w * 0.08, w.w * 0.92);
    return { x, y: w.sand(x) - rand(26, 78) * scale };
  }

  pickHideSpot(w) {
    const rocks = w.rocks || [];
    const pointer = w.pointerWorld;
    if (rocks.length) {
      let rock = rocks[0];
      let best = Infinity;
      for (const r of rocks) {
        const d = dist(r.x, r.y, this.x, this.y) + Math.random() * 30;
        if (d < best) {
          best = d;
          rock = r;
        }
      }
      const away = pointer ? Math.sign(rock.x - pointer.x) || 1 : 1;
      return {
        x: rock.x + away * rock.rx * 0.42,
        y: rock.y - rock.ry * 0.08,
        rock,
      };
    }
    const dir = pointer && pointer.x > this.x ? -1 : 1;
    return {
      x: clamp(this.x + dir * 90 * w.scale, 26, w.w - 26),
      y: clamp(Math.min(this.y, w.sand(this.x) - 30 * w.scale), w.surface + 40, w.h),
    };
  }

  pickExploreTarget(w) {
    const scale = w.scale;
    const roll = Math.random();
    let tx;
    let ty;
    if (roll < 0.42 && w.rocks && w.rocks.length) {
      const rock = w.rocks[Math.floor(Math.random() * w.rocks.length)];
      tx = rock.x + rand(-1, 1) * rock.rx * 1.8;
      ty = rock.y - rand(0.5, 1.8) * rock.ry;
    } else if (roll < 0.72 && w.plants && w.plants.length) {
      const plant = w.plants[Math.floor(Math.random() * w.plants.length)];
      const tallest = plant.blades.reduce((max, blade) => Math.max(max, blade.h), 60 * scale);
      tx = plant.x + rand(-46, 46) * scale;
      ty = plant.y - rand(0.3, 0.95) * tallest;
    } else {
      tx = rand(w.w * 0.08, w.w * 0.92);
      ty = rand(w.surface + 60 * scale, w.sand(w.w / 2) - 30 * scale);
    }
    return {
      x: clamp(tx, 28, w.w - 28),
      y: clamp(ty, w.surface + 46 * scale, w.sand(tx) - 22 * scale),
    };
  }

  tryPlay(w) {
    if (this.state === "play" || this.state === "rest" || this.state === "feed") return false;
    if (this.traits.energy < 0.35) return false;
    const candidates = [];
    for (const other of w.fish) {
      if (other === this) continue;
      if (other.state === "rest" || other.state === "feed" || other.state === "hide" || other.state === "play") {
        continue;
      }
      const d = dist(other.x, other.y, this.x, this.y);
      if (d < 320 * w.scale) candidates.push(other);
    }
    if (!candidates.length) return false;
    const mate = candidates[Math.floor(Math.random() * candidates.length)];
    this.mate = mate;
    this.role = "chase";
    this.enter("play", rand(2.8, 5));
    mate.mate = this;
    mate.role = "flee";
    mate.enter("play", rand(2.2, 4.2));
    this.excite = Math.max(this.excite, 0.32);
    return true;
  }

  startle(x, y, radius) {
    const dx = this.x - x;
    const dy = this.y - y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > radius) return;
    const push = (1 - d / radius) * this.baseSpeed * 2.6;
    this.vx += (dx / d) * push;
    this.vy += (dy / d) * push * 0.7;
    this.wander = Math.atan2(this.vy, this.vx);
    this.excite = Math.max(this.excite, 0.45);
    this.stateTimer = Math.min(this.stateTimer, 0.5);
    if (this.traits.bold < 0.62 && this.state !== "rest") {
      this.enter("hide", rand(1.6, 3));
    }
  }

  // ------------------------------------------------------------ update

  update(dt, world) {
    const w = world;
    this._world = w;
    const scale = w.scale;
    this.size = this.baseSize * scale;
    const light = w.palette.light;
    const nightSlow = 0.62 + 0.38 * light;

    this.age += dt;
    this.stateTimer -= dt;
    this.hunger = clamp(this.hunger + dt * (this.state === "rest" ? 0.006 : 0.016), 0, 1);
    this.excite = Math.max(0, this.excite - dt * 0.6);

    const pointer = w.pointerWorld;
    const pointerDist = pointer ? dist(pointer.x, pointer.y, this.x, this.y) : Infinity;

    // Food sensing.
    let hunting = null;
    if (this.hunger > 0.14) {
      const sense = ((this.isCustom ? 150 : 120) + this.hunger * 180) * scale;
      let best = sense;
      for (const pellet of w.food) {
        if (pellet.dead) continue;
        const d = dist(pellet.x, pellet.y, this.x, this.y);
        if (d < best) {
          best = d;
          hunting = pellet;
        }
      }
    }
    if (this.state === "rest" && this.hunger < 0.85) hunting = null;

    const sleepy = this.inRest(w.hour) && this.excite < 0.45;
    const threatened = pointer && pointerDist < 138 * scale && this.traits.bold < 0.5;

    // State transitions, with rest and startle taking priority.
    if (hunting) {
      if (this.state !== "feed") this.enter("feed", 1.4);
    } else if (sleepy && this.state !== "rest" && this.state !== "hide") {
      this.enter("rest", rand(4, 9));
    } else if (!sleepy && this.state === "rest") {
      this.enter("cruise", rand(2, 4));
    } else if (threatened && this.state !== "hide" && this.state !== "rest") {
      this.enter("hide", rand(2.2, 4.2));
    }

    // Curiosity: swim over to take a look at the cursor.
    if (
      pointer &&
      pointerDist < 270 * scale &&
      this.state !== "hide" &&
      this.state !== "rest" &&
      this.state !== "feed" &&
      this.traits.curiosity > 0.56 &&
      Math.random() < dt * 0.9
    ) {
      this.enter("inspect", rand(2.6, 4.6));
    }

    if (this.stateTimer <= 0) {
      if (this.state === "rest") {
        if (sleepy) this.stateTimer = rand(3, 6);
        else this.enter("cruise", rand(2, 5));
      } else if (this.state === "play" || this.state === "hide" || this.state === "inspect" || this.state === "feed") {
        this.enter("cruise", rand(1.6, 3.4));
      } else if (this.state === "cruise" || this.state === "explore") {
        const roll = Math.random();
        if (!sleepy && roll < 0.3 && this.tryPlay(w)) {
          /* tryPlay sets state */
        } else if (this.traits.curiosity > 0.34 && roll < 0.68) {
          this.enter("explore", rand(4, 9));
        } else {
          this.enter("cruise", rand(2.5, 6));
        }
      }
    }

    // ---------------------------------------------------------- steering
    const top = w.surface + 52 * scale;
    const maxY = Math.max(top + 40, w.sand(this.x) - 14 * scale);
    const margin = 60 * scale;
    this.wander +=
      (Math.sin(w.t * 0.53 + this.seed) * 0.75 +
        Math.sin(w.t * 1.21 + this.seed * 2.3) * 0.4) *
      dt;

    let dx = Math.cos(this.wander);
    let dy = Math.sin(this.wander) * 0.45;
    let speed = 1;

    switch (this.state) {
      case "feed": {
        if (!hunting) {
          this.enter("cruise", 1.5);
          break;
        }
        const fx = hunting.x - this.x;
        const fy = hunting.y - this.y;
        const d = Math.hypot(fx, fy) || 1;
        dx = (fx / d) * 3 + dx * 0.16;
        dy = (fy / d) * 1.9 + dy * 0.16;
        speed = 1.75;
        if (d < this.size * 0.95 + hunting.r + 2) {
          hunting.dead = true;
          this.hunger = Math.max(0, this.hunger - 0.5);
          this.excite = Math.min(1, this.excite + 0.6);
          this.meals += 1;
          if (typeof w.recordMeal === "function") w.recordMeal(this);
          if (typeof w.addCrumbs === "function") w.addCrumbs(this.x, this.y, 4);
          this.enter("cruise", rand(0.8, 2));
        }
        break;
      }

      case "rest": {
        if (!this.restSpot) this.restSpot = this.pickRestSpot(w);
        const d = dist(this.restSpot.x, this.restSpot.y, this.x, this.y);
        if (d > 14 * scale) {
          dx = (this.restSpot.x - this.x) / d;
          dy = (this.restSpot.y - this.y) / d;
          speed = 0.38;
        } else {
          this.resting = true;
          dx = Math.sin(w.t * 0.3 + this.seed) * 0.32;
          dy = Math.sin(w.t * 0.24 + this.seed * 2) * 0.1;
          speed = 0.1;
        }
        break;
      }

      case "hide": {
        if (!this.hideSpot) this.hideSpot = this.pickHideSpot(w);
        const d = dist(this.hideSpot.x, this.hideSpot.y, this.x, this.y);
        if (d > 15 * scale) {
          dx = (this.hideSpot.x - this.x) / d;
          dy = (this.hideSpot.y - this.y) / d;
          speed = 1.15;
          this.hideArrived = false;
        } else {
          this.hideArrived = true;
          dx = Math.sin(w.t * 0.7 + this.seed) * 0.24;
          dy = Math.sin(w.t * 0.5 + this.seed) * 0.08;
          speed = 0.08;
        }
        break;
      }

      case "play": {
        const mate = this.mate;
        if (!mate || !w.fish.includes(mate) || mate.state === "rest") {
          this.enter("cruise", 1.5);
          break;
        }
        const ox = mate.x - this.x;
        const oy = mate.y - this.y;
        const d = Math.hypot(ox, oy) || 1;
        if (this.role === "chase") {
          dx = (ox / d) * 1.8;
          dy = (oy / d) * 1.2;
          if (d < this.size * 1.7 + mate.size * 0.8) {
            this.role = "flee";
            if (mate.state === "play") mate.role = "chase";
            this.stateTimer = Math.max(this.stateTimer, rand(1.4, 2.6));
            mate.stateTimer = Math.max(mate.stateTimer, 1.2);
          }
          speed = 1.7;
        } else {
          dx = (-ox / d) * 1.5 + Math.cos(this.seed + w.t * 1.7) * 0.9;
          dy = (-oy / d) * 0.9 + Math.sin(this.seed * 2.1 + w.t * 1.4) * 0.5;
          speed = 1.6;
        }
        break;
      }

      case "inspect": {
        if (!pointer || pointerDist > 330 * scale) {
          this.enter("cruise", rand(1.4, 3));
          break;
        }
        const orbit = Math.atan2(this.y - pointer.y, this.x - pointer.x) + Math.PI * 0.82;
        const radius = 78 * scale;
        const tx = pointer.x + Math.cos(orbit) * radius;
        const ty = pointer.y + Math.sin(orbit) * radius * 0.68;
        const d = dist(tx, ty, this.x, this.y) || 1;
        dx = ((tx - this.x) / d) * 0.9;
        dy = ((ty - this.y) / d) * 0.6;
        speed = 0.8;
        break;
      }

      case "explore": {
        if (!this.exploreTarget) this.exploreTarget = this.pickExploreTarget(w);
        const d = dist(this.exploreTarget.x, this.exploreTarget.y, this.x, this.y);
        if (d < 26 * scale) {
          this.exploreTarget = this.pickExploreTarget(w);
          this.stateTimer = rand(3, 6);
        } else {
          dx = (this.exploreTarget.x - this.x) / d;
          dy = (this.exploreTarget.y - this.y) / d;
        }
        speed = 0.98;
        break;
      }

      default: {
        // Cruise + schooling.
        let schoolCount = 0;
        if (this.def && this.def.school) {
          const reach = 210 * scale;
          let cx = 0;
          let cy = 0;
          let ax = 0;
          let ay = 0;
          let n = 0;
          for (const other of w.fish) {
            if (other === this || other.defId !== this.defId) continue;
            const odx = other.x - this.x;
            const ody = other.y - this.y;
            if (Math.hypot(odx, ody) < reach) {
              cx += other.x;
              cy += other.y;
              ax += other.vx;
              ay += other.vy;
              n++;
            }
          }
          if (n > 0) {
            cx /= n;
            cy /= n;
            ax /= n;
            ay /= n;
            dx += ((cx - this.x) / reach) * 1.15;
            dy += ((cy - this.y) / reach) * 0.62;
            const al = Math.hypot(ax, ay) || 1;
            dx += (ax / al) * 0.42;
            dy += (ay / al) * 0.22;
          }
          schoolCount = n;
        }
        this.schooling = schoolCount >= 2;
        break;
      }
    }

    // Preferred depth band keeps the water column populated.
    const prefY = top + (maxY - top) * this.depth;
    dy += clamp((prefY - this.y) / Math.max(1, maxY - top), -1, 1) * 0.28;

    // Personal space (skip a playmate so tag can get close).
    let sepX = 0;
    let sepY = 0;
    for (const other of w.fish) {
      if (other === this || (this.state === "play" && other === this.mate)) continue;
      const ox = this.x - other.x;
      const oy = this.y - other.y;
      const minD = (this.size + other.size) * 1.35 + 8 * scale;
      const d2 = ox * ox + oy * oy;
      if (d2 > 0.01 && d2 < minD * minD) {
        const d = Math.sqrt(d2);
        const push = 1 - d / minD;
        sepX += (ox / d) * push;
        sepY += (oy / d) * push;
      }
    }
    dx += sepX * 1.3;
    dy += sepY * 1.3;

    // Rocks are solid obstacles — except when deliberately hiding behind one.
    if (this.state !== "hide") {
      for (const rock of w.rocks || []) {
        const rx = rock.rx + this.size * 1.1 + 6 * scale;
        const ry = rock.ry + this.size * 0.8 + 6 * scale;
        const nx = (this.x - rock.x) / rx;
        const ny = (this.y - rock.y) / ry;
        const d = Math.hypot(nx, ny);
        if (d < 1.3 && d > 0.0001) {
          const weight = d < 0.65 ? 2.6 : (1.3 - d) * 1.9;
          dx += (nx / d) * weight;
          dy += (ny / d) * weight;
        }
      }
    }

    // Soft walls.
    if (this.x < margin) dx += ((margin - this.x) / margin) * 1.5;
    if (this.x > w.w - margin) dx -= ((this.x - (w.w - margin)) / margin) * 1.5;
    if (this.y < top) dy += (top - this.y) / (70 * scale);
    if (this.y > maxY) dy -= (this.y - maxY) / (70 * scale);

    const len = Math.hypot(dx, dy) || 1;
    const targetSpeed =
      this.baseSpeed *
      scale *
      this.speedVar *
      nightSlow *
      (0.85 + this.traits.energy * 0.42) *
      speed *
      (1 + this.excite * 0.3);

    const tx = (dx / len) * targetSpeed;
    const ty = (dy / len) * targetSpeed;
    const k = Math.min(1, dt * this.agility);
    this.vx += (tx - this.vx) * k;
    this.vy += (ty - this.vy) * k;

    const sway = Math.sin(w.t * 1.4 + this.seed * 1.7) * 4 * scale;
    this.x += this.vx * dt;
    this.y += (this.vy + sway * 0.05) * dt;

    this.x = clamp(this.x, 14 * scale, w.w - 14 * scale);
    this.y = clamp(this.y, w.surface + 18 * scale, w.sand(this.x) - 8 * scale);

    // Hard push-out so a steering mistake never puts a fish inside a rock.
    if (this.state !== "hide") {
      for (const rock of w.rocks || []) {
        const rx = rock.rx + this.size * 0.5;
        const ry = rock.ry + this.size * 0.35;
        const ox = this.x - rock.x;
        const oy = this.y - rock.y;
        const norm = (ox * ox) / (rx * rx) + (oy * oy) / (ry * ry);
        if (norm < 1 && norm > 0.000001) {
          const scaleOut = 1 / Math.sqrt(norm);
          this.x = rock.x + ox * scaleOut;
          this.y = rock.y + oy * scaleOut;
        }
      }
    }

    const targetAngle =
      this.state === "rest" || (this.state === "hide" && this.hideArrived)
        ? Math.cos(this.angle) >= 0
          ? 0
          : Math.PI
        : Math.atan2(this.vy, this.vx);
    this.angle = turnToward(this.angle, targetAngle, dt * this.turnRate * 2.2);

    const speedRatio = Math.min(
      2,
      Math.hypot(this.vx, this.vy) / (this.baseSpeed * scale || 1)
    );
    const beat = this.state === "rest" ? 1.1 : this.state === "hide" && this.hideArrived ? 1.6 : 4.2;
    this.phase += dt * (beat + 5.2 * speedRatio);
  }
}
