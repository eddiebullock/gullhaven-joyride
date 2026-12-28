// Street life: traffic, people, police, guns, cash and shop robberies, tied
// together. The game calls in three places each step (before physics, after
// physics, and per frame); everything else happens through events.

import { Vector3, type Scene } from 'three';
import { LaneGraph } from '../ai/lanes';
import { Peds, type Ped } from '../ai/peds';
import { Police } from '../ai/police';
import { Traffic } from '../ai/traffic';
import type { Obstacle } from '../ai/driver';
import type { AudioSystem } from '../audio/audio';
import type { CameraRig } from '../camera/rig';
import type { VehicleKind } from '../config/tuning';
import type { CrimeKind, EventBus } from '../core/events';
import type { Input } from '../core/input';
import type { Physics } from '../core/physics';
import type { SaveData } from '../core/save';
import type { WorldLike } from '../core/types';
import type { Fx } from '../fx/fx';
import type { Hero } from '../player/hero';
import type { Hud } from '../ui/hud';
import type { Vehicle } from '../vehicles/vehicle';
import { Combat } from './combat';
import { Pickups } from './pickups';
import { Shops } from './shops';
import { Wanted } from './wanted';
import { Gulls, type FlockSpot } from '../world/gulls';
import { chipSpots, GoldenChips, type ChipSpot } from './chips';
import { gunById, INCOGNITO_LOSE, outfitById, VEST } from '../shop/catalogue';
import { SEED } from '../world/layout';

export interface LifeHost {
  physics: Physics;
  scene: Scene;
  events: EventBus;
  input: Input;
  audio: AudioSystem;
  fx: Fx;
  cam: CameraRig;
  hud: Hud;
  save: SaveData;
  world: WorldLike;
  hero: () => Hero;
  vehicles: () => Vehicle[];
  spawnVehicle(kind: VehicleKind, x: number, y: number, z: number, yaw: number, color?: number): Vehicle;
  /** Crowd density from the quality preset (0.5 .. 1). */
  crowd(): number;
  policeEnabled(): boolean;
  playing(): boolean;
  writeSave(): void;
  /** Places no shop can be robbed: the doors of the stores she buys from. */
  noRob?: readonly { x: number; z: number }[];
}

const _feet = new Vector3();
const _target = new Vector3();
const _v = new Vector3();

export class Life {
  readonly lanes: LaneGraph | null = null;
  readonly traffic: Traffic | null = null;
  readonly peds: Peds | null = null;
  readonly police: Police | null = null;
  readonly wanted: Wanted;
  readonly combat: Combat;
  readonly pickups = new Pickups();
  readonly shops: Shops;
  readonly gulls: Gulls | null = null;
  readonly chips: GoldenChips;
  private arrestT = 0;
  private heroHitCd = 0;
  private obstacles: Obstacle[] = [];
  private heroObstacle: Obstacle = { x: 0, z: 0, r: 0.5, person: true };
  private prompt = '';
  /** Seconds left on a respawn banner (controls are free, but no new arrests). */
  private grace = 0;
  private smashCombo = 0;
  private smashT = 0;

