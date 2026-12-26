// Graphics quality presets and the Auto mode that moves between them based on
// measured frame time.

import type { QualityLevel } from './save';

export type Tier = 'low' | 'medium' | 'high';

export interface QualityPreset {
  pixelRatio: number;
  shadows: boolean;
  shadowMap: number;
  shadowRange: number;
  crowd: number; // multiplier on pedestrian and traffic counts
  drawDistance: number;
  effects: number; // particle budget multiplier
  /** Cars and vans further than this from the camera are not drawn (boats and aircraft always are). */
  vehicleDraw: number;
}

export const PRESETS: Record<Tier, QualityPreset> = {
  low: { pixelRatio: 0.75, shadows: false, shadowMap: 1024, shadowRange: 40, crowd: 0.5, drawDistance: 420, effects: 0.5, vehicleDraw: 210 },
  medium: { pixelRatio: 1, shadows: true, shadowMap: 2048, shadowRange: 55, crowd: 1, drawDistance: 640, effects: 1, vehicleDraw: 230 },
  high: { pixelRatio: 1.5, shadows: true, shadowMap: 2048, shadowRange: 70, crowd: 1, drawDistance: 800, effects: 1, vehicleDraw: 360 },
};

const ORDER: Tier[] = ['low', 'medium', 'high'];

export class Quality {
  setting: QualityLevel;
  tier: Tier;
  private samples: number[] = [];
  private sampleTime = 0;
  private cooldown = 4;
  private goodStreak = 0;
  onChange: ((tier: Tier) => void) | null = null;

  /** Highest tier Auto may climb to by itself. */
  private ceiling: number;

  constructor(
    setting: QualityLevel,
    private mobile = false,
  ) {
    this.setting = setting;
    // phones start light and never climb past Medium by themselves
    this.tier = setting === 'auto' ? (mobile ? 'low' : 'medium') : setting;
    this.ceiling = ORDER.indexOf(mobile ? 'medium' : 'high');
  }

  get preset(): QualityPreset {
    const p = PRESETS[this.tier];
    if (!this.mobile) return p;
    // smaller shadow maps, fewer people and a shorter view on phones
    return { ...p, shadowMap: Math.min(p.shadowMap, 1024), shadowRange: Math.min(p.shadowRange, 45), crowd: Math.min(p.crowd, 0.75), drawDistance: Math.min(p.drawDistance, 560) };
  }

  set(level: QualityLevel): void {
    this.setting = level;
    this.resScale = 1;
    const tier = level === 'auto' ? this.tier : level;
    this.samples.length = 0;
    this.cooldown = 3;
    this.apply(tier);
  }

  private apply(tier: Tier): void {
    if (tier === this.tier) {
      this.onChange?.(tier);
      return;
    }
    this.tier = tier;
    this.onChange?.(tier);
  }

  /**
   * Render scale on top of the tier (0.6 to 1). When even Low is too slow,
   * Auto draws fewer pixels instead of giving up, and gives them back when
   * frames are smooth again.
   */
  resScale = 1;

  /**
   * Feed the real frame interval (seconds). Only acts in Auto. While she is
   * playing, Auto never turns shadows and post-processing on (Low to Medium):
   * that recompiles every shader and freezes the game for a moment, so it
   * only happens on the title screen.
   */
  sample(dt: number, playing = false): void {
    if (this.setting !== 'auto') return;
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return;
    }
    if (dt <= 0 || dt > 0.5) return; // ignore stalls and background tabs
    this.samples.push(dt);
    this.sampleTime += dt;
    if (this.sampleTime < 2.5) return;
    this.samples.sort((a, b) => a - b);
    const median = this.samples[Math.floor(this.samples.length / 2)]!;
    const p90 = this.samples[Math.floor(this.samples.length * 0.9)]!;
    this.samples.length = 0;
    this.sampleTime = 0;
    const i = ORDER.indexOf(this.tier);
    const slow = median > 1 / 40 || p90 > 1 / 26;
    const smooth = median < 1 / 58 && p90 < 1 / 50;
    if (slow) {
      this.goodStreak = 0;
      if (i > 0) {
        this.apply(ORDER[i - 1]!);
        this.cooldown = 4;
      } else if (this.resScale > 0.6) {
        this.resScale = Math.max(0.6, Math.round((this.resScale - 0.1) * 10) / 10);
        this.cooldown = 2;
        this.onChange?.(this.tier);
      }
    } else if (smooth) {
      this.goodStreak++;
      if (this.resScale < 1) {
        if (this.goodStreak >= 2) {
          this.resScale = Math.min(1, Math.round((this.resScale + 0.1) * 10) / 10);
          this.goodStreak = 0;
          this.cooldown = 3;
          this.onChange?.(this.tier);
        }
      } else if (i < this.ceiling && !(playing && this.tier === 'low') && this.goodStreak >= 4) {
        this.apply(ORDER[i + 1]!);
        this.cooldown = 6;
        this.goodStreak = 0;
      }
    } else {
      this.goodStreak = 0;
    }
  }
}
