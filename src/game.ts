// Wires every system together and runs the fixed-step loop.

import {
  ACESFilmicToneMapping,
  Frustum,
  Matrix4,
  NeutralToneMapping,
  PCFShadowMap,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { AudioSystem } from './audio/audio';
import { CameraRig } from './camera/rig';
import { Challenges } from './challenges/challenges';
import { HERO_FIRST_NAME, SCOUT_NAME } from './config/personal';
import { VEHICLES, WORLD, type VehicleKind } from './config/tuning';
import { DEVICE } from './core/device';
import { EventBus } from './core/events';
import { Input } from './core/input';
import { zoomOf } from './core/lod';
import { Loop } from './core/loop';
import { GROUPS, Physics } from './core/physics';
import { Post } from './core/post';
import { Quality } from './core/quality';
import { exportCode, importCode, loadSave, requestPersistence, writeSave, type SaveData } from './core/save';
import { statGroups, StatsTracker } from './core/stats';
import type { WorldLike } from './core/types';
import { Life } from './crime/life';
import { Feel } from './fx/feel';
import { Fx } from './fx/fx';
import { createHeroModel, SMAL_LOOK, type HeroModel } from './player/model';
import { Dog, SCOUT_LOOK } from './player/dog';
import { Coach, type CoachMode } from './ui/coach';
import { RankTracker, XP, type LevelInfo, type RankDef } from './core/rank';
import { OUTFITS } from './shop/catalogue';
import { PLANE } from './vehicles/craft';
import { Parachute } from './player/parachute';
import { armourScale, buy as buyItem, gunById, nextGun, outfitById, outfitLook, ownedGuns, tunedSpec, type Purchase } from './shop/catalogue';
import { Stores, type Store } from './shop/stores';
import { Hero } from './player/hero';
import { Hud } from './ui/hud';
import { CityMap, type MapData, type MapLive } from './ui/map';
import { Minimap } from './ui/minimap';
import { el } from './ui/dom';
import { AIRFIELD, DISTRICTS, HELIPADS, MAP, MOORINGS, SEED, SHIP } from './world/layout';
import { Strays, type Stray, type StraySound } from './world/strays';
import { ZooAnimals } from './world/zooAnimals';
import { FARM_PENS, FARM_YARD, farmAreas } from './world/farmPlan';
import { PENS, zooAreas } from './world/zooPlan';
import { PauseMenu } from './ui/pause';
import { TouchControls, type TouchMode } from './ui/touch';
import { Vehicle, vehicleColliders, wheelPool } from './vehicles/vehicle';
import { Sky } from './world/sky';
import { TestGround } from './world/testGround';

export interface GameOptions {
  level: 'city' | 'test';
  debug: boolean;
}

const _focus = new Vector3();
/** How far off the zoo's animals are drawn, by quality tier (bigger kinds further). */
const ZOO_RANGE = { low: 130, medium: 170, high: 220 } as const;

export class Game {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly physics = new Physics();
  readonly events = new EventBus();
  readonly input: Input;
  readonly loop: Loop;
  readonly save: SaveData;
  readonly quality: Quality;
  readonly sky: Sky;
  world!: WorldLike;
  readonly vehicles: Vehicle[] = [];
  hero!: Hero;
  heroModel!: HeroModel;
  readonly chute = new Parachute();
  /** When her aircraft last left the ground (-1 while it is down), for the flying tips. */
  private airborneAt = -1;
  /** She has opened the map or started a challenge this session (the coach's ring tip). */
  private explored = false;
  /** Brings the controls back when they are needed. */
  private coach = new Coach({ showKeys: (s) => this.hud.showHints(s) });
  /** When the ship's horn last sounded (game time), so it is not a buzzer. */
  private hornAt = -10;
  /** Biscuit, her dog: always with her. */
  dog!: Dog;
  /** Scout, her other dog: a free spirit who comes and goes. */
  scout!: Dog;
  private frustum = new Frustum();
  private frustumM = new Matrix4();
  private frustumP = new Vector3();
  /** The town's cats and dogs. */
  strays!: Strays;
  /** The animals of Wildacre Zoo (the city only). */
  zooAnimals: ZooAnimals | null = null;
  /** Cars further than this from the camera are not drawn (from the quality preset). */
  private vehicleDraw = 230;
  readonly cam: CameraRig;
  readonly hud: Hud;
  readonly audio = new AudioSystem();
  readonly pause: PauseMenu;
  readonly touch: TouchControls;
  readonly stats: StatsTracker;
  /** Her level and rank. */
  readonly rank: RankTracker;
  readonly post: Post;
  readonly fx = new Fx();
  feel!: Feel;
  life!: Life;
  challenges!: Challenges;
  stores!: Stores;
  /** The car of hers brought round last (one at a time). */
  myCar: Vehicle | null = null;
  /** The round map in the corner (the city only). */
  minimap: Minimap | null = null;
  /** Somewhere she asked to be shown the way to. */
  waypoint: { x: number; z: number } | null = null;
  private mapDataCache: MapData | null = null;
  /** The minimap's view of the world, reused every update (no garbage at 30 Hz). */
  private mmPolice: { x: number; z: number }[] = [];
  private mmLive: MapLive = { hero: { x: 0, z: 0, facing: 0 }, chips: [], chipCount: 0, chipTotal: 0, police: this.mmPolice, markers: [], waypoint: null };
  private hurtAt = new WeakMap<Vehicle, number>();
  private wetTime = 0;
  /** Where each boat and aircraft lives, so a lost one can go back there. */
  private homes = new Map<Vehicle, { x: number; y: number; z: number; yaw: number }>();
  private craftTimer = 0;
  private turnBackToastAt = -1e9;
  /** False while the title screen is up. */
  playing = false;
  simTime = 0;
  frameCount = 0;
  /** Scripted random driving for soak tests. */
  autopilot = false;
  private autoT = 0;
  private autoStuck = 0;
  private autoReverse = 0;
  private showDebug = false;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private fps = 60;
  private lastFrameDt = 1 / 60;
  /** Stunt tracking for the car she is driving. */
  private air = { t: 0, t0: 0, x: 0, z: 0, peak: 0, speed: 0 };
  /** The town map (M), built the first time it is opened. */
  private map: CityMap | null = null;
  private mapOpen = false;
  /** Shadows as last applied, to know when materials must recompile. */
  private lastShadows: boolean | null = null;
  /** Seconds since the last autosave. */
  private autosaveT = 0;
  /** A save code was loaded: never write the old progress over it. */
  private replaced = false;
  /** When the graphics context was lost (0 while it is fine). */
  private lostAt = 0;
  private lostCard: HTMLDivElement | null = null;
  /** Photo mode: the world frozen, a free camera, no HUD. */
  private photo: { pos: Vector3; yaw: number; pitch: number; fov: number; save: boolean; exit: boolean } | null = null;

  constructor(
    container: HTMLElement,
    private uiRoot: HTMLElement,
    readonly opts: GameOptions,
  ) {
    this.save = loadSave();
    this.stats = new StatsTracker(this.save, this.events);
    this.events.on('challenge:start', () => (this.explored = true));
    this.rank = new RankTracker(this.save, this.events, {
      popup: (n, label) => this.hud.xpPopup(n, label),
      levelUp: (info, rank, newRank, reward) => this.levelUp(info, rank, newRank, reward),
    });
    // dense phone screens hide jaggies themselves; MSAA there costs fill rate
    const antialias = !(DEVICE.mobile && DEVICE.dpr >= 2);
    this.renderer = new WebGLRenderer({ antialias, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping ?? ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    // count every pass of a frame, not just the last one
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.tabIndex = 0;

    this.input = new Input(this.renderer.domElement);
    this.quality = new Quality(this.save.settings.quality, DEVICE.mobile);
    this.sky = new Sky(this.scene);
    this.cam = new CameraRig(this.physics, window.innerWidth / window.innerHeight);
    this.post = new Post(this.renderer, this.scene, this.cam.camera, DEVICE.mobile ? 2 : 4);
    this.hud = new Hud(uiRoot);
    this.hud.setVisible(false);
    // before the pause menu, so menus and the map sit above the controls
    this.touch = new TouchControls(uiRoot, this.input);
    this.pause = new PauseMenu(uiRoot, {
      resume: () => this.setPaused(false),
      resetPosition: () => this.unstick(),
      settings: () => this.save.settings,
      update: (patch) => this.updateSettings(patch),
      stats: () => this.statsLine(),
      xp: () => this.save.xp,
      progress: () =>
        statGroups(this.save, { count: this.life?.chips.count ?? 0, total: this.life?.chips.total ?? 20 }, this.challenges?.list.length ?? 0, this.strays?.count ?? 0),
      exportCode: () => exportCode(this.save),
      importCode: (code) => this.loadCode(code),
      skipTime: () => this.skipTime(),
      challenges: () => this.challenges?.rows() ?? [],
      challengeActive: () => this.challenges?.active?.name ?? null,
      showWay: (id) => this.showWay(id),
      giveUp: () => this.challenges?.giveUp(),
      shop: {
        money: () => this.save.money,
        shop: () => this.save.shop,
        level: () => this.rank.info.level,
        buy: (p) => this.buy(p),
        equipGun: (id) => this.equipGun(id),
        wear: (id) => this.wear(id),
        callCar: (i) => this.callCar(i, true),
        close: () => this.setPaused(false),
      },
    });
    this.quality.onChange = () => this.applyQuality();
    this.applyQuality();
    this.loop = new Loop({ fixed: (dt) => this.fixed(dt), frame: (dt, a) => this.frame(dt, a) });

    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      // a phone may never come back to this tab: save now
      this.persist('hidden');
      if (this.playing && !this.pause.open) this.setPaused(true);
    });
    // pagehide, not beforeunload: it fires on phones too and keeps the
    // back-forward cache working
    window.addEventListener('pagehide', () => this.persist('pagehide'));
    // iOS can leave audio interrupted after a call or an app switch
    window.addEventListener(
      'pointerdown',
      () => {
        if (this.playing && !this.loop.paused && !this.photo) this.audio.resume();
      },
      { passive: true },
    );
    this.events.on('toast', (t) => this.hud.toast(t.text, t.ms, t.tone));
    // boats and aircraft: how to drive them, every time she climbs in
    this.events.on('player:enter', (e) => {
      const v = this.vehicles.find((o) => o.id === e.vehicleId);
      if (!v?.craft) return;
      const touch = this.touch.active;
      const text =
        v.spec.mode === 'heli'
          ? touch
            ? 'Kestrel: Up climbs, Down comes down, Forward flies, steer to turn'
            : 'Kestrel: Space climbs, Shift comes down, W flies forward, A and D turn'
          : v.spec.mode === 'plane'
            ? touch
              ? 'Puffin: hold Faster down the runway, Up to take off, steer to bank, Down to dive'
              : 'Puffin: hold W down the runway, Space to take off, A and D bank, Shift dives, S slows'
            : touch
              ? 'Skipjack: Gas to go, steer to turn, Boost for a burst'
              : 'Skipjack: W to go, A and D to steer, Shift for a burst';
      this.events.emit('toast', { text, ms: 5000 });
    });
    // phones take the GPU away from background tabs and under memory
    // pressure; three.js rebuilds its side when it comes back, we rebuild ours
    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', () => this.contextLost());
    canvas.addEventListener('webglcontextrestored', () => this.contextRestored());
  }

  private contextLost(): void {
    this.lostAt = performance.now();
    this.persist('context-lost');
    if (this.playing && !this.pause.open) this.setPaused(true);
    window.setTimeout(() => this.checkContext(), 4000);
  }

  /** Still no graphics a while later, with the page in view: offer a reload. */
  private checkContext(): void {
    if (!this.lostAt || this.lostCard) return;
    if (document.hidden) {
      window.setTimeout(() => this.checkContext(), 2000);
      return;
    }
    const card = el('div', 'overlay lost', '', this.uiRoot);
    card.setAttribute('data-testid', 'context-lost');
    const panel = el('div', 'panel interactive', '', card);
    el('h2', '', 'The graphics stopped', panel);
    el('p', 'note', 'The browser took the graphics away, which phones do when memory runs short. Her progress is saved.', panel);
    const btns = el('div', 'btns', '', panel);
    const reload = el('button', 'primary', 'Reload', btns);
    reload.onclick = () => {
      this.persist('reload');
      location.reload();
    };
    this.lostCard = card;
  }

  private contextRestored(): void {
    this.lostAt = 0;
    this.lostCard?.remove();
    this.lostCard = null;
    this.sky.resetGpu();
    this.sky.updateEnv(this.renderer, this.scene, true);
    this.lastShadows = null;
    this.applyQuality();
  }

  /** Build the world and its contents. Heavy; called once during boot. */
  async build(progress: (f: number, msg: string) => void): Promise<void> {
    progress(0.3, 'Laying out the streets');
    await nextFrame();
    if (this.opts.level === 'test') {
      this.world = new TestGround(this.physics);
    } else {
      const { City } = await import('./world/city');
      this.world = await City.create(this.physics, (f, m) => progress(0.3 + f * 0.5, m));
    }
    this.scene.add(this.world.root);
    this.world.setDetailShadows?.(this.quality.tier === 'high');
    this.world.setViewDistance?.(this.quality.preset.drawDistance);
    this.scene.add(wheelPool.root);
    this.scene.add(this.fx.root);
    progress(0.82, 'Parking the cars');
    await nextFrame();
    for (const s of this.world.vehicleSpawns) {
      const v = this.spawnVehicle(s.kind, s.pose.x, s.pose.y, s.pose.z, s.pose.yaw, s.color);
      if (v.craft) this.homes.set(v, { ...s.pose });
    }

    progress(0.9, `Waking up ${HERO_FIRST_NAME}`);
    const sp = this.world.spawn;
    this.hero = new Hero(
      {
        physics: this.physics,
        input: this.input,
        events: this.events,
        world: this.world,
        vehicles: () => this.vehicles,
        cameraYaw: () => this.cam.yaw,
        pet: () => this.petStray(),
      },
      sp.x,
      sp.y,
      sp.z,
      sp.yaw,
    );
    this.heroModel = createHeroModel(outfitLook(SMAL_LOOK, this.save.shop.outfit));
    this.heroModel.setGun(gunById(this.save.shop.gun));
    this.hero.root.add(this.heroModel.root);
    this.hero.root.add(this.chute.root);
    this.scene.add(this.hero.root);
    this.dog = new Dog({
      hero: this.hero,
      groundAt: (x, z, from) => this.physics.groundHeight(x, z, from),
      heightAt: (x, z) => this.world.heightAt(x, z),
      seaLevel: this.world.seaLevel,
      bark: (volume) => this.audio.play('bark', { volume, pitch: 0.95 + Math.random() * 0.12 }),
    });
    this.scene.add(this.dog.root);
    this.scout = new Dog(
      {
        hero: this.hero,
        groundAt: (x, z, from) => this.physics.groundHeight(x, z, from),
        heightAt: (x, z) => this.world.heightAt(x, z),
        seaLevel: this.world.seaLevel,
        // a bigger dog, a deeper bark
        bark: (volume) => this.audio.play('bark', { volume, pitch: 0.76 + Math.random() * 0.08 }),
        seen: (x, y, z) => this.onScreen(x, y, z),
        haunt: () => this.strays.roamSpot(),
        onRoam: (away) =>
          this.events.emit('toast', { text: away ? `${SCOUT_NAME} has gone off exploring` : `${SCOUT_NAME} is back`, ms: 2400, tone: away ? 'info' : 'good' }),
      },
      { look: SCOUT_LOOK, heel: 1.9, side: -0.9, roams: true },
    );
    this.scout.root.name = 'scout';
    this.scene.add(this.scout.root);
    this.events.on('wanted:level', (e) => {
      if (e.level > 0) {
        this.dog.bark(0.8);
        if (this.scout.withHer) this.scout.bark(0.7);
      }
    });
    this.strays = new Strays({ groundAt: (x, z, from) => this.physics.groundHeight(x, z, from), seaLevel: this.world.seaLevel, friends: this.save.friends }, SEED + 133);
    this.strays.onSound = (kind, s) => this.straySound(kind, s);
    this.strays.onFriend = (s, n) => this.madeFriend(s, n);
    this.scene.add(this.strays.root);
    this.events.on('shot', (e) => this.strays.scare(e.x, e.z, 40));
    this.events.on('explosion', (e) => this.strays.scare(e.x, e.z, 60));
    if ('zoo' in this.world) {
      const trail = this.world.roads?.roads.find((r) => r.def.name === 'Safari Trail');
      // the farm's fields on the Downs are pens too, after the zoo's (so the zoo's animals are as they were)
      const pens = 'farm' in this.world ? [...PENS, ...FARM_PENS] : PENS;
      this.zooAnimals = new ZooAnimals((x, z) => this.world.heightAt(x, z), this.physics, trail?.pts ?? [], SEED + 211, pens);
      this.scene.add(this.zooAnimals.root);
      this.zooAnimals.onSound = (sound, x, y, z, pitch, loud) => {
        const d = Math.hypot(x - this.cam.camera.position.x, y - this.cam.camera.position.y, z - this.cam.camera.position.z);
        const vol = Math.max(0, 1 - d / (40 + 120 * loud)) * (0.4 + 0.6 * loud);
        if (vol > 0.03) this.audio.play(sound, { volume: vol, pitch });
      };
      this.events.on('shot', (e) => this.zooAnimals?.scare(e.x, e.z, 45));
      this.events.on('explosion', (e) => this.zooAnimals?.scare(e.x, e.z, 80));
    }
    this.cam.snapBehind(sp.yaw);
    this.feel = new Feel({
      fx: this.fx,
      audio: this.audio,
      events: this.events,
      input: this.input,
      cam: this.cam,
      world: () => this.world,
      hero: () => this.hero,
      vehicles: () => this.vehicles,
      night: () => this.sky.night,
    });
    this.stores = new Stores({
      groundAt: (x, z, from) => this.physics.groundHeight(x, z, from),
      heightAt: (x, z) => this.world.heightAt(x, z),
      hero: () => this.hero,
      busy: () => this.challenges.phase !== 'idle',
      open: (s) => this.openStore(s),
    });
    this.scene.add(this.stores.markers);
    this.life = new Life({
      physics: this.physics,
      scene: this.scene,
      events: this.events,
      input: this.input,
      audio: this.audio,
      fx: this.fx,
      cam: this.cam,
      hud: this.hud,
      save: this.save,
      world: this.world,
      hero: () => this.hero,
      vehicles: () => this.vehicles,
      spawnVehicle: (k, x, y, z, yaw, c) => this.spawnVehicle(k, x, y, z, yaw, c),
      crowd: () => this.quality.preset.crowd,
      policeEnabled: () => this.save.settings.wardens,
      playing: () => this.playing,
      writeSave: () => this.write(),
      noRob: this.stores.list,
    });
    this.challenges = new Challenges({
      events: this.events,
      save: this.save,
      world: this.world,
      groundAt: (x, z, from) => this.physics.groundHeight(x, z, from),
      hero: () => this.hero,
      heat: () => this.life.wanted.level,
      raiseHeat: (level) => this.life.wanted.raise(level),
      setClock: (t) => this.sky.setTime(t),
      policeOn: () => this.save.settings.wardens,
      addMoney: (n) => this.life.addMoney(n),
      writeSave: () => this.write(),
      restoreProps: (x, z, r, clear) => this.world.props?.restore(x, z, r, clear),
      placeVehicle: (v, x, y, z, yaw) => {
        const g = this.physics.groundHeight(x, z, y + 4) ?? y;
        v.place(x, g + 0.3, z, yaw);
        this.cam.snapBehind(yaw);
      },
      sound: (name) => {
        const a = this.audio;
        if (name === 'tick') a.play('click', { volume: 0.9, pitch: 0.8 });
        else if (name === 'go') a.play('chip', { volume: 0.9, pitch: 1.2 });
        else if (name === 'check') a.play('chip', { volume: 0.7, pitch: 1.5 });
        else if (name === 'win') a.play('cash', { volume: 1 });
        else a.play('alarm', { volume: 0.3, pitch: 0.7 });
      },
      banner: (title, sub, tone, ms) => this.hud.showBanner(title, sub, ms, tone),
      countdown: (text) => this.hud.countdown(text),
      toast: (text, tone) => this.events.emit('toast', { text, ms: 2400, tone }),
      chipSpots: () => this.life.chips.spots,
    });
    this.scene.add(this.challenges.markers);
    this.scene.add(this.challenges.hoops);
    this.scene.add(this.challenges.bullseye);
    if (this.world.roads) {
      this.minimap = new Minimap(this.uiRoot, this.mapData());
      this.minimap.setVisible(false);
    }
    const b = this.world.bounds;
    // the title camera circles the old town (Highwater would pull it out over the strait)
    const east = this.world.roads ? Math.min(b.maxX, MAP.townEast) : b.maxX;
    this.cam.titlePath.center.set((b.minX + east) / 2, 0, (b.minZ + b.maxZ) / 2);
    this.cam.titlePath.radius = Math.min(east - b.minX, b.maxZ - b.minZ) * 0.33;
    this.physics.step();
    for (const v of this.vehicles) v.afterStep();
    progress(0.95, 'Warming up');
    await nextFrame();
    // Reflections, then compile shaders before the first visible frame
    this.sky.updateEnv(this.renderer, this.scene, true);
    await this.warmUp();
    progress(1, 'Ready');
  }

  /**
   * Compile every shader the first frames need while the loading bar is up,
   * so the title never freezes. Materials are compiled for the target they
   * will really draw into (the post-processing target when it is on, which
   * needs different shader variants from the screen), in parallel where the
   * browser supports it, then one hidden frame compiles the shadow, bloom and
   * grading passes too.
   */
  private async warmUp(): Promise<void> {
    const r = this.renderer;
    r.setRenderTarget(this.post.target);
    try {
      await r.compileAsync(this.scene, this.cam.camera);
    } catch {
      r.compile(this.scene, this.cam.camera);
    }
    r.setRenderTarget(null);
    this.cam.updateTitle(0);
    this.renderer.info.reset();
    this.post.render(0);
  }

  spawnVehicle(kind: VehicleKind, x: number, y: number, z: number, yaw: number, color?: number): Vehicle {
    const v = new Vehicle(this.physics, kind, x, y, z, yaw, color);
    v.phys.sea = this.world.seaLevel;
    if (v.spec.mode === 'heli' || v.spec.mode === 'plane') v.phys.fence = this.world.bounds;
    this.vehicles.push(v);
    this.scene.add(v.root);
    return v;
  }

  start(): void {
    this.loop.start();
    // the minimap's town picture, painted while nothing else is happening
    const idle = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const paint = () => this.minimap?.prepare();
    if (idle) idle(paint, { timeout: 3000 });
    else setTimeout(paint, 500);
  }

  /** Called from the Play button. */
  async play(): Promise<void> {
    await this.audio.start();
    const s = this.save.settings;
    this.audio.setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
    const back = this.applyResume();
    this.playing = true;
    this.hud.setVisible(true);
    this.cam.snapBehind(this.hero.facing);
    this.renderer.domElement.focus({ preventScroll: true });
    this.save.hintsSeen = true;
    this.stats.beginSession();
    this.hud.setRank(this.rank.info);
    if (!this.save.rankSeen) {
      this.save.rankSeen = true;
      const i = this.rank.info;
      // a save from before levels: say where all she has done puts her
      if (i.level > 1) setTimeout(() => this.events.emit('toast', { text: `New: levels. Everything you have done so far makes you level ${i.level}`, ms: 5200, tone: 'good' }), 3500);
    }
    // a ring she is already standing in waits until she has left it once
    this.challenges.disarmNear(this.hero.pos.x, this.hero.pos.z);
    this.stores.disarmNear(this.hero.pos.x, this.hero.pos.z);
    this.persist('play');
    requestPersistence();
    if (back) this.events.emit('toast', { text: back, ms: 3200, tone: 'good' });
  }

  /**
   * Put her back where she was last time: on the nearest road, at the same
   * time of day, with the vehicle she was driving parked beside her. Heat
   * always starts at zero. Returns a welcome line, or null for a fresh start.
   */
  private applyResume(): string | null {
    const r = this.save.resume;
    if (!r || this.opts.level !== 'city') return null;
    const b = this.world.bounds;
    if (r.x < b.minX + 5 || r.x > b.maxX - 5 || r.z < b.minZ + 5 || r.z > b.maxZ - 5) return null;
    const road = this.world.nearestRoad(r.x, r.z);
    if (!Number.isFinite(road.x) || !Number.isFinite(road.z)) return null;
    // face along the road, the way she was heading
    let yaw = road.yaw;
    const d = Math.atan2(Math.sin(yaw - r.facing), Math.cos(yaw - r.facing));
    if (Math.abs(d) > Math.PI / 2) yaw += Math.PI;
    const sx = Math.sin(yaw);
    const cz = Math.cos(yaw);
    const ground = (x: number, z: number) => this.physics.groundHeight(x, z, road.y + 6) ?? road.y;
    let line = 'Welcome back. Carrying on where you left off';
    // (a boat or a helicopter never comes back on a road)
    const kind = r.vehicle && Object.hasOwn(VEHICLES, r.vehicle) && (VEHICLES[r.vehicle as VehicleKind].mode ?? 'car') === 'car' ? (r.vehicle as VehicleKind) : null;
    // never drop the car onto another one (that flings them both): try
    // further along the road either way until there is room
    const clear = (x: number, z: number) => this.vehicles.every((o) => !o.active || Math.hypot(o.phys.pos.x - x, o.phys.pos.z - z) > 6.5);
    let spot: { x: number; z: number } | null = null;
    if (kind) {
      for (const off of [0, 9, -9, 18, -18, 27, -27]) {
        const p = off === 0 ? road : this.world.nearestRoad(road.x + sx * off, road.z + cz * off);
        if (Number.isFinite(p.x) && clear(p.x, p.z)) {
          spot = { x: p.x, z: p.z };
          break;
        }
      }
    }
    if (kind && spot) {
      // her own car comes back as hers, upgrades and all
      const own = r.own ? this.save.shop.cars.find((c) => c.kind === kind) : undefined;
      const v = own ? this.spawnMine(own.kind, own.color, spot.x, ground(spot.x, spot.z) + 0.6, spot.z, yaw) : this.spawnVehicle(kind, spot.x, ground(spot.x, spot.z) + 0.6, spot.z, yaw);
      v.phys.readState();
      line = `Welcome back. Your ${v.spec.name} is right here`;
      // stand on the driver's side (right-hand drive), clear of the body
      const side = v.spec.body[0] + 1.3;
      const hx = spot.x - cz * side;
      const hz = spot.z + sx * side;
      this.hero.placeFeet(hx, ground(hx, hz), hz);
    } else {
      this.hero.placeFeet(road.x, ground(road.x, road.z), road.z);
    }
    this.hero.facing = yaw;
    if (Number.isFinite(r.time)) {
      this.sky.setTime(r.time);
      this.sky.updateEnv(this.renderer, this.scene, true);
    }
    return line;
  }

  /** Where she is right now, for the next session. */
  private captureResume(): void {
    if (!this.playing || this.opts.level !== 'city') return;
    const h = this.hero;
    const v = h.state === 'driving' || h.state === 'entering' ? h.vehicle : null;
    const pos = v ? v.phys.pos : h.pos;
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const sea = this.world.seaLevel;
    if (sea !== null && pos.y < sea - 0.5) return; // in the drink: keep the last dry spot
    if (v?.craft) return; // out at sea or up in the air: likewise
    this.save.resume = {
      x: pos.x,
      z: pos.z,
      facing: v ? Math.atan2(v.phys.fwd.x, v.phys.fwd.z) : h.facing,
      time: this.sky.time,
      vehicle: v && !v.wrecked ? v.kind : null,
      ...(v?.owned ? { own: true } : {}),
    };
  }

  /** Write the save now (autosave, page hidden or closing, Play). */
  persist(reason: string): boolean {
    if (this.replaced) return false;
    this.captureResume();
    const ok = writeSave(this.save);
    this.autosaveT = 0;
    this.events.emit('saved', { reason, ok });
    return ok;
  }

  /** Event-driven saves (cash, chips, records, settings). */
  private write(): void {
    if (!this.replaced) writeSave(this.save);
  }

  /** Load a save code from another device; reloads the page on success. */
  private loadCode(code: string): boolean {
    const data = importCode(code, this.save.settings);
    if (!data) return false;
    if (!writeSave(data)) return false;
    this.replaced = true;
    setTimeout(() => location.reload(), 250);
    return true;
  }

  private skipTime(): void {
    this.sky.setTime(this.sky.time + WORLD.timeSkip);
    this.sky.updateEnv(this.renderer, this.scene, true);
    this.events.emit('toast', { text: `Time: ${this.sky.clock()}`, ms: 1200 });
    this.events.emit('time:skip', { time: this.sky.time });
  }

  // ---- loop -------------------------------------------------------------

  private fixed(dt: number): void {
    this.input.beginStep();
    this.simTime += dt;
    const hero = this.hero;
    if (this.playing) {
      hero.fixedUpdate(dt);
      const v = hero.vehicle;
      if (v && hero.state === 'driving') {
        this.drivePlayerVehicle(v);
        if (this.challenges.holding) {
          // the countdown: on the line, going nowhere
          const p = v.phys.input;
          p.throttle = 0;
          p.brake = 0;
          p.boost = false;
          // the handbrake is Space, which in an aircraft would be climbing
          p.handbrake = !v.craft;
        }
      }
      if (this.input.pressed('reset')) this.unstick();
    }
    this.life.fixedBefore(dt);
    for (const v of this.vehicles) v.beforeStep(dt);
    this.physics.step();
    for (const v of this.vehicles) v.afterStep();
    hero.afterStep();
    this.life.fixedAfter(dt);
    this.drainImpacts();
    if (this.playing) {
      this.checkWater(dt);
      this.challenges.step(dt);
      this.stores.step(dt);
      this.tendCraft(dt);
    }
  }

  /**
   * Once a second: a boat or aircraft left wrecked, sunk or aground goes back
   * home once she is well away from both, so there is always one to find; and
   * an aircraft at the edge of the map says why it is turning round.
   */
  private tendCraft(dt: number): void {
    this.craftTimer -= dt;
    if (this.craftTimer > 0) return;
    this.craftTimer = 1;
    const mine = this.hero.state === 'driving' ? this.hero.vehicle : null;
    if (mine?.phys.turningBack && this.simTime - this.turnBackToastAt > 8) {
      this.turnBackToastAt = this.simTime;
      this.events.emit('toast', { text: 'Edge of the map: turning back', ms: 2200 });
    }
    const sea = this.world.seaLevel ?? -1e9;
    const hp = mine ? mine.phys.pos : this.hero.pos;
    const far = (x: number, z: number) => Math.hypot(x - hp.x, z - hp.z) > 90;
    for (const [v, home] of this.homes) {
      if (v === mine || v.driver || v.burning > 0) continue;
      const p = v.phys.pos;
      const lost = v.wrecked || (v.spec.mode === 'boat' ? this.world.heightAt(p.x, p.z) > sea - 0.6 : p.y < sea - 1);
      if (!lost || !far(p.x, p.z) || !far(home.x, home.z)) continue;
      v.repair();
      v.place(home.x, home.y, home.z, home.yaw);
    }
  }

  /** Into the sea: a moment to enjoy the splash, then back on the road. */
  private checkWater(dt: number): void {
    const sea = this.world.seaLevel;
    if (sea === null) return;
    const hero = this.hero;
    const v = hero.vehicle;
    const y = v ? v.phys.pos.y : hero.pos.y;
    const under = v ? y < sea - 0.6 : y < sea - 1.1;
    this.wetTime = under ? this.wetTime + dt : 0;
    if (this.wetTime > (v ? 1.6 : 1.0)) {
      this.wetTime = 0;
      this.unstick();
      this.events.emit('toast', { text: 'Fished out by the harbour master', ms: 2200 });
    }
    for (const o of this.vehicles) {
      if (o === v || !o.active) continue;
      o.phys.readState();
      if (o.phys.pos.y < sea - 3) this.resetVehicle(o);
    }
  }

  private drivePlayerVehicle(v: Vehicle): void {
    const inp = this.input;
    const p = v.phys.input;
    if (this.challenges.bot && this.challenges.phase === 'running') {
      this.challenges.drive(v);
      return;
    }
    if (this.autopilot) {
      this.driveAuto(v);
      return;
    }
    p.throttle = inp.throttle;
    p.brake = inp.brake;
    p.steer = inp.moveX;
    p.handbrake = inp.held('jump');
    p.boost = inp.held('sprint');
    if (inp.pressed('dance')) {
      v.headlightsOn = !v.headlightsOn;
      this.events.emit('toast', { text: v.headlightsOn ? 'Headlights on' : 'Headlights off', ms: 1200 });
    }
  }

  /** Random but purposeful driving: weaves, drifts, boosts, unsticks itself. */
  private driveAuto(v: Vehicle): void {
    const dt = 1 / 60;
    this.autoT += dt;
    const t = this.autoT;
    const p = v.phys.input;
    const sp = v.phys.speed;
    this.autoStuck = sp < 1.5 ? this.autoStuck + dt : 0;
    if (this.autoStuck > 2.5 && this.autoReverse <= 0) this.autoReverse = 1.4;
    if (this.autoStuck > 7) {
      this.resetVehicle(v);
      this.autoStuck = 0;
    }
    if (this.autoReverse > 0) {
      this.autoReverse -= dt;
      p.throttle = 0;
      p.brake = 1;
      p.steer = Math.sin(t * 3) > 0 ? 1 : -1;
      p.handbrake = false;
      p.boost = false;
      return;
    }
    p.throttle = 1;
    p.brake = 0;
    p.steer = Math.max(-1, Math.min(1, Math.sin(t * 0.7) * 0.8 + Math.sin(t * 2.3 + 1) * 0.4));
    p.handbrake = Math.sin(t * 0.37) > 0.93;
    p.boost = Math.sin(t * 0.21) > 0.6;
  }

  private drainImpacts(): void {
    this.physics.eventQueue.drainContactForceEvents((e) => {
      const a = vehicleColliders.get(e.collider1());
      const b = vehicleColliders.get(e.collider2());
      const v = a ?? b;
      if (!v) return;
      const other = a ? e.collider2() : e.collider1();
      if (this.world.props?.contact(other, v.phys.preVel, v.driver === 'player')) {
        // the lamp gives way: keep most of the speed instead of stopping dead
        const pv = v.phys.preVel;
        v.phys.body.setLinvel({ x: pv.x * 0.75, y: pv.y * 0.75, z: pv.z * 0.75 }, true);
        if (v.driver === 'player') this.cam.shake(0.5);
        return;
      }
      const intensity = e.maxForceMagnitude() / (v.spec.mass * 60);
      const isPlayer = v.driver === 'player' || (a?.driver === 'player') || (b?.driver === 'player');
      this.events.emit('vehicle:impact', { vehicleId: v.id, position: v.phys.pos, intensity, isPlayer });
      if (isPlayer && intensity > 0.3) this.cam.shake(Math.min(0.8, intensity * 0.25));
      // crash damage, at most a few times a second per car
      // a 25 mph wall costs about a third of a car; big smashes are the point
      if (intensity > 2.5) {
        for (const c of [a, b]) {
          if (!c) continue;
          const last = this.hurtAt.get(c) ?? -1;
          if (this.simTime - last < 0.25) continue;
          this.hurtAt.set(c, this.simTime);
          this.life.combat.damageVehicle(c, Math.min(45, (intensity - 2.5) * 3.5), isPlayer && c.driver !== 'player');
          if (c.driver === 'player') this.life.hurtHero(Math.min(20, Math.max(0, intensity - 6) * 1.5));
        }
      }
    });
  }

  private frame(dt: number, alpha: number): void {
    this.input.beginFrame();
    this.frameCount++;
    this.lastFrameDt = dt;
    this.handleUiKeys();
    if (!this.loop.paused) this.quality.sample(dt, this.playing);

    // cars far off are a few pixels each but a draw call each: skip them
    const eye = this.cam.camera.position;
    const reach = this.vehicleDraw * zoomOf(this.cam.camera);
    for (const v of this.vehicles) {
      if (!v.active) continue;
      const far = !v.craft && v.driver !== 'player' && (v.phys.pos.x - eye.x) ** 2 + (v.phys.pos.z - eye.z) ** 2 > reach * reach;
      v.setCulled(far);
      v.render(alpha);
    }
    const hero = this.hero;
    hero.render(alpha);
    this.heroModel.update(dt, hero.anim(), hero.vehicle);
    this.chute.update(dt, hero.chute, hero.facing, hero.flaring);
    if (this.playing) {
      this.dog.update(dt);
      this.scout.update(dt, this.loop.paused ? 0 : dt * this.loop.timeScale);
    }
    if (!this.loop.paused) {
      const feet = hero.renderPos;
      this.strays.update(dt * this.loop.timeScale, {
        hero: {
          x: feet.x,
          y: feet.y - hero.footOffset,
          z: feet.z,
          facing: hero.facing,
          speed: Math.hypot(hero.vel.x, hero.vel.z),
          onFoot: this.playing && hero.state === 'foot',
        },
        dog: this.playing && this.dog.mode === 'follow' ? this.dog.pos : null,
        cars: this.vehicles,
        camera: this.cam.camera.position,
        rightTaken: this.playing && this.scout.withHer && hero.state === 'foot',
      });
    }

    if (this.photo) this.updatePhoto(dt);

    // Optional mouse look
    const drag = this.input.takeDrag();
    const pad = this.input.lookX !== 0 || this.input.lookY !== 0;
    if (!this.photo && (this.save.settings.mouseLook || drag.touch) && (drag.x !== 0 || drag.y !== 0 || drag.wheel !== 0 || pad)) {
      this.cam.look(drag.x * 0.0042 + this.input.lookX * dt * 2.5, drag.y * 0.003 + this.input.lookY * dt * 1.5, drag.wheel);
    }

    const v = hero.vehicle;
    if (this.cam.updateOverride(dt)) {
      // fixed camera for screenshots
    } else if (!this.playing) {
      this.cam.updateTitle(dt);
    } else if (v && (hero.state === 'driving' || hero.state === 'entering')) {
      const p = v.phys;
      this.cam.updateCar(dt, {
        pos: v.renderPos,
        fwd: p.fwd,
        vel: p.vel,
        speed: p.speed,
        forwardSpeed: p.forwardSpeed,
        boosting: p.boosting,
        size: v.spec.body[2],
        lookBack: hero.state === 'driving' && this.input.held('lookBack'),
      });
    } else {
      this.cam.updateFoot(dt, {
        pos: hero.renderPos,
        facing: hero.facing,
        moving: Math.hypot(hero.vel.x, hero.vel.z) > 1,
        speed: Math.hypot(hero.vel.x, hero.vel.z),
        gliding: hero.chute,
      });
    }

    // never let the chase camera sink: the sea surface is one-sided
    const sea = this.world.seaLevel;
    const camPos = this.cam.camera.position;
    if (sea !== null && camPos.y < sea + 0.6 && this.world.heightAt(camPos.x, camPos.z) < sea + 0.6) {
      camPos.y = sea + 0.6;
      this.cam.camera.updateMatrixWorld();
    }

    _focus.copy(this.playing ? hero.renderPos : this.cam.camera.position);
    if (!this.playing) _focus.y = 0;
    this.sky.update(this.loop.paused ? 0 : dt * this.loop.timeScale, _focus, this.cam.camera.position);
    this.sky.updateEnv(this.renderer, this.scene);
    // distance shapes follow the camera (the photo camera roams 80 m from her)
    this.world.update(dt, this.sky.time, camPos.x, camPos.z, zoomOf(this.cam.camera));
    if (this.zooAnimals) {
      const feet = hero.renderPos;
      this.zooAnimals.update(this.loop.paused ? 0 : dt * this.loop.timeScale, {
        hero: { x: feet.x, y: feet.y - hero.footOffset, z: feet.z, onFoot: this.playing && hero.state === 'foot' },
        cars: this.vehicles,
        camera: this.cam.camera,
        range: ZOO_RANGE[this.quality.tier] * zoomOf(this.cam.camera),
      });
    }
    if (!this.loop.paused) this.life.frame(dt * this.loop.timeScale, alpha);
    this.hud.update(dt);
    this.feel.update(dt * this.loop.timeScale, this.loop.paused, this.playing);

    if (this.playing && !this.photo) {
      this.updateStunts();
      this.updateHud(dt);
    }
    this.challenges.animate(dt);
    this.stores.setShown(this.challenges.phase === 'idle');
    this.stores.animate(dt);
    this.updateMinimap();
    this.touch.setMode(this.touchMode());
    this.touch.setCraft(this.hero.state === 'driving' && this.hero.vehicle ? (this.hero.vehicle.spec.mode ?? 'car') : 'car');
    this.hud.touch = this.touch.active;
    if (this.playing && !this.loop.paused && !this.photo) {
      const moving = this.moving();
      this.stats.frame(dt * this.loop.timeScale, moving);
      this.rank.frame(dt, moving?.mode === 'drive' ? Math.abs(moving.speed) * dt * this.loop.timeScale : 0);
      this.autosaveT += dt;
      if (this.autosaveT > 15) this.persist('auto');
    }
    this.post.setNight(this.sky.night);
    wheelPool.flush(this.cam.camera);
    this.renderer.info.reset();
    this.post.render(dt);
    if (this.photo?.save) this.savePhoto();
    this.updateDebug(dt);
  }

  private touchMode(): TouchMode {
    if (!this.playing || this.mapOpen) return 'off';
    if (this.photo) return 'photo';
    const h = this.hero;
    return h.vehicle && (h.state === 'driving' || h.state === 'entering') ? 'car' : 'foot';
  }

  /** What she is doing, for distance and top speed. */
  private moving(): { mode: 'drive' | 'foot'; speed: number } | null {
    const h = this.hero;
    if (h.state === 'driving' && h.vehicle) return { mode: 'drive', speed: h.vehicle.phys.speed };
    if (h.state === 'foot') return { mode: 'foot', speed: Math.hypot(h.vel.x, h.vel.z) };
    return null;
  }

  get mapMode(): boolean {
    return this.mapOpen;
  }

  /** M: the town map. The world waits while it is open. */
  private setMap(on: boolean): void {
    if (on) {
      this.explored = true;
      if (!this.map) {
        this.map = this.buildMap();
        if (this.map) this.map.onTap = () => this.setMap(false);
      }
      if (!this.map) return;
      this.mapOpen = true;
      this.loop.paused = true;
      this.input.clear();
      this.hud.setVisible(false);
      this.map.show(this.mapLive());
    } else {
      this.mapOpen = false;
      this.map?.hide();
      this.loop.paused = false;
      this.hud.setVisible(true);
    }
  }

  private buildMap(): CityMap | null {
    if (!this.world.roads) return null;
    return new CityMap(this.uiRoot, this.mapData());
  }

  /** The town as the maps draw it, worked out once and shared. */
  private mapData(): MapData {
    if (this.mapDataCache) return this.mapDataCache;
    const w = this.world;
    const lm = w.landmarks;
    const place = (k: string, name: string, big: boolean, dx = 0, dz = 0) => (lm[k] ? [{ name, x: lm[k].x + dx, z: lm[k].z + dz, big }] : []);
    const places = [
      ...place('front', DISTRICTS.front.name, true, 0, -14),
      ...place('steps', DISTRICTS.steps.name, true),
      ...place('market', DISTRICTS.market.name, true),
      ...place('docks', DISTRICTS.docks.name, true, 0, 30),
      ...place('lighthouse', DISTRICTS.head.name, true, 20, -40),
      ...place('pierEnd', 'The Pier', false, 0, 14),
      ...place('bigWheel', 'Big Wheel', false, 22, 0),
      ...place('launch', 'Jumpers Point', false, 0, -16),
      ...place('crane', 'The Quay', false, -46, 60),
      ...(w.ship ? [{ name: 'Big Biscuit', x: (SHIP.stern + SHIP.tip) / 2, z: SHIP.z1 + 12, big: false }] : []),
      ...place('downs', DISTRICTS.downs.name, true, 0, -88),
      ...('farm' in w ? [{ name: 'Hollin Farm', x: (FARM_YARD.x0 + FARM_YARD.x1) / 2, z: (FARM_YARD.z0 + FARM_YARD.z1) / 2, big: false }] : []),
      ...place('notch', 'The Notch', false, 34, 0),
      ...place('runway', 'Airfield', false, 170, 36),
      ...place('highwater', DISTRICTS.city.name, true, 0, -10),
      ...place('camp', DISTRICTS.camp.name, true, 0, 0),
      ...place('highBridge', 'The High Bridge', false, 92, -30),
      ...place('waterfront', 'The Waterfront', false, 0, 6),
      ...place('highwater', 'Gull Park', false, 80, -72),
      ...place('zooPlaza', DISTRICTS.zoo.name, true, 82, 134),
      ...place('safari', 'Safari Plains', false, -48, 84),
      ...place('harbourBridge', 'The Harbour Bridge', false, 92, 16),
      ...place('zooBridge', 'The Zoo Bridge', false, 16, 52),
    ];
    this.mapDataCache = {
      bounds: w.bounds,
      seaLevel: w.seaLevel,
      heightAt: (x, z) => w.heightAt(x, z),
      roads: (w.roads?.roads ?? []).map((r) => ({ name: r.def.name, kind: r.def.kind, half: r.half, closed: r.closed, pts: r.pts })),
      lots: w.lots ?? [],
      places,
      ramps: w.ramps ?? [],
      helipads: w.vehicleSpawns.filter((s) => s.kind === 'kestrel').map((s) => ({ x: s.pose.x, z: s.pose.z })),
      moorings: w.vehicleSpawns.filter((s) => s.kind === 'skipjack').map((s) => ({ x: s.pose.x, z: s.pose.z })),
      runways: w.roads ? [AIRFIELD.runway] : [],
      planes: w.vehicleSpawns.filter((s) => s.kind === 'puffin').map((s) => ({ x: s.pose.x, z: s.pose.z, yaw: s.pose.yaw })),
      areas: [...(this.zooAnimals ? zooAreas() : []), ...('farm' in w ? farmAreas() : [])],
    };
    return this.mapDataCache;
  }

  /** The corner map: only while she is out in the world with nothing over it. */
  private updateMinimap(): void {
    const mm = this.minimap;
    if (!mm) return;
    const show = this.playing && !this.photo && !this.mapOpen && !this.pause.open && this.save.settings.minimap;
    mm.setVisible(show);
    if (!show || this.loop.paused) return;
    const w = this.waypoint;
    if (w) {
      const p = this.hero.vehicle && this.hero.state === 'driving' ? this.hero.vehicle.phys.pos : this.hero.pos;
      if (Math.hypot(p.x - w.x, p.z - w.z) < 14) this.waypoint = null;
    }
    mm.update(this.minimapLive(), this.cam.yaw);
  }

  /** Just what the minimap draws, written into one reused object. */
  private minimapLive(): MapLive {
    const live = this.mmLive;
    const h = this.hero;
    const v = h.state === 'driving' ? h.vehicle : null;
    const pos = v ? v.phys.pos : h.pos;
    live.hero.x = pos.x;
    live.hero.z = pos.z;
    live.hero.facing = v ? Math.atan2(v.phys.fwd.x, v.phys.fwd.z) : h.facing;
    const police = this.mmPolice;
    let n = 0;
    if (this.life.wanted.level > 0) {
      for (const o of this.vehicles) {
        if (!o.active || o.driver !== 'ai' || (o.kind !== 'police' && o.kind !== 'warden')) continue;
        const p = (police[n] ??= { x: 0, z: 0 });
        p.x = o.phys.pos.x;
        p.z = o.phys.pos.z;
        n++;
      }
    }
    police.length = n;
    live.markers = this.challenges.mapMarkers();
    live.stores = this.challenges.active ? undefined : this.stores.list;
    live.waypoint = this.challenges.target ?? this.waypoint;
    return live;
  }

  /** From the Challenges screen: point the maps at a start ring. */
  private showWay(id: string): void {
    const c = this.challenges.list.find((x) => x.id === id);
    if (!c) return;
    this.waypoint = { x: c.start.x, z: c.start.z };
    this.events.emit('toast', { text: `${c.name}: follow the arrow on the map`, ms: 2600 });
  }

  private mapLive(): MapLive {
    const h = this.hero;
    const v = h.state === 'driving' ? h.vehicle : null;
    const pos = v ? v.phys.pos : h.pos;
    const chips = this.life.chips;
    const found = new Set(this.save.chips);
    const heat = this.life.wanted.level;
    return {
      hero: { x: pos.x, z: pos.z, facing: v ? Math.atan2(v.phys.fwd.x, v.phys.fwd.z) : h.facing },
      chips: chips.spots.filter((s) => found.has(s.id)).map((s) => ({ x: s.pos.x, z: s.pos.z })),
      chipCount: chips.count,
      chipTotal: chips.total,
      police:
        heat > 0
          ? this.vehicles.filter((o) => o.active && o.driver === 'ai' && (o.kind === 'police' || o.kind === 'warden')).map((o) => ({ x: o.phys.pos.x, z: o.phys.pos.z }))
          : [],
      markers: this.challenges.mapMarkers(),
      stores: this.stores.list,
      waypoint: this.challenges.target ?? this.waypoint,
    };
  }

  get photoMode(): boolean {
    return this.photo !== null;
  }

  /** P: freeze the world and fly a camera round her; Enter saves a PNG. */
  private setPhoto(on: boolean): void {
    const inp = this.input;
    if (on) {
      const cam = this.cam.camera;
      const dir = cam.getWorldDirection(new Vector3());
      this.photo = {
        pos: cam.position.clone(),
        yaw: Math.atan2(dir.x, dir.z),
        pitch: Math.asin(Math.max(-1, Math.min(1, dir.y))),
        fov: cam.fov,
        save: false,
        exit: false,
      };
      this.loop.timeScale = 0;
      inp.enabled = false;
      inp.onRawKey = (code, down) => {
        if (!down || !this.photo) return;
        // leave on the next frame: leaving here would re-enable input mid-keypress and queue P again
        if (code === 'KeyP') this.photo.exit = true;
        else if (code === 'Enter') this.photo.save = true;
        else if (code === 'KeyH') this.hud.togglePhotoBar();
      };
      this.hud.setPhoto(true);
      // a still world is a quiet one
      this.audio.suspend();
      this.events.emit('photo', { on: true });
    } else {
      this.photo = null;
      this.cam.override = null;
      this.loop.timeScale = 1;
      inp.enabled = true;
      inp.onRawKey = null;
      this.hud.setPhoto(false);
      if (!this.pause.open) this.audio.resume();
      this.events.emit('photo', { on: false });
    }
  }

  private updatePhoto(dt: number): void {
    const ph = this.photo!;
    const inp = this.input;
    const key = (c: string) => (inp.key(c) ? 1 : 0);
    const drag = inp.takeDrag();
    ph.yaw -= drag.x * 0.004 + (key('ArrowRight') - key('ArrowLeft')) * dt * 1.3;
    ph.pitch -= drag.y * 0.003 - (key('ArrowUp') - key('ArrowDown')) * dt * 0.9;
    ph.pitch = Math.max(-1.45, Math.min(1.45, ph.pitch));
    ph.fov = Math.max(18, Math.min(95, ph.fov + (key('KeyX') - key('KeyZ')) * dt * 30 + drag.wheel * 0.02));
    const sp = (inp.key('ShiftLeft') || inp.key('ShiftRight') ? 18 : 6) * dt;
    const fwd = Math.max(-1, Math.min(1, key('KeyW') - key('KeyS') + inp.stickY));
    const side = Math.max(-1, Math.min(1, key('KeyD') - key('KeyA') + inp.stickX));
    const up = key('KeyE') + key('Space') - key('KeyQ');
    const sy = Math.sin(ph.yaw);
    const cy = Math.cos(ph.yaw);
    // one axis at a time, stopping short of walls, roofs and decks, so the
    // camera slides along them instead of passing through
    const move = (axis: 0 | 1 | 2, d: number) => {
      if (d === 0) return;
      const s = Math.sign(d);
      const hit = this.physics.rayDistance(ph.pos.x, ph.pos.y, ph.pos.z, axis === 0 ? s : 0, axis === 1 ? s : 0, axis === 2 ? s : 0, Math.abs(d) + 0.4, GROUPS.groundRay);
      const go = hit < 0 ? Math.abs(d) : Math.max(0, hit - 0.4);
      if (axis === 0) ph.pos.x += s * go;
      else if (axis === 1) ph.pos.y += s * go;
      else ph.pos.z += s * go;
    };
    move(0, (sy * fwd - cy * side) * sp);
    move(2, (cy * fwd + sy * side) * sp);
    move(1, up * sp);
    // stay within reach of her, above the ground and the sea
    const h = this.hero.renderPos;
    const dx = ph.pos.x - h.x;
    const dz = ph.pos.z - h.z;
    const d = Math.hypot(dx, dz);
    if (d > 80) {
      ph.pos.x = h.x + (dx / d) * 80;
      ph.pos.z = h.z + (dz / d) * 80;
    }
    const floor = Math.max(this.world.heightAt(ph.pos.x, ph.pos.z), this.world.seaLevel ?? -1e9) + 0.4;
    ph.pos.y = Math.max(floor, Math.min(h.y + 60, ph.pos.y));
    const cp = Math.cos(ph.pitch);
    this.cam.override = {
      pos: [ph.pos.x, ph.pos.y, ph.pos.z],
      look: [ph.pos.x + sy * cp, ph.pos.y + Math.sin(ph.pitch), ph.pos.z + cy * cp],
      fov: ph.fov,
    };
  }

  /** Grab the frame just drawn (before the browser clears it) as a download. */
  private savePhoto(): void {
    const ph = this.photo!;
    ph.save = false;
    const canvas = this.renderer.domElement;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
      const name = `smal-joyride-${stamp}.png`;
      const download = () => {
        const a = document.createElement('a');
        a.download = name;
        a.href = URL.createObjectURL(blob);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      };
      // on a phone the share sheet can put it straight into Photos
      const file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
      if (this.touch.active && file && navigator.canShare?.({ files: [file] })) {
        navigator.share({ files: [file], title: 'Smal Joyride' }).catch((err: unknown) => {
          if ((err as { name?: string })?.name !== 'AbortError') download();
        });
      } else download();
    }, 'image/png');
    this.save.stats.photos++;
    this.audio.play('click', { volume: 0.8 });
    this.hud.photoFlash();
  }

  /** Big air: a moment of slow motion, then distance and airtime on landing. */
  private updateStunts(): void {
    const hero = this.hero;
    const v = hero.state === 'driving' ? hero.vehicle : null;
    const a = this.air;
    // flying a helicopter is not a stunt
    if (!v || this.loop.paused || v.craft) {
      a.t = 0;
      this.loop.timeScale = 1;
      return;
    }
    const p = v.phys;
    if (p.groundedCount === 0) {
      if (a.t === 0) {
        a.t0 = this.simTime;
        a.x = p.pos.x;
        a.z = p.pos.z;
        a.peak = 0;
        a.speed = p.speed;
      }
      // airtime in game seconds, so slow motion and slow frames do not inflate it
      a.t = Math.max(1e-6, this.simTime - a.t0);
      const ground = this.world.heightAt(p.pos.x, p.pos.z);
      const sea = this.world.seaLevel ?? -1e9;
      a.peak = Math.max(a.peak, p.pos.y - Math.max(ground, sea));
      // slow motion for real air, never for long
      const big = a.t > 0.45 && a.peak > 3.2 && a.speed > 14;
      this.loop.timeScale = big && a.t < 2.2 ? 0.5 : 1;
      return;
    }
    this.loop.timeScale = 1;
    if (a.t > 0.85) {
      const dist = Math.hypot(p.pos.x - a.x, p.pos.z - a.z);
      const best = this.save.bestJump;
      const record = dist > best.distance;
      if (record) {
        best.distance = dist;
        best.airtime = Math.max(best.airtime, a.t);
        this.write();
      }
      const bonus = Math.round(dist * 2 + a.t * 20);
      this.life.addMoney(bonus);
      this.events.emit('stunt:land', { distance: dist, airtime: a.t, best: record });
      this.events.emit('toast', {
        text: `${record ? 'New best! ' : ''}${dist.toFixed(0)} m jump, ${a.t.toFixed(1)} s air  +$${bonus}`,
        ms: 2400,
        tone: 'good',
      });
    }
    a.t = 0;
  }

  private handleUiKeys(): void {
    const inp = this.input;
    if (inp.consumeTap('debug')) this.showDebug = !this.showDebug;
    if (!this.playing) return;
    if (this.photo) {
      if (inp.consumeTap('pause') || this.photo.exit) this.setPhoto(false);
      return;
    }
    if (this.mapOpen) {
      if (inp.consumeTap('map') || inp.consumeTap('pause')) this.setMap(false);
      return;
    }
    if (inp.consumeTap('pause')) this.setPaused(!this.pause.open);
    if (this.pause.open) return;
    if (inp.consumeTap('map')) {
      this.setMap(true);
      return;
    }
    if (inp.consumeTap('photo')) {
      this.setPhoto(true);
      return;
    }
    if (inp.consumeTap('time')) this.skipTime();
    if (inp.consumeTap('help')) this.hud.toggleHints();
    // guns: V swaps to the next one she owns, 1 to 6 pick one
    if (inp.consumeTap('swap')) this.equipGun(nextGun(this.save.shop), true);
    const keys = ['gun1', 'gun2', 'gun3', 'gun4', 'gun5', 'gun6'] as const;
    keys.forEach((k, i) => {
      if (!inp.consumeTap(k)) return;
      const g = ownedGuns(this.save.shop)[i];
      if (g) this.equipGun(g.id, true);
    });
  }

  // ---- the shops ----------------------------------------------------------------

  /** She has stopped at a shop: it opens in place of the pause menu. */
  private openStore(s: Store): void {
    this.loop.paused = true;
    this.pause.showStore(s);
    this.input.clear();
    this.audio.play('chip', { volume: 0.6, pitch: 0.9 });
  }

  /** Buy something in a shop. Returns null when done, or why not. */
  private buy(p: Purchase): string | null {
    const r = buyItem(this.save, p);
    if (!r.ok) return r.reason;
    this.save.stats.cashSpent += r.price;
    this.audio.play('cash', { volume: 0.9 });
    let name = '';
    if (p.kind === 'gun') {
      this.heroModel.setGun(gunById(p.id));
      name = gunById(p.id).name;
    } else if (p.kind === 'outfit') {
      this.applyOutfit();
      name = outfitById(p.id).name;
    } else if (p.kind === 'vest') name = 'Body armour';
    else if (p.kind === 'car') {
      // it is waiting outside
      this.callCar(this.save.shop.cars.length - 1, false);
      name = `${VEHICLES[p.car].name}: it is parked outside`;
    } else {
      this.retuneMyCar();
      name = 'Upgrade fitted to all her cars';
    }
    this.events.emit('toast', { text: `Bought: ${name}`, ms: 2600, tone: 'good' });
    this.write();
    return null;
  }

  /** Carry a gun she owns. */
  equipGun(id: string, announce = false): void {
    const s = this.save.shop;
    if (!s.guns.includes(id)) return;
    const changed = s.gun !== id;
    s.gun = id;
    this.heroModel.setGun(gunById(id));
    if (announce && changed) this.events.emit('toast', { text: gunById(id).name, ms: 1200 });
    if (changed) this.write();
  }

  /** Change into an outfit she owns. */
  wear(id: string): void {
    const s = this.save.shop;
    if (!s.outfits.includes(id) || s.outfit === id) return;
    s.outfit = id;
    this.applyOutfit();
    this.write();
  }

  /** Rebuild her in the outfit she has on. */
  private applyOutfit(): void {
    const old = this.heroModel;
    const next = createHeroModel(outfitLook(SMAL_LOOK, this.save.shop.outfit));
    next.setGun(gunById(this.save.shop.gun));
    next.root.position.copy(old.root.position);
    next.root.rotation.copy(old.root.rotation);
    old.root.removeFromParent();
    old.dispose();
    this.hero.root.add(next.root);
    this.heroModel = next;
  }

  /** One of her cars, tuned with whatever upgrades she has fitted. */
  private spawnMine(kind: VehicleKind, color: number, x: number, y: number, z: number, yaw: number): Vehicle {
    const v = new Vehicle(this.physics, kind, x, y, z, yaw, color, tunedSpec(kind, this.save.shop.upgrades));
    v.owned = true;
    v.armour = armourScale(this.save.shop.upgrades);
    this.vehicles.push(v);
    this.scene.add(v.root);
    this.myCar = v;
    return v;
  }

  /** Upgrades bought: the car of hers that is out gets them at once. */
  private retuneMyCar(): void {
    const v = this.myCar;
    if (!v || !v.active) return;
    Object.assign(v.spec, tunedSpec(v.kind, this.save.shop.upgrades));
    v.armour = armourScale(this.save.shop.upgrades);
  }

  /** Take a vehicle out of the world for good. */
  private removeVehicle(v: Vehicle): void {
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
    v.root.removeFromParent();
    v.dispose(this.physics);
  }

  /**
   * Bring one of her cars round: parked on the nearest road beside her,
   * repaired and upgraded. The car of hers that was out before goes back to
   * the garage (unless she is sitting in it).
   */
  callCar(index: number, close: boolean): void {
    const c = this.save.shop.cars[index];
    if (!c || !this.playing) return;
    const old = this.myCar;
    if (old && this.hero.vehicle !== old) this.removeVehicle(old);
    this.myCar = null;
    const h = this.hero;
    const at = h.state === 'driving' && h.vehicle ? h.vehicle.phys.pos : h.pos;
    const road = this.world.nearestRoad(at.x, at.z);
    let yaw = road.yaw;
    const sx = Math.sin(yaw);
    const cz = Math.cos(yaw);
    // the first clear spot along the road, either way
    const clear = (x: number, z: number) =>
      this.vehicles.every((o) => !o.active || Math.hypot(o.phys.pos.x - x, o.phys.pos.z - z) > 6.5) && Math.hypot(at.x - x, at.z - z) > 3;
    let spot = { x: road.x + sx * 6, z: road.z + cz * 6 };
    for (const off of [6, -6, 12, -12, 18, -18, 26, -26]) {
      const p = this.world.nearestRoad(road.x + sx * off, road.z + cz * off);
      if (Number.isFinite(p.x) && clear(p.x, p.z)) {
        spot = { x: p.x, z: p.z };
        yaw = p.yaw;
        break;
      }
    }
    const y = this.physics.groundHeight(spot.x, spot.z, road.y + 6) ?? road.y;
    const v = this.spawnMine(c.kind, c.color, spot.x, y + 0.6, spot.z, yaw);
    v.phys.readState();
    if (close) {
      this.setPaused(false);
      this.waypoint = { x: spot.x, z: spot.z };
      this.events.emit('toast', { text: `Your ${v.spec.name} is parked just here`, ms: 2600, tone: 'good' });
    }
  }

  private updateHud(dt: number): void {
    this.hud.setChallenge(this.challenges.panel());
    this.hud.setRank(this.rank.info);
    const hero = this.hero;
    const v = hero.vehicle;
    const inp = this.input;
    const driving = !!v && hero.state === 'driving';
    const tip = this.coach.update(dt, {
      active: this.playing && !this.loop.paused && !this.photo && !this.mapOpen,
      touch: this.hud.touch,
      mode: driving ? ((v.spec.mode ?? 'car') as CoachMode) : 'foot',
      speed: driving ? v.phys.speed : 0,
      // held on the line by a countdown is not stuck
      throttle: (inp.throttle > 0 || inp.moveY > 0.5) && !this.challenges.holding,
      upsideDown: driving && v.phys.up.y < 0.3,
      enterTapped: inp.tapped('enter'),
      canEnter: !!hero.enterCandidate(),
      explored: this.explored,
      heat: this.life.wanted.level,
      input: inp.moveX !== 0 || inp.moveY !== 0 || performance.now() - inp.lastActive < 250,
      unbound: inp.unbound,
    });
    if (v && hero.state === 'driving') {
      this.hud.setVehicle(v.spec.name, this.audio.stationName);
      this.hud.setSpeed(v.phys.speed, v.phys.boostFuel / 3);
      this.hud.setPrompt(this.challenges.prompt || this.stores.prompt || this.flyHelp(v) || tip);
      this.hud.updateHints(dt, v.spec.mode === 'heli' || v.spec.mode === 'plane' ? v.spec.mode : 'car');
    } else {
      this.hud.setVehicle(null);
      const c = hero.enterCandidate();
      const lifePrompt = this.life.promptHtml;
      const verb = c && c.driver === 'ai' ? 'Pull out the driver of the' : c?.wrecked ? '' : 'Take the';
      // a start ring she is standing in says so before any nearby car does
      const carLine = c && verb ? (c.owned && c.driver !== 'ai' ? `<kbd>F</kbd> Get in your ${c.spec.name}` : `<kbd>F</kbd> ${verb} ${c.spec.name}`) : '';
      const chuteLine = hero.chuteReady
        ? '<kbd>Space</kbd> Open the parachute'
        : hero.chute && hero.chuteTime < 6
          ? '<kbd>WASD</kbd> steer, hold <kbd>Space</kbd> to slow down'
          : '';
      // a tip (seven seconds, only when she is struggling) goes before a ring's name, but not before a car she can take
      // up in the ship's wheelhouse: E sounds the horn
      const hornLine = this.world.ship?.inWheelhouse(hero.pos.x, hero.pos.y - hero.footOffset, hero.pos.z) ? '<kbd>E</kbd> Sound the horn' : '';
      // close to a cat or a dog: E pets it rather than shoving the air
      const stray = hero.state === 'foot' && hero.grounded && hero.petting <= 0 ? this.strays.petTarget(hero.pos.x, hero.pos.y - hero.footOffset, hero.pos.z, hero.facing) : null;
      const petLine = stray ? `<kbd>E</kbd> ${stray.kind === 'cat' ? 'Stroke' : 'Pet'} ${this.strays.label(stray)}` : '';
      if (hornLine && inp.tapped('interact') && this.simTime - this.hornAt > 2.8) {
        this.hornAt = this.simTime;
        this.audio.play('shipHorn');
      }
      this.hud.setPrompt(chuteLine || petLine || lifePrompt || hornLine || (carLine ? '' : tip) || this.challenges.prompt || this.stores.prompt || carLine);
      this.hud.updateHints(dt, 'foot');
      this.touch.glow('get-in', !!(c && verb));
      this.touch.glow('punch', lifePrompt.includes('<kbd>E</kbd>') || !!hornLine || !!petLine);
    }
  }

  /** E beside a cat or a dog: she kneels and pets it (true if there was one). */
  private petStray(): boolean {
    const h = this.hero;
    if (!this.strays || h.state !== 'foot') return false;
    const s = this.strays.petTarget(h.pos.x, h.pos.y - h.footOffset, h.pos.z, h.facing);
    if (!s) return false;
    // turn to it
    h.facing = Math.atan2(s.pos.x - h.pos.x, s.pos.z - h.pos.z);
    this.strays.pet(s, h.pos.x, h.pos.z, h.facing);
    return true;
  }

  /** Is this point inside the camera's view? */
  private onScreen(x: number, y: number, z: number): boolean {
    const c = this.cam.camera;
    this.frustumM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.frustumM);
    return this.frustum.containsPoint(this.frustumP.set(x, y, z));
  }

  /** A meow, a purr, a hiss or a woof, as loud as it is near; Biscuit has his say. */
  private straySound(kind: StraySound, s: Stray): void {
    const vol = Math.max(0, 1 - s.pos.distanceTo(this.cam.camera.position) / 45);
    if (vol > 0.03) this.audio.play(kind, { volume: vol, pitch: (s.kind === 'dog' ? 1.15 - s.scale * 0.25 : 1) * (0.94 + Math.random() * 0.12) });
    if ((kind === 'hiss' || kind === 'woof') && this.dog.mode === 'follow' && s.pos.distanceTo(this.dog.pos) < 7 && Math.random() < 0.7) this.dog.bark(0.55);
  }

  /** The first pet: a friend for life, saved, and some XP. */
  private madeFriend(s: Stray, n: number): void {
    if (!this.save.friends.includes(s.id)) this.save.friends.push(s.id);
    this.rank.award(XP.friend, 'New friend');
    this.events.emit('toast', { text: `${s.name} the ${s.coatName} ${s.kind} is your friend now (${n} of ${this.strays.count})`, ms: 3200, tone: 'good' });
    this.write();
  }

  /** A level up: a fanfare, the cash, and a new rank's outfit. */
  private levelUp(info: LevelInfo, rank: RankDef, newRank: boolean, reward: number): void {
    this.audio.play('levelup', { volume: 0.8 });
    const cash = `+$${reward.toLocaleString('en-GB')}`;
    if (info.stars > 0) this.hud.showLevelUp(info, 'STAR EARNED', `${rank.name} with ${info.stars} star${info.stars > 1 ? 's' : ''} · ${cash}`);
    else if (newRank) this.hud.showLevelUp(info, rank.name.toUpperCase(), `New rank · level ${info.level} · ${cash}`);
    else this.hud.showLevelUp(info, `LEVEL ${info.level}`, `${rank.name} · ${cash}`);
    const fit = OUTFITS.find((o) => o.level === info.level);
    if (fit) setTimeout(() => this.events.emit('toast', { text: `Unlocked: the ${fit.name} outfit at Sandy Bottoms`, ms: 4200, tone: 'good' }), 2400);
    this.persist('level');
  }

  /** In an aircraft: how to get it up, then for a few seconds how to fly it. */
  private flyHelp(v: Vehicle): string {
    const mode = v.spec.mode;
    if (mode !== 'plane' && mode !== 'heli') return '';
    const both = (keys: string, touch: string) => `<span class="keys-only">${keys}</span><span class="touch-only">${touch}</span>`;
    const p = v.phys;
    if (!p.flying) {
      this.airborneAt = -1;
      if (mode === 'heli') return both('Hold <kbd>Space</kbd> to lift off', 'Hold <kbd>Up</kbd> to lift off');
      if (p.forwardSpeed >= PLANE.rotate) return both('<kbd>Space</kbd> Take off!', '<kbd>Up</kbd> Take off!');
      return both('Hold <kbd>W</kbd> down the runway, then <kbd>Space</kbd> at 60 mph to take off', 'Hold <kbd>Faster</kbd>, then <kbd>Up</kbd> at 60 mph to take off');
    }
    if (this.airborneAt < 0) this.airborneAt = this.simTime;
    if (this.simTime - this.airborneAt > 9) return '';
    return mode === 'plane'
      ? both('<kbd>A</kbd> <kbd>D</kbd> bank, <kbd>Space</kbd> climb, <kbd>Shift</kbd> dive, <kbd>F</kbd> jump out', 'Steer with the stick, <kbd>Up</kbd> and <kbd>Down</kbd> to climb and dive')
      : both('<kbd>W</kbd> forward, <kbd>A</kbd> <kbd>D</kbd> turn, <kbd>Shift</kbd> down, <kbd>F</kbd> jump out', 'Steer with the stick, <kbd>Up</kbd> and <kbd>Down</kbd>');
  }

  private updateDebug(dt: number): void {
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    if (!this.showDebug) {
      this.hud.setDebug(null);
      return;
    }
    const info = this.renderer.info;
    const h = this.hero;
    const p = h.renderPos;
    this.hud.setDebug(
      [
        `fps ${this.fps.toFixed(0)}  frame ${(this.lastFrameDt * 1000).toFixed(1)} ms  script ${this.loop.frameTimeMs.toFixed(1)} ms`,
        `draw calls ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(1)}k`,
        `bodies ${this.physics.bodyCount()}  vehicles ${this.vehicles.length}`,
        `quality ${this.quality.setting}/${this.quality.tier}  px ${this.renderer.getPixelRatio().toFixed(2)}`,
        `pos ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}  ${h.state}`,
        `time ${this.sky.clock()}`,
      ].join('\n'),
    );
  }

  // ---- actions ----------------------------------------------------------

  setPaused(p: boolean): void {
    this.loop.paused = p;
    if (p) {
      this.pause.show();
      this.input.clear();
      this.audio.suspend();
    } else {
      this.pause.hide();
      this.audio.resume();
      this.renderer.domElement.focus({ preventScroll: true });
    }
  }

  /** R: reset the vehicle, or unstick her on foot. */
  unstick(): void {
    const hero = this.hero;
    const v = hero.vehicle;
    if (v) {
      this.resetVehicle(v);
      return;
    }
    // On foot: the nearest pavement is always a safe place to be.
    const p = hero.pos;
    const road = this.world.nearestRoad(p.x, p.z);
    hero.placeFeet(road.x, road.y, road.z);
    this.cam.snapBehind(hero.facing);
  }

  resetVehicle(v: Vehicle): void {
    const p = v.phys;
    p.readState();
    if (v.craft) {
      this.resetCraft(v);
      return;
    }
    const road = this.world.nearestRoad(p.pos.x, p.pos.z);
    // on the container ship there is no road, but the deck will do: upright where it is
    const aboard = !!this.world.ship?.onDeck(p.pos.x, p.pos.y, p.pos.z);
    const offRoad = !aboard && Math.hypot(road.x - p.pos.x, road.z - p.pos.z) > 8;
    const sea = this.world.seaLevel;
    const wet = sea !== null && p.pos.y < sea + 0.2;
    const heading = Math.atan2(p.fwd.x, p.fwd.z);
    if (offRoad || wet) {
      // Face along the road in whichever direction is closer to where we were heading.
      let yaw = road.yaw;
      const d = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading));
      if (Math.abs(d) > Math.PI / 2) yaw += Math.PI;
      v.place(road.x, road.y + 0.3, road.z, yaw);
    } else {
      const ground = this.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 3) ?? road.y;
      v.place(p.pos.x, ground + 0.3, p.pos.z, heading);
    }
    this.cam.snapBehind(Math.atan2(v.phys.fwd.x, v.phys.fwd.z));
    if (v === this.hero.vehicle) {
      // a reset is not a landing: a jump into the sea used to score the
      // distance to wherever the car was put back
      this.air.t = 0;
      this.loop.timeScale = 1;
    }
    this.events.emit('vehicle:reset', { vehicleId: v.id });
  }

  /**
   * A boat goes back the right way up where it is if it is still afloat, or
   * to the nearest mooring if it ran aground; a helicopter sits upright on
   * the ground under it, or back on the nearest pad if it went into the sea;
   * the plane sits on its wheels where it is, or goes back to the end of the
   * runway if it went into the sea.
   */
  private resetCraft(v: Vehicle): void {
    const p = v.phys;
    const sea = this.world.seaLevel ?? -1e9;
    const heading = Math.atan2(p.fwd.x, p.fwd.z);
    if (v.spec.mode === 'boat') {
      const afloat = this.world.heightAt(p.pos.x, p.pos.z) < sea - 1;
      let at = { x: p.pos.x, z: p.pos.z, yaw: heading };
      if (!afloat) {
        const far = (m: { x: number; z: number }) => Math.hypot(m.x - p.pos.x, m.z - p.pos.z);
        at = MOORINGS.reduce((a, m) => (far(m) < far(a) ? m : a), MOORINGS[0]!);
      }
      v.place(at.x, sea - 0.3, at.z, at.yaw);
    } else {
      const ground = this.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 3);
      if (ground === null || ground < sea) {
        const far = (m: { x: number; z: number }) => Math.hypot(m.x - p.pos.x, m.z - p.pos.z);
        const home = v.spec.mode === 'plane' ? AIRFIELD.plane : HELIPADS.reduce((a, h) => (far(h) < far(a) ? h : a), HELIPADS[0]!);
        const g = this.physics.groundHeight(home.x, home.z, 60) ?? this.world.heightAt(home.x, home.z);
        v.place(home.x, g + 0.05, home.z, home.yaw);
      } else v.place(p.pos.x, ground + 0.05, p.pos.z, heading);
    }
    this.cam.snapBehind(Math.atan2(v.phys.fwd.x, v.phys.fwd.z));
    if (v === this.hero.vehicle) {
      this.air.t = 0;
      this.loop.timeScale = 1;
    }
    this.events.emit('vehicle:reset', { vehicleId: v.id });
  }

  private updateSettings(patch: Partial<SaveData['settings']>): void {
    Object.assign(this.save.settings, patch);
    this.write();
    const s = this.save.settings;
    this.audio.setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
    if (patch.quality) this.quality.set(patch.quality);
    if (patch.wardens !== undefined) this.challenges?.refresh();
    this.events.emit('settings:changed', {});
  }

  private applyQuality(): void {
    const q = this.quality.preset;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // phones: fill rate is the limit, and their screens are small and dense
    const cap = DEVICE.mobile ? 1.25 : 1.5;
    this.renderer.setPixelRatio(Math.min(q.pixelRatio * Math.max(1, dpr * 0.75), cap, dpr) * this.quality.resScale);
    this.renderer.shadowMap.enabled = q.shadows;
    this.sky.light.castShadow = q.shadows;
    this.sky.setShadowMapSize(q.shadowMap);
    this.sky.setShadowRange(q.shadowRange);
    // wheels, props and lamp posts are a lot of small casters for little gain
    const detail = this.quality.tier === 'high';
    // (applyQuality first runs before the world is built)
    (this.world as WorldLike | undefined)?.setDetailShadows?.(detail);
    wheelPool.setShadows(detail);
    this.cam.camera.far = q.drawDistance + 300;
    this.cam.camera.updateProjectionMatrix();
    this.sky.fog.far = q.drawDistance;
    (this.world as WorldLike | undefined)?.setViewDistance?.(q.drawDistance);
    // the CSS grade on Low costs a full-screen compositing pass on phones
    this.post.setEnabled(this.quality.tier !== 'low', true, !DEVICE.mobile);
    this.post.setSize(window.innerWidth, window.innerHeight, this.renderer.getPixelRatio());
    this.fx.budget = q.effects;
    this.vehicleDraw = q.vehicleDraw;
    this.fx.setViewportHeight(window.innerHeight * this.renderer.getPixelRatio(), this.cam.camera.fov);
    // Materials must recompile when shadows toggle (and only then: a render
    // scale change needs no new shaders)
    if (q.shadows !== this.lastShadows) {
      this.lastShadows = q.shadows;
      this.scene.traverse((o) => {
        const m = (o as { material?: { needsUpdate: boolean } }).material;
        if (m) m.needsUpdate = true;
      });
    }
  }

  private statsLine(): string {
    const s = this.save;
    const best = s.bestJump;
    const chips = (this.life as Life | undefined)?.chips;
    const golds = Object.values(s.challenges).filter((r) => r.medal === 3).length;
    return `Cash $${s.money.toLocaleString('en-GB')} · Golden chips ${chips?.count ?? 0}/${chips?.total ?? 20} · ${s.smashed} smashed · Best jump ${best.distance.toFixed(0)} m, ${best.airtime.toFixed(1)} s air · Golds ${golds}/${this.challenges?.list.length ?? 0}`;
  }

  private resize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.post.setSize(window.innerWidth, window.innerHeight, this.renderer.getPixelRatio());
    this.cam.resize(window.innerWidth / window.innerHeight);
    this.fx.setViewportHeight(window.innerHeight * this.renderer.getPixelRatio(), this.cam.camera.fov);
  }
}

function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}