  constructor(private h: LifeHost) {
    this.wanted = new Wanted(h.events);
    this.combat = new Combat({
      physics: h.physics,
      fx: h.fx,
      audio: h.audio,
      events: h.events,
      cam: h.cam,
      hero: h.hero,
      peds: () => this.peds,
      traffic: () => this.traffic,
      vehicles: h.vehicles,
      gun: () => gunById(h.save.shop.gun),
      seaLevel: () => h.world.seaLevel,
      hurtHero: (n) => this.hurtHero(n),
    });
    const keep = h.noRob ?? [];
    this.shops = new Shops((h.world.shops ?? []).filter((s) => !keep.some((k) => Math.hypot(k.x - s.x, k.z - s.z) < 6)));
    const roads = h.world.roads;
    if (roads) {
      const lanes = new LaneGraph(roads);
      this.lanes = lanes;
      this.traffic = new Traffic(lanes, {
        spawnVehicle: h.spawnVehicle,
        camera: h.cam.camera,
        onCarjack: (v) => this.onCarjack(v),
        onHonk: (v) => h.audio.play('honk', { volume: 0.7 * this.near(v.phys.pos), pitch: 0.9 + (v.id % 5) * 0.06 }),
      });
      const hangouts = (['market', 'front', 'beach', 'pier', 'bigWheel', 'lighthouse', 'docks'] as const)
        .map((k) => h.world.landmarks[k])
        .filter((p): p is NonNullable<typeof p> => !!p)
        .map((p, i) => ({ x: p.x, z: p.z, r: [13, 9, 14, 5, 7, 8, 10][i] ?? 8 }));
      this.peds = new Peds(roads.walkways, {
        physics: h.physics,
        camera: h.cam.camera,
        heroFeet: () => this.heroFeet(),
        heroOnFoot: () => h.hero().onFoot,
        heroSpeed: () => Math.hypot(h.hero().vel.x, h.hero().vel.z),
        heroVehicle: () => (h.hero().state === 'driving' ? h.hero().vehicle : null),
        heroDown: () => ['tumble', 'getup'].includes(h.hero().state) || h.hero().health <= 0,
        heat: () => this.wanted.level,
        onKnockedOut: (p, by) => this.onKnockedOut(p, by),
        onHurtByPlayer: (p) => this.onHurtByPlayer(p),
        onPunchHero: (p) => this.onPunchHero(p),
        onPoliceShoot: (p) => this.combat.policeShoot(p),
        onArrest: (dt) => this.onArrest(dt),
        onMugged: (p) => this.onMugged(p),
        onComplain: (p) => h.audio.play('complain', { volume: 0.8 * this.near(p.pos), pitch: 0.85 + Math.random() * 0.4 }),
      }, hangouts);
      this.police = new Police(lanes, {
        physics: h.physics,
        camera: h.cam.camera,
        spawnVehicle: h.spawnVehicle,
        peds: () => this.peds,
        heroTarget: () => this.heroTarget(),
        heroVehicle: () => (h.hero().state === 'driving' ? h.hero().vehicle : null),
        level: () => this.wanted.level,
        onStolen: () => this.crime('policeCar'),
      });
      h.scene.add(this.peds.root);
    }
    this.chips = new GoldenChips(chipSpots(h.world, h.physics), h.save.chips);
    h.scene.add(this.pickups.mesh, this.combat.tracers.lines, this.chips.mesh, this.combat.projectileMesh);

    const props = h.world.props;
    if (props) {
      props.onSmash = (kind, x, y, z, byPlayer) => {
        const p = _v.set(x, y, z);
        const vol = this.near(p);
        const sfx = kind === 'bin' ? 'bin' : kind === 'cone' || kind === 'ball' ? 'pop' : kind === 'lamp' ? 'crunch' : kind === 'barrel' || kind === 'bale' ? 'thud' : 'crunch';
        if (vol > 0) h.audio.play(sfx, { volume: vol, pitch: 0.85 + Math.random() * 0.3 });
        if (kind === 'lamp') {
          h.fx.impact(x, y + 1, z, 1.5);
          if (vol > 0) h.audio.play('glass', { volume: vol * 0.7 });
        } else h.fx.impact(x, y, z, 0.4);
        h.events.emit('smash', { kind, byPlayer });
        if (byPlayer) this.countSmash();
      };
    }

    // gulls round the front, the pier, the docks and the market roofs
    const lm = h.world.landmarks;
    const flock = (k: string, r: number, n: number, airborne = 0, dx = 0, dz = 0): FlockSpot | null => {
      const p = lm[k];
      return p ? { x: p.x + dx, z: p.z + dz, r, n, airborne } : null;
    };
    const flocks = [
      flock('front', 12, 8, 0, 0, 10),
      flock('beach', 16, 9, 2),
      flock('beach', 14, 6, 1, 10, 48),
      flock('pier', 5, 6),
      flock('pierEnd', 6, 6, 2),
      flock('bigWheel', 7, 4),
      flock('docks', 14, 6, 1),
      flock('crane', 10, 7),
      flock('market', 14, 7),
      flock('lighthouse', 10, 6, 3),
    ].filter((f): f is FlockSpot => !!f);
    if (flocks.length) {
      const gulls = new Gulls(h.physics, flocks, h.world.seaLevel, (x, z) => h.world.heightAt(x, z), SEED + 91);
      gulls.onHit = (x, y, z, byPlayer) => {
        h.fx.feathers(x, y, z);
        const vol = this.near(_v.set(x, y, z));
        if (vol > 0) h.audio.play('gull', { volume: Math.min(1, vol * 1.4), pitch: 1.15 + Math.random() * 0.2 });
        h.events.emit('smash', { kind: 'gull', byPlayer });
        if (byPlayer) this.countSmash();
      };
      gulls.onScatter = (x, y, z) => {
        const vol = this.near(_v.set(x, y, z));
        if (vol > 0.1) h.audio.play('gull', { volume: vol * 0.8, pitch: 0.9 + Math.random() * 0.3 });
      };
      this.gulls = gulls;
      h.scene.add(gulls.root);
    }

    h.events.on('crime', (e) => this.wanted.commit(e.kind));
    h.events.on('shot', (e) => {
      this.peds?.scare(e.x, e.z, 38);
      this.traffic?.scare(e.x, e.z, 45);
      this.gulls?.scare(e.x, e.z, 50);
    });
    h.events.on('explosion', (e) => this.gulls?.scare(e.x, e.z, 80));
    h.events.on('player:shove', (e) => this.onShove(e.x, e.z, e.facing, e.power));
    h.events.on('wanted:level', (e) => {
      if (e.level > e.previous && e.level >= 1) h.audio.play('alarm', { volume: 0.25 });
    });
  }

