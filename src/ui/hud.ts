// HUD: cash, health and heat (top right), speed (vehicles only), toasts, an
// interaction prompt, a centre banner for big moments, a challenge panel and
// countdown, and key hints for the first minute.

import type { ChallengePanel } from '../challenges/challenges';
import { badgeSvg, rankOf, type LevelInfo } from '../core/rank';
import { el, escapeHtml } from './dom';

export type BannerTone = 'gold' | 'silver' | 'bronze' | 'plain' | 'fail';

const MPS_TO_MPH = 2.23694;

/** Which keys the bar at the bottom explains. */
export type HintMode = 'foot' | 'car' | 'heli' | 'plane';

export class Hud {
  readonly root: HTMLDivElement;
  private speedo: HTMLDivElement;
  private speedNum: HTMLSpanElement;
  private vname: HTMLDivElement;
  private boostFill: HTMLSpanElement;
  private station: HTMLDivElement;
  private toasts: HTMLDivElement;
  private prompt: HTMLDivElement;
  private hints: HTMLDivElement;
  private debugEl: HTMLDivElement;
  private status: HTMLDivElement;
  private cash: HTMLDivElement;
  private healthFill: HTMLSpanElement;
  private heatPips: HTMLSpanElement[] = [];
  private heatRow: HTMLDivElement;
  private banner: HTMLDivElement;
  private bannerTimer = 0;
  private chal: HTMLDivElement;
  private lastChal = '';
  private count: HTMLDivElement;
  private lastCash = -1;
  private lastHealth = -1;
  private lastHeat = -1;
  private smash: HTMLDivElement;
  private lastSmashed = -1;
  private rank: HTMLDivElement;
  private rankBadge: HTMLSpanElement;
  private rankLv: HTMLSpanElement;
  private xpFill: HTMLSpanElement;
  private lastRank = '';
  private lastXp = -1;
  private feed: HTMLDivElement;
  private lastSpeed = -1;
  private lastPrompt = '';
  private hintTimer = 0;
  private hintMode: HintMode | '' = '';
  private hintTouch = false;
  hintsEnabled = true;
  /** The touch controls are showing: name buttons, not keys. */
  touch = false;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud', '', parent);
    this.speedo = el('div', 'speedo', '', this.root);
    this.vname = el('div', 'vname', '', this.speedo);
    const line = el('div', '', '', this.speedo);
    this.speedNum = el('span', 'num', '0', line);
    el('span', 'unit', ' MPH', line);
    const boost = el('div', 'boost', '', this.speedo);
    this.boostFill = el('span', '', '', boost);
    this.station = el('div', 'station', '', this.speedo);
    this.speedo.style.opacity = '0';
    this.toasts = el('div', 'toasts', '', this.root);
    this.prompt = el('div', 'prompt', '', this.root);
    this.prompt.style.opacity = '0';
    this.hints = el('div', 'hints', '', this.root);
    this.hints.style.display = 'none';
    this.debugEl = el('div', 'debug', '', this.root);
    this.debugEl.style.display = 'none';
    this.status = el('div', 'status', '', this.root);
    this.cash = el('div', 'cash', '$0', this.status);
    const hb = el('div', 'health', '', this.status);
    this.healthFill = el('span', '', '', hb);
    this.heatRow = el('div', 'heat', '', this.status);
    for (let i = 0; i < 5; i++) this.heatPips.push(el('span', '', '', this.heatRow));
    this.smash = el('div', 'smash', '', this.status);
    this.rank = el('div', 'rank', '', this.status);
    this.rank.setAttribute('data-testid', 'rank');
    this.rankBadge = el('span', 'rb', '', this.rank);
    const rcol = el('span', 'rcol', '', this.rank);
    this.rankLv = el('span', 'lv', '', rcol);
    const bar = el('span', 'xpbar', '', rcol);
    this.xpFill = el('span', '', '', bar);
    this.feed = el('div', 'xpfeed', '', this.status);
    this.banner = el('div', 'banner', '', this.root);
    this.chal = el('div', 'chal', '', this.root);
    this.chal.setAttribute('data-testid', 'challenge-panel');
    this.chal.style.display = 'none';
    this.count = el('div', 'count', '', this.root);
    const k = (keys: string, label: string) => `<span>${keys} ${label}</span>`;
    this.photoBar = el(
      'div',
      'photo-bar',
      `<b>PHOTO MODE</b>` +
        [
          k('<kbd>WASD</kbd>', 'move'),
          k('<kbd>Q</kbd><kbd>E</kbd>', 'down / up'),
          k('<kbd>Arrows</kbd>', 'look'),
          k('<kbd>Z</kbd><kbd>X</kbd>', 'zoom'),
          k('<kbd>H</kbd>', 'hide this'),
          k('<kbd>Enter</kbd>', 'save'),
          k('<kbd>P</kbd>', 'back'),
        ]
          .map((x) => x.replace('<span>', '<span class="keys-only">'))
          .join('') +
        '<span class="touch-only">Left thumb flies, drag to look, Save keeps the shot</span>',
      parent,
    );
    this.photoBar.style.display = 'none';
  }

  private photoBar: HTMLDivElement;

  /** Photo mode: hide the HUD and show the photo keys instead. */
  setPhoto(on: boolean): void {
    this.setVisible(!on);
    this.photoBar.style.display = on ? 'flex' : 'none';
    this.photoBar.classList.remove('hide');
  }

  /** H in photo mode: a clean frame. */
  togglePhotoBar(): void {
    this.photoBar.classList.toggle('hide');
  }

  /** Brief confirmation on the photo bar. */
  photoFlash(): void {
    this.photoBar.classList.remove('flash');
    void this.photoBar.offsetWidth;
    this.photoBar.classList.add('flash');
  }

  /** Cash, health (0..1) and heat level, with a pulse when heat rises. */
  setStatus(cash: number, health01: number, heat: number, flash: number, searching: boolean, smashed = 0): void {
    if (smashed !== this.lastSmashed) {
      this.smash.textContent = smashed > 0 ? `${smashed.toLocaleString('en-GB')} smashed` : '';
      if (this.lastSmashed >= 0 && smashed > this.lastSmashed) {
        this.smash.classList.toggle('up', false);
        void this.smash.offsetWidth;
        this.smash.classList.toggle('up', true);
      }
      this.lastSmashed = smashed;
    }
    if (cash !== this.lastCash) {
      this.cash.textContent = `$${cash.toLocaleString('en-GB')}`;
      if (this.lastCash >= 0 && cash > this.lastCash) {
        this.cash.classList.toggle('up', false);
        void this.cash.offsetWidth;
        this.cash.classList.toggle('up', true);
      }
      this.lastCash = cash;
    }
    const h = Math.round(health01 * 100);
    if (h !== this.lastHealth) {
      this.healthFill.style.width = `${h}%`;
      this.healthFill.classList.toggle('low', h < 30);
      this.lastHealth = h;
    }
    if (heat !== this.lastHeat) {
      this.heatPips.forEach((p, i) => p.classList.toggle('on', i < heat));
      this.lastHeat = heat;
    }
    this.heatRow.classList.toggle('flash', flash > 0.05);
    this.heatRow.classList.toggle('searching', searching && heat > 0);
  }

  /** Her level, rank badge and progress to the next level. */
  setRank(info: LevelInfo): void {
    const key = `${info.level}/${info.stars}`;
    if (key !== this.lastRank) {
      const r = rankOf(info.level);
      this.rankBadge.innerHTML = badgeSvg(info.level, info.stars, this.touch ? 26 : 32);
      this.rankLv.textContent = `LV ${info.level}${info.stars ? ` +${info.stars}` : ''} ${r.name}`;
      if (this.lastRank) {
        this.rank.classList.remove('up');
        void this.rank.offsetWidth;
        this.rank.classList.add('up');
      }
      this.lastRank = key;
    }
    const pc = Math.floor((info.into / info.need) * 100);
    if (pc !== this.lastXp) {
      this.xpFill.style.width = `${pc}%`;
      this.lastXp = pc;
    }
  }

  /** "+40 Carjack": rises under the cash and fades. */
  xpPopup(amount: number, label: string): void {
    const line = el('div', 'xp', `<b>+${amount.toLocaleString('en-GB')}</b> ${escapeHtml(label)}`, this.feed);
    while (this.feed.children.length > 4) this.feed.firstElementChild?.remove();
    setTimeout(() => line.remove(), 2400);
  }

  /** Level up: the badge, big, over the banner plate. */
  showLevelUp(info: LevelInfo, title: string, sub: string): void {
    // a medal or NICKED on screen goes first; the level up follows it
    if (this.bannerTimer > 0.4) {
      this.queued = () => this.showLevelUp(info, title, sub);
      return;
    }
    this.banner.innerHTML = `<div class="lvb">${badgeSvg(info.level, info.stars, 92)}</div><div class="t">${escapeHtml(title)}</div><div class="s">${escapeHtml(sub)}</div>`;
    this.banner.className = 'banner show gold levelup';
    this.bannerTimer = 3.6;
  }

  /** Big centre message, such as NICKED. Medal tones colour the plate. */
  showBanner(title: string, sub = '', ms = 3200, tone: BannerTone = 'fail'): void {
    this.banner.innerHTML = `<div class="t">${escapeHtml(title)}</div>${sub ? `<div class="s">${escapeHtml(sub)}</div>` : ''}`;
    this.banner.className = `banner show ${tone}`;
    this.bannerTimer = ms / 1000;
  }

  /** The challenge clock and targets (null hides it). Rewritten only when it changes. */
  setChallenge(p: ChallengePanel | null): void {
    const html = p
      ? `<div class="ct">${escapeHtml(p.title)}</div><div class="cm">${escapeHtml(p.main)}</div><div class="cs">${escapeHtml(p.sub)}</div>` +
        `<div class="cg">${p.targets.map((t) => `<span class="${t.name.toLowerCase()}${t.live ? ' live' : ''}">${t.name} ${escapeHtml(t.text)}</span>`).join('')}</div>` +
        (p.warn ? `<div class="cw">${escapeHtml(p.warn)}</div>` : '')
      : '';
    if (html === this.lastChal) return;
    const was = this.lastChal !== '';
    this.lastChal = html;
    this.chal.innerHTML = html;
    if (was !== !!html) {
      this.chal.style.display = html ? 'block' : 'none';
      this.root.classList.toggle('chal-on', !!html);
    }
  }

  /** 3, 2, 1, GO: each one pops in and fades. */
  countdown(text: string): void {
    this.count.textContent = text;
    this.count.classList.remove('pop');
    void this.count.offsetWidth; // restart the animation
    this.count.classList.add('pop');
    this.count.classList.toggle('go', text === 'GO');
  }

  private queued: (() => void) | null = null;

  update(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('show');
    } else if (this.queued) {
      const q = this.queued;
      this.queued = null;
      q();
    }
  }

  toast(text: string, ms = 2600, tone: 'info' | 'good' | 'warn' = 'info'): void {
    const t = el('div', `toast ${tone === 'info' ? '' : tone}`, escapeHtml(text), this.toasts);
    while (this.toasts.children.length > 3) this.toasts.firstElementChild?.remove();
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 450);
  }

  setVehicle(name: string | null, stationName = ''): void {
    this.speedo.style.opacity = name ? '1' : '0';
    if (name) this.vname.textContent = name;
    this.station.textContent = stationName;
  }

  setSpeed(mps: number, boost01: number): void {
    const mph = Math.round(Math.abs(mps) * MPS_TO_MPH);
    if (mph !== this.lastSpeed) {
      this.speedNum.textContent = String(mph);
      this.lastSpeed = mph;
    }
    this.boostFill.style.width = `${Math.round(boost01 * 100)}%`;
  }

  setPrompt(html: string): void {
    if (this.touch) html = html.replace('<kbd>F</kbd>', '<kbd>Get in</kbd>').replace('<kbd>E</kbd>', '<kbd>Punch</kbd>').replace('<kbd>WASD</kbd> steer', 'Steer with the stick').replace('<kbd>Space</kbd>', '<kbd>Jump</kbd>');
    if (html === this.lastPrompt) return;
    this.lastPrompt = html;
    this.prompt.innerHTML = html;
    this.prompt.style.opacity = html ? '1' : '0';
  }

  /** Bring the key bar back for a while (the coach, or H). */
  showHints(seconds: number): void {
    this.hintsEnabled = true;
    this.hintTimer = Math.min(this.hintTimer, 60 - seconds);
    this.hints.classList.remove('gone');
    this.hints.style.display = 'flex';
    this.hintMode = '';
  }

  /** H: show the key bar, or put it away. */
  toggleHints(): void {
    if (this.hintsEnabled && this.hintTimer < 60) this.hintTimer = 60;
    else this.showHints(30);
  }

  /** Show context key hints for the first minute of play. */
  updateHints(dt: number, mode: HintMode): void {
    if (!this.hintsEnabled) return;
    this.hintTimer += dt;
    if (this.hintTimer > 60) {
      this.hints.classList.add('gone');
      if (this.hintTimer > 62) {
        this.hints.style.display = 'none';
        this.hintsEnabled = false;
      }
      return;
    }
    if (mode === this.hintMode && this.touch === this.hintTouch) return;
    this.hintMode = mode;
    this.hintTouch = this.touch;
    this.hints.style.display = 'flex';
    const k = (keys: string, label: string) => `<span>${keys} ${label}</span>`;
    if (this.touch) {
      this.hints.innerHTML =
        mode === 'foot'
          ? [k('<kbd>Left thumb</kbd>', 'run'), k('<kbd>Drag right</kbd>', 'look'), k('<kbd>Get in</kbd>', 'glows near a car')].join('')
          : mode === 'car'
            ? [k('<kbd>Gas</kbd><kbd>Brake</kbd>', 'go and stop'), k('<kbd>Left thumb</kbd>', 'steer'), k('<kbd>Drift</kbd><kbd>Boost</kbd>', 'show off')].join('')
            : [k('<kbd>Up</kbd><kbd>Down</kbd>', 'climb and dive'), k('<kbd>Left thumb</kbd>', 'turn'), k(mode === 'plane' ? '<kbd>Faster</kbd>' : '<kbd>Forward</kbd>', 'go')].join('');
      return;
    }
    if (mode === 'heli' || mode === 'plane') {
      this.hints.innerHTML = [
        k('<kbd>W</kbd><kbd>S</kbd>', mode === 'plane' ? 'faster / slower' : 'forward / back'),
        k('<kbd>A</kbd><kbd>D</kbd>', 'turn'),
        k('<kbd>Space</kbd>', mode === 'plane' ? 'take off, climb' : 'climb'),
        k('<kbd>Shift</kbd>', mode === 'plane' ? 'dive' : 'come down'),
        k('<kbd>F</kbd>', 'get out'),
        k('<kbd>Q</kbd>', 'shoot'),
        k('<kbd>C</kbd>', 'look back'),
        k('<kbd>R</kbd>', 'reset'),
        k('<kbd>H</kbd>', 'controls'),
      ].join('');
      return;
    }
    this.hints.innerHTML =
      mode === 'foot'
        ? [
            k('<kbd>WASD</kbd>', 'run'),
            k('<kbd>Shift</kbd>', 'sprint'),
            k('<kbd>Space</kbd>', 'jump'),
            k('<kbd>F</kbd>', 'get in'),
            k('<kbd>E</kbd>', 'shove'),
            k('<kbd>Q</kbd>', 'shoot'),
            k('<kbd>G</kbd>', 'dance'),
            k('<kbd>Esc</kbd>', 'menu'),
            k('<kbd>H</kbd>', 'controls'),
          ].join('')
        : [
            k('<kbd>W</kbd><kbd>S</kbd>', 'go / brake'),
            k('<kbd>A</kbd><kbd>D</kbd>', 'steer'),
            k('<kbd>Space</kbd>', 'handbrake'),
            k('<kbd>Shift</kbd>', 'boost'),
            k('<kbd>F</kbd>', 'get out'),
            k('<kbd>E</kbd>', 'horn'),
            k('<kbd>Q</kbd>', 'shoot'),
            k('<kbd>C</kbd>', 'look back'),
            k('<kbd>R</kbd>', 'reset'),
            k('<kbd>[</kbd><kbd>]</kbd>', 'radio'),
          ].join('');
  }

  setDebug(text: string | null): void {
    if (text === null) {
      this.debugEl.style.display = 'none';
      return;
    }
    this.debugEl.style.display = 'block';
    this.debugEl.textContent = text;
  }

  setVisible(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
  }
}
