// The coach: brings the controls back when they are needed. The key bar at
// the bottom shows for the first minute of play; after that it comes back by
// itself the first time she gets into each kind of vehicle, after a long
// spell of no input, or when keys that do nothing are being pressed, and H
// (or the ? button on a phone) shows it any time. On top of that, a short tip
// appears when it looks like she is struggling: a car stuck or on its roof,
// F pressed again and again with nothing to get into, a few minutes without
// finding a challenge or the map, or police
// that will not go away. Each tip shows once and then rests for a while, so
// it never nags.

export type CoachMode = 'foot' | 'car' | 'boat' | 'heli' | 'plane';

/** What the coach looks at, once a frame. */
export interface CoachView {
  /** Playing, with no menu, map or photo mode open. */
  active: boolean;
  touch: boolean;
  mode: CoachMode;
  /** Vehicle speed in m/s (0 on foot). */
  speed: number;
  /** Gas held. */
  throttle: boolean;
  /** Her vehicle is on its side or roof. */
  upsideDown: boolean;
  /** F (Get in) tapped this frame. */
  enterTapped: boolean;
  /** A vehicle near enough to get into. */
  canEnter: boolean;
  /** She has opened the map or started a challenge this session. */
  explored: boolean;
  heat: number;
  /** Any key, button, stick or drag this frame. */
  input: boolean;
  /** Presses of keys that do nothing, so far. */
  unbound: number;
}

export interface CoachHost {
  /** Bring the key bar back for this long. */
  showKeys(seconds: number): void;
}

/** How long a tip stays up, and how long before the same one can show again. */
const TIP_SECONDS = 7;
const TIP_REST = 150;
const IDLE_SECONDS = 25;

interface Tip {
  keys: string;
  touch: string;
}

const TIPS: Record<string, Tip> = {
  stuck: { keys: 'Stuck? <kbd>R</kbd> puts you back on the road', touch: 'Stuck? <kbd>Reset</kbd> puts you back on the road' },
  boatStuck: { keys: 'Stuck? <kbd>R</kbd> puts the boat back in open water', touch: 'Stuck? <kbd>Reset</kbd> puts the boat back in open water' },
  enter: { keys: 'Walk right up to a car, then <kbd>F</kbd> to get in', touch: 'Walk right up to a car: <kbd>Get in</kbd> glows when you can' },
  rings: {
    keys: 'Drive or walk into a glowing ring to start a challenge. <kbd>M</kbd> shows them all on the map',
    touch: 'Drive or walk into a glowing ring to start a challenge. <kbd>Map</kbd> shows them all',
  },
  heat: { keys: 'To lose the police, get out of their sight and stay out of it', touch: 'To lose the police, get out of their sight and stay out of it' },
};

export class Coach {
  /** The tip showing now (HTML), or ''. */
  tip = '';
  private tipLeft = 0;
  private rested = new Map<string, number>();
  private t = 0;
  private idle = 0;
  private idleShownAt = -1e9;
  private stuckT = 0;
  private playT = 0;
  private heatT = 0;
  private enterTaps: number[] = [];
  private unboundSeen = 0;
  private unboundTimes: number[] = [];
  private seen = new Set<CoachMode>(['foot']);

  constructor(private host: CoachHost) {}

  update(dt: number, v: CoachView): string {
    this.t += dt;
    if (this.tipLeft > 0) {
      this.tipLeft -= dt;
      if (this.tipLeft <= 0) this.tip = '';
    }
    if (!v.active) {
      this.idle = 0;
      return this.tip;
    }

    // the first time in each kind of vehicle: its keys
    if (!this.seen.has(v.mode)) {
      this.seen.add(v.mode);
      this.host.showKeys(15);
    }
    // nothing pressed for a long while: perhaps she has forgotten them
    this.idle = v.input ? 0 : this.idle + dt;
    if (this.idle > IDLE_SECONDS && this.t - this.idleShownAt > 90) {
      this.idleShownAt = this.t;
      this.idle = 0;
      this.host.showKeys(12);
    }
    // keys that do nothing, three in a few seconds: show the ones that do
    if (v.unbound > this.unboundSeen) {
      for (let i = this.unboundSeen; i < v.unbound; i++) this.unboundTimes.push(this.t);
      this.unboundSeen = v.unbound;
      this.unboundTimes = this.unboundTimes.filter((x) => this.t - x < 5);
      if (this.unboundTimes.length >= 3) {
        this.unboundTimes.length = 0;
        this.host.showKeys(15);
      }
    }

    // struggling: a stuck or upturned vehicle
    const wheels = v.mode === 'car' || v.mode === 'boat';
    const stuck = wheels && ((v.throttle && v.speed < 1) || v.upsideDown);
    this.stuckT = stuck ? this.stuckT + dt : 0;
    if (this.stuckT > 2.5) this.show(v.mode === 'boat' ? 'boatStuck' : 'stuck', v.touch);
    // F again and again with nothing to get into
    if (v.mode === 'foot' && v.enterTapped && !v.canEnter) {
      this.enterTaps.push(this.t);
      this.enterTaps = this.enterTaps.filter((x) => this.t - x < 4);
      if (this.enterTaps.length >= 3) {
        this.enterTaps.length = 0;
        this.show('enter', v.touch);
      }
    }
    // four minutes in and no challenge or map yet: perhaps she has not found them
    this.playT += dt;
    if (this.playT > 240 && !v.explored) this.show('rings', v.touch);
    // police on her for a long time
    this.heatT = v.heat > 0 ? this.heatT + dt : 0;
    if (this.heatT > 45) this.show('heat', v.touch);
    return this.tip;
  }

  private show(id: string, touch: boolean): void {
    const last = this.rested.get(id);
    if (last !== undefined && this.t - last < TIP_REST) return;
    this.rested.set(id, this.t);
    const tip = TIPS[id]!;
    this.tip = touch ? tip.touch : tip.keys;
    this.tipLeft = TIP_SECONDS;
  }
}