  private foundChip(chip: ChipSpot): void {
    const h = this.h;
    const c = this.chips;
    if (!h.save.chips.includes(chip.id)) h.save.chips.push(chip.id);
    const p = chip.pos;
    h.audio.play('chip', { volume: 0.9 });
    h.fx.impact(p.x, p.y, p.z, 0.8);
    h.events.emit('chip:collected', { id: chip.id, total: c.count });
    const all = c.count === c.total;
    const bonus = all ? 2000 : 100;
    this.addMoney(bonus);
    h.events.emit('toast', { text: all ? `Every golden chip! +$${bonus}` : `Golden chip ${c.count}/${c.total}  +$${bonus}`, ms: 2600, tone: 'good' });
    h.writeSave();
  }

  /** Something Smal knocked over: counts, and a quick run of them pays. */
  private countSmash(): void {
    const s = this.h.save;
    s.smashed++;
    this.smashCombo++;
    this.smashT = 2.5;
    if (s.smashed % 25 === 0) this.h.events.emit('toast', { text: `${s.smashed} things smashed`, ms: 1800, tone: 'good' });
  }

  private near(p: Vector3): number {
    return Math.max(0, 1 - p.distanceTo(this.h.cam.camera.position) / 80);
  }

  private heroFeet(): Vector3 {
    const hero = this.h.hero();
    return _feet.set(hero.pos.x, hero.pos.y - hero.footOffset, hero.pos.z);
  }

  private heroTarget(): Vector3 {
    const hero = this.h.hero();
    if (hero.state === 'driving' && hero.vehicle) return _target.copy(hero.vehicle.phys.pos);
    return _target.copy(this.heroFeet());
  }

  private crime(kind: CrimeKind): void {
    const p = this.heroFeet();
    this.h.events.emit('crime', { kind, x: p.x, z: p.z });
  }

  addMoney(n: number): void {
    if (n === 0) return;
    const s = this.h.save;
    s.money = Math.max(0, Math.round(s.money + n));
    this.h.events.emit('money', { amount: n, total: s.money });
    this.h.writeSave();
  }

  // ---- reactions --------------------------------------------------------

  private onCarjack(v: Vehicle): void {
    const p = v.phys;
    const side = v.spec.body[0] + 0.8;
    const x = p.pos.x + p.right.x * side;
    const z = p.pos.z + p.right.z * side;
    const y = this.h.physics.groundHeight(x, z, p.pos.y + 2) ?? p.pos.y - 0.4;
    const ped = this.peds?.spawnAt('civ', x, y, z, Math.atan2(p.fwd.x, p.fwd.z));
    if (ped && this.peds) {
      this.peds.knock(ped, _v.set(p.right.x * 3.2, 2.2, p.right.z * 3.2), 10, false);
      ped.tough = Math.random() < 0.35;
    }
    this.h.audio.play('door', { volume: 0.9 });
    this.h.audio.play('complain', { volume: 0.8 });
    this.h.events.emit('player:carjack', { vehicleId: v.id });
    this.crime('carjack');
  }

  private onKnockedOut(p: Ped, byPlayer: boolean): void {
    if (Math.random() < (p.role === 'police' ? 0.9 : 0.6)) {
      const amount = p.role === 'police' ? 20 + Math.floor(Math.random() * 50) : 5 + Math.floor(Math.random() * 40);
      this.pickups.drop(p.pos.x, p.pos.y + 1, p.pos.z, p.pos.y, amount);
    }
    if (byPlayer) this.crime(p.role === 'police' ? 'copDown' : 'knockout');
  }

  private onHurtByPlayer(p: Ped): void {
    const hero = this.h.hero();
    if (this.combat.sinceShot < 0.1) return; // the shot already counted
    if (hero.state === 'driving') this.crime(p.role === 'police' ? 'copAssault' : 'hitPerson');
    else this.crime(p.role === 'police' ? 'copAssault' : 'assault');
  }

  private onPunchHero(p: Ped): void {
    const hero = this.h.hero();
    this.h.audio.play('punch', { volume: 0.8, pitch: 0.9 + Math.random() * 0.2 });
    this.h.cam.shake(0.15);
    this.hurtHero(p.role === 'police' ? 8 : 6);
    if (hero.state === 'foot' && Math.random() < 0.12) {
      hero.startTumble(_v.set(Math.sin(p.facing) * 4, 2.5, Math.cos(p.facing) * 4), 0.6);
    }
  }

  private onMugged(p: Ped): void {
    const amount = 15 + Math.floor(Math.random() * 45);
    this.pickups.drop(p.pos.x + Math.sin(p.facing) * 0.6, p.pos.y + 1.2, p.pos.z + Math.cos(p.facing) * 0.6, p.pos.y, amount);
    this.h.audio.play('complain', { volume: 0.8, pitch: 1.2 });
    this.crime('mugging');
  }

  private onArrest(dt: number): void {
    if (this.grace > 0) return;
    // two officers on her arrest twice as fast
    this.arrestT += dt * 2.2;
  }

  private onShove(x: number, z: number, facing: number, power: number): void {
    const hero = this.h.hero();
    const shop = this.shops.robbing ? null : this.shops.near(x, hero.pos.y - hero.footOffset, z);
    if (shop) {
      this.shops.start(shop);
      this.h.audio.play('alarm', { volume: 0.8 });
      this.h.events.emit('toast', { text: `Robbing ${shop.name}! Stay put`, ms: 2200, tone: 'warn' });
      this.crime('robbery');
      this.peds?.scare(shop.x, shop.z, 30);
      return;
    }
    const n = this.peds ? this.peds.shove(x, z, facing, power) : 0;
    this.h.audio.play(n > 0 ? 'punch' : 'whoosh', { volume: n > 0 ? 0.9 : 0.3, pitch: n > 0 ? 1 : 1.4 });
    if (n > 0) this.h.cam.shake(0.08);
  }

  hurtHero(amount: number): void {
    const hero = this.h.hero();
    if (this.grace > 0 || hero.health <= 0) return;
    // body armour takes the edge off everything
    if (this.h.save.shop.vest) amount *= VEST.scale;
    this.h.cam.shake(Math.min(0.4, amount * 0.02));
    if (hero.hurt(amount)) this.knockedOut();
  }

  // ---- big moments --------------------------------------------------------

  private respawn(landmark: string): void {
    const hero = this.h.hero();
    const w = this.h.world;
    const lm = w.landmarks[landmark] ?? w.spawn;
    const road = w.nearestRoad(lm.x, lm.z);
    const y = this.h.physics.groundHeight(road.x, road.z, road.y + 5) ?? road.y;
    hero.placeFeet(road.x, y, road.z);
    hero.facing = road.yaw;
    hero.health = 100;
    this.h.cam.snapBehind(road.yaw);
    this.wanted.clear();
    this.police?.standDown();
    this.arrestT = 0;
    this.grace = 3;
  }

  private nicked(): void {
    const fine = Math.min(this.h.save.money, Math.max(50, Math.round(this.h.save.money * 0.1)));
    this.addMoney(-fine);
    this.h.hud.showBanner('NICKED', fine > 0 ? `Fined $${fine} and sent on your way` : 'Let off with a warning');
    this.h.audio.play('alarm', { volume: 0.4, pitch: 0.8 });
    this.h.events.emit('player:nicked', {});
    this.respawn('market');
  }

  private knockedOut(): void {
    const bill = Math.min(this.h.save.money, Math.max(50, Math.round(this.h.save.money * 0.1)));
    this.addMoney(-bill);
    this.h.hud.showBanner('KNOCKED OUT', bill > 0 ? `Patched up at the infirmary. Bill: $${bill}` : 'Patched up at the infirmary');
    this.h.events.emit('player:knockedOut', {});
    this.respawn('stepsTop');
  }

  // ---- the loop -----------------------------------------------------------

  /** Before physics: AI drivers set their inputs, Smal fires. */
  fixedBefore(dt: number): void {
    const vehicles = this.h.vehicles();
    const obs = this.obstacles;
    obs.length = 0;
    if (this.peds) for (const o of this.peds.obstacles()) obs.push(o);
    const hero = this.h.hero();
    if (hero.onFoot) {
      const f = this.heroFeet();
      this.heroObstacle.x = f.x;
      this.heroObstacle.z = f.z;
      obs.push(this.heroObstacle);
    }
    this.traffic?.step(dt, vehicles, obs);
    this.police?.step(dt, vehicles, obs);
    const playing = this.h.playing();
    this.combat.fixed(dt, playing && this.h.input.pressed('fire'), playing && this.h.input.held('fire'));
    this.combat.fixedProjectiles(dt);
  }

  /** After physics: people move and get hit, Smal gets hit. */
  fixedAfter(dt: number): void {
    const vehicles = this.h.vehicles();
    if (this.peds) {
      this.peds.step(dt);
      this.peds.carHits(vehicles);
    }
    this.heroHitCd = Math.max(0, this.heroHitCd - dt);
    const hero = this.h.hero();
    if (this.heroHitCd <= 0 && (hero.state === 'foot' || hero.state === 'getup' || hero.state === 'roll')) {
      const f = this.heroFeet();
      for (const v of vehicles) {
        if (!v.active || v.driver === 'player') continue;
        const p = v.phys;
        if (p.speed < 4) continue;
        const dx = f.x - p.pos.x;
        const dz = f.z - p.pos.z;
        if (Math.abs(dx) > 4 || Math.abs(dz) > 4 || Math.abs(f.y + 0.9 - p.pos.y) > 1.8) continue;
        const fw = dx * p.fwd.x + dz * p.fwd.z;
        const u = dx * p.right.x + dz * p.right.z;
        if (Math.abs(fw) > v.spec.body[2] + 0.3 || Math.abs(u) > v.spec.body[0] + 0.3) continue;
        this.heroHitCd = 1;
        hero.startTumble(_v.set(p.vel.x * 0.7, 3.5 + p.speed * 0.1, p.vel.z * 0.7), Math.min(1.6, p.speed / 10));
        this.hurtHero(p.speed * 1.8);
        this.h.audio.play('thud', { volume: 1 });
        break;
      }
    }
  }

  frame(dt: number, alpha: number): void {
    const h = this.h;
    const hero = h.hero();
    const playing = h.playing();
    this.grace = Math.max(0, this.grace - dt);
    this.wanted.enabled = h.policeEnabled();
    const focus = playing ? this.heroFeet() : _v.copy(h.cam.camera.position);
    const crowd = h.crowd();
    if (this.traffic) {
      this.traffic.target = Math.round(16 * crowd);
      this.traffic.manage(dt, focus.x, focus.z);
    }
    if (this.peds) {
      this.peds.target = Math.round(34 * crowd);
      this.peds.manage(dt, focus.x, focus.z);
      this.peds.render(dt, alpha);
    }
    if (playing) this.police?.manage(dt, focus.x, focus.z);
    const f0 = this.heroTarget();
    const hx = f0.x;
    const hz = f0.z;
    h.world.props?.update(dt, focus.x, focus.z, (x, z) => playing && Math.hypot(x - hx, z - hz) < 9);
    if (playing) {
      const car = hero.state === 'driving' ? hero.vehicle : null;
      const chip = this.chips.update(dt, car ? car.phys.pos : hero.pos, car ? 3 : 1.3);
      if (chip) this.foundChip(chip);
    }
    if (this.gulls) {
      const car = hero.state === 'driving' ? hero.vehicle : null;
      const speed = car ? car.phys.speed : Math.hypot(hero.vel.x, hero.vel.z);
      this.gulls.update(dt, playing ? f0 : focus, playing ? speed : 0, !!car, h.vehicles(), car);
    }
    // a run of smashes in quick succession
    if (this.smashT > 0) {
      this.smashT -= dt;
      if (this.smashT <= 0) {
        if (this.smashCombo >= 4) {
          const bonus = this.smashCombo * 5;
          this.addMoney(bonus);
          h.events.emit('toast', { text: `Smash run x${this.smashCombo}: +$${bonus}`, ms: 1800, tone: 'good' });
        }
        this.smashCombo = 0;
      }
    }
    this.combat.update(dt);
    this.combat.updateVehicles(dt);
    const seen = this.police ? this.police.seesHero(dt) : false;
    this.wanted.loseScale = outfitById(h.save.shop.outfit).perk === 'incognito' ? INCOGNITO_LOSE : 1;
    if (playing) this.wanted.update(dt, seen);

    // arrests need officers on her continuously
    this.arrestT = Math.max(0, this.arrestT - dt);
    if (this.arrestT > 1.6 && hero.onFoot) this.nicked();

    // cash
    const got = this.pickups.update(dt, hero.pos.x, hero.pos.y - hero.footOffset, hero.pos.z, hero.state === 'driving' ? 2.8 : 1.4);
    if (got > 0 && playing) {
      this.addMoney(got);
      h.audio.play('cash', { volume: 0.8 });
      h.events.emit('toast', { text: `+$${got}`, ms: 1100, tone: 'good' });
    }

    // shops
    const f = this.heroFeet();
    const rob = this.shops.update(dt, f.x, f.z, hero.state === 'foot' || hero.state === 'getup');
    this.prompt = '';
    if (rob.kind === 'robbing') this.prompt = `Emptying the till at ${rob.shop.name}... ${Math.round(rob.progress * 100)}%`;
    else if (rob.kind === 'done') {
      this.addMoney(rob.amount);
      h.audio.play('cash', { volume: 1 });
      h.hud.showBanner(`+$${rob.amount}`, `${rob.shop.name} robbed`, 1800);
    } else if (rob.kind === 'aborted') h.events.emit('toast', { text: 'Robbery abandoned', ms: 1600, tone: 'warn' });
    else if (hero.state === 'foot' && playing) {
      const s = this.shops.near(f.x, f.y, f.z);
      if (s) this.prompt = `<kbd>E</kbd> Rob ${s.name}`;
    }

    // the nearest siren
    let siren = 0;
    for (const v of h.vehicles()) {
      if (!v.active || !v.siren) continue;
      const d = v.phys.pos.distanceTo(h.cam.camera.position);
      siren = Math.max(siren, 1 - d / 140);
    }
    h.audio.siren(playing ? siren : 0);

    h.hud.setStatus(h.save.money, hero.health / 100, this.wanted.level, this.wanted.flash, this.wanted.level > 0 && !seen, h.save.smashed);
  }

  /** Context prompt (shop robbery), or empty. */
  get promptHtml(): string {
    return this.prompt;
  }
}
