// Pause menu: resume, challenges, gear, progress and stats, save codes,
// volume, graphics, police, the minimap, controls, skip time, fullscreen and
// reset position. The shops draw into the same panel.

import type { ChallengeRow } from '../challenges/challenges';
import { MEDAL_NAMES } from '../challenges/rules';
import type { QualityLevel, SaveData } from '../core/save';
import type { StatGroup } from '../core/stats';
import type { Store } from '../shop/stores';
import { badgeSvg, levelOf, MAX_LEVEL, RANKS, rankOf } from '../core/rank';
import { el, escapeHtml } from './dom';
import { renderGear, renderStore, type ShopActions } from './shopScreen';

export interface PauseActions {
  resume(): void;
  resetPosition(): void;
  settings(): SaveData['settings'];
  update(patch: Partial<SaveData['settings']>): void;
  stats(): string;
  progress(): StatGroup[];
  /** Her XP, ever. */
  xp(): number;
  exportCode(): string;
  /** True if the code was valid and has been loaded (the page reloads). */
  importCode(code: string): boolean;
  skipTime(): void;
  challenges(): ChallengeRow[];
  /** The name of the challenge under way, if any. */
  challengeActive(): string | null;
  showWay(id: string): void;
  giveUp(): void;
  shop: ShopActions;
}

const KIND_NAMES = {
  race: 'Race',
  run: 'Foot race',
  smash: 'Smash',
  getaway: 'Getaway',
  jump: 'Stunt',
  drift: 'Drift',
  air: 'Big air',
  hunt: 'Hunt',
  speed: 'Speed trap',
  wreck: 'Wrecking',
  survive: 'Hold out',
  sky: 'Flying',
  drop: 'Skydiving',
} as const;

const CONTROLS: [string, string, string][] = [
  ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / arrows', 'Move', 'Steer, accelerate, brake'],
  ['<kbd>Shift</kbd>', 'Sprint', 'Boost'],
  ['<kbd>Space</kbd>', 'Jump', 'Handbrake'],
  ['<kbd>F</kbd>', 'Get in', 'Get out (rolls if moving)'],
  ['<kbd>E</kbd>', 'Shove, punch, rob a shop', 'Horn (siren in a police car)'],
  ['<kbd>Q</kbd>', 'Shoot (hold for an automatic)', 'Shoot from the window'],
  ['<kbd>V</kbd> or <kbd>1</kbd> to <kbd>6</kbd>', 'Swap gun (the ones she owns)', 'Swap gun'],
  ['<kbd>C</kbd>', '', 'Look back'],
  ['<kbd>G</kbd>', 'Dance', 'Headlights'],
  ['<kbd>R</kbd>', 'Unstick', 'Reset vehicle'],
  ['<kbd>[</kbd> <kbd>]</kbd>', '', 'Radio station'],
  ['<kbd>M</kbd>', 'Map', 'Map'],
  ['<kbd>T</kbd>', 'Skip time', 'Skip time'],
  ['<kbd>P</kbd>', 'Photo mode', 'Photo mode'],
  ['<kbd>Esc</kbd>', 'Pause', 'Pause'],
  ['Mouse drag', 'Look around (optional)', 'Look around (optional)'],
];

const TOUCH_CONTROLS: [string, string, string][] = [
  ['Left thumb', 'Move (push to the edge to sprint)', 'Steer'],
  ['Drag on the right', 'Look around', 'Look around'],
  ['Jump', 'Jump', ''],
  ['Gas, Brake', '', 'Go, brake and reverse'],
  ['Drift, Boost', '', 'Handbrake, boost'],
  ['Get in, Get out', 'Take any vehicle (it glows when one is close)', 'Get out'],
  ['Punch', 'Shove, punch, rob a shop', ''],
  ['Horn', '', 'Horn (siren in a police car)'],
  ['Shoot', 'Shoot (hold for an automatic)', 'Shoot from the window'],
  ['Swap gun', 'The next gun she owns', ''],
  ['Radio, Reset', '', 'Change station, put the car back on the road'],
  ['Menu, Map, Photo', 'Pause, the town map, photo mode', 'The same'],
];

function canFullscreen(): boolean {
  return !!document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function';
}

/** Fullscreen and a landscape lock where the browser allows it (never on iPhone). */
export function enterFullscreen(): void {
  if (!canFullscreen() || document.fullscreenElement) return;
  document.documentElement
    .requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => undefined);
}

export class PauseMenu {
  readonly root: HTMLDivElement;
  private body: HTMLDivElement;
  open = false;

  constructor(
    parent: HTMLElement,
    private actions: PauseActions,
  ) {
    this.root = el('div', 'overlay', '', parent);
    this.root.style.display = 'none';
    this.body = el('div', 'panel interactive', '', this.root);
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) this.actions.resume();
    });
  }

  show(): void {
    this.open = true;
    this.root.style.display = 'grid';
    this.renderMain();
  }

  /** A shop she has stopped at, in place of the menu. */
  showStore(store: Store): void {
    this.open = true;
    this.root.style.display = 'grid';
    this.body.scrollTop = 0;
    renderStore(this.body, store, this.actions.shop);
  }

  hide(): void {
    this.open = false;
    this.root.style.display = 'none';
  }

  private get touch(): boolean {
    return document.body.classList.contains('touch');
  }

  private renderMain(): void {
    const s = this.actions.settings();
    this.body.removeAttribute('data-store');
    this.body.innerHTML = '';
    this.body.scrollTop = 0;
    el('h2', '', 'Paused', this.body);
    const btns = el('div', 'btns', '', this.body);
    const resume = el('button', 'primary', 'Resume', btns);
    resume.setAttribute('data-testid', 'resume');
    resume.onclick = () => this.actions.resume();
    const running = this.actions.challengeActive();
    if (running) {
      const give = el('button', '', 'Give up challenge', btns);
      give.setAttribute('data-testid', 'give-up');
      give.onclick = () => {
        this.actions.giveUp();
        this.actions.resume();
      };
    }
    const chal = el('button', '', 'Challenges', btns);
    chal.setAttribute('data-testid', 'challenges');
    chal.onclick = () => this.renderChallenges();
    const gear = el('button', '', 'Gear', btns);
    gear.setAttribute('data-testid', 'gear-button');
    gear.onclick = () => {
      this.body.scrollTop = 0;
      renderGear(this.body, this.actions.shop, () => this.renderMain());
    };
    const progress = el('button', '', 'Progress', btns);
    progress.setAttribute('data-testid', 'progress');
    progress.onclick = () => this.renderProgress();
    const controls = el('button', '', 'Controls', btns);
    controls.onclick = () => this.renderControls();
    const time = el('button', '', 'Skip time', btns);
    time.onclick = () => this.actions.skipTime();
    if (canFullscreen()) {
      const fs = el('button', '', document.fullscreenElement ? 'Leave fullscreen' : 'Fullscreen', btns);
      fs.onclick = () => {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        else enterFullscreen();
        setTimeout(() => this.open && this.renderMain(), 300);
      };
    }
    const reset = el('button', '', 'Reset position', btns);
    reset.onclick = () => {
      this.actions.resetPosition();
      this.actions.resume();
    };

    const slider = (label: string, key: 'masterVolume' | 'musicVolume' | 'sfxVolume') => {
      const row = el('div', 'row', '', this.body);
      el('span', '', label, row);
      const input = el('input', '', undefined, row);
      input.type = 'range';
      input.min = '0';
      input.max = '1';
      input.step = '0.05';
      input.value = String(s[key]);
      input.oninput = () => this.actions.update({ [key]: Number(input.value) });
    };
    slider('Volume', 'masterVolume');
    slider('Radio', 'musicVolume');
    slider('Effects', 'sfxVolume');

    const qrow = el('div', 'row', '', this.body);
    el('span', '', 'Graphics', qrow);
    const seg = el('div', 'seg', '', qrow);
    for (const q of ['low', 'medium', 'high', 'auto'] as QualityLevel[]) {
      const b = el('button', s.quality === q ? 'on' : '', q[0]!.toUpperCase() + q.slice(1), seg);
      b.onclick = () => {
        this.actions.update({ quality: q });
        this.renderMain();
      };
    }
    const wrow = el('div', 'row', '', this.body);
    el('span', '', 'Police', wrow);
    const wseg = el('div', 'seg', '', wrow);
    for (const on of [true, false]) {
      const b = el('button', s.wardens === on ? 'on' : '', on ? 'On' : 'Off (just roam)', wseg);
      b.onclick = () => {
        this.actions.update({ wardens: on });
        this.renderMain();
      };
    }
    const mrow = el('div', 'row', '', this.body);
    el('span', '', 'Minimap', mrow);
    const mseg = el('div', 'seg', '', mrow);
    mseg.setAttribute('data-testid', 'minimap-setting');
    for (const on of [true, false]) {
      const b = el('button', s.minimap === on ? 'on' : '', on ? 'On' : 'Off', mseg);
      b.onclick = () => {
        this.actions.update({ minimap: on });
        this.renderMain();
      };
    }
    const stats = el('div', 'row statline', '', this.body);
    stats.textContent = this.actions.stats();
    if (!this.touch) setTimeout(() => resume.focus({ preventScroll: true }), 30);
  }

  private renderChallenges(): void {
    this.body.innerHTML = '';
    this.body.scrollTop = 0;
    el('h2', '', 'Challenges', this.body);
    el(
      'p',
      'note',
      'Glowing rings round town: yellow for races, pink for the foot race, orange for smash sprees, blue for getaways, green for the stunt, purple for drifting, lime for big air and white for the beacon hunt. Stop inside one to start. Each medal pays once.',
      this.body,
    );
    const list = el('div', 'challenges', '', this.body);
    list.setAttribute('data-testid', 'challenge-list');
    for (const c of this.actions.challenges()) {
      const row = el('div', `crow ${c.kind}`, '', list);
      row.setAttribute('data-id', c.id);
      const info = el('div', 'cinfo', '', row);
      el('div', 'cname', `${escapeHtml(c.name)} <span class="ckind">${KIND_NAMES[c.kind]}</span>`, info);
      el('div', 'cblurb', escapeHtml(c.blurb), info);
      el('div', 'ctargets', escapeHtml(c.targets), info);
      if (c.available) el('div', 'cblock', escapeHtml(c.available), info);
      const side = el('div', 'cside', '', row);
      el('div', `cmedal m${c.medal}`, MEDAL_NAMES[c.medal] ?? '', side);
      el('div', 'cbest', escapeHtml(c.best), side);
      const way = el('button', '', 'Show the way', side);
      way.onclick = () => {
        this.actions.showWay(c.id);
        this.actions.resume();
      };
    }
    const btns = el('div', 'btns', '', this.body);
    const back = el('button', 'primary', 'Back', btns);
    back.onclick = () => this.renderMain();
    if (!this.touch) setTimeout(() => back.focus({ preventScroll: true }), 30);
  }

  /** Her level, how far to the next, and the ladder of ranks. */
  private renderRank(): void {
    const xp = this.actions.xp();
    const info = levelOf(xp);
    const rank = rankOf(info.level);
    const next = RANKS.find((r) => r.from > info.level);
    const card = el('div', 'rankcard', '', this.body);
    card.setAttribute('data-testid', 'rank-card');
    el('div', 'rbadge', badgeSvg(info.level, info.stars, 72), card);
    const col = el('div', 'rinfo', '', card);
    el('div', 'rname', `Level ${info.level} <b>${escapeHtml(rank.name)}</b>${info.stars ? ` · ${info.stars} star${info.stars > 1 ? 's' : ''}` : ''}`, col);
    const bar = el('div', 'rbar', '', col);
    el('span', '', '', bar).style.width = `${Math.floor((info.into / info.need) * 100)}%`;
    const toNext = info.level >= MAX_LEVEL ? 'to the next star' : `to level ${info.level + 1}`;
    el(
      'div',
      'rnext',
      `${info.into.toLocaleString('en-GB')} of ${info.need.toLocaleString('en-GB')} XP ${toNext}` +
        (next ? ` · next rank ${escapeHtml(next.name)} at level ${next.from}` : '') +
        ` · ${Math.round(xp).toLocaleString('en-GB')} XP in all`,
      col,
    );
    const ladder = el('div', 'ranks', '', this.body);
    for (const r of RANKS) {
      const got = info.level >= r.from;
      const step = el('div', `rstep${got ? ' got' : ''}${r === rank ? ' now' : ''}`, '', ladder);
      step.title = `${r.name}, from level ${r.from}`;
      el('div', '', badgeSvg(r.from === MAX_LEVEL ? MAX_LEVEL : r.from + 4, 0, 34), step);
      el('div', 'rs', `${escapeHtml(r.name)}<i>${r.from}</i>`, step);
    }
    el('p', 'note', 'XP comes from everything: carjacks, jumps, smashes, getaways, golden chips, challenges and miles driven. Each level pays cash, and each new rank from Deckhand up puts an outfit on sale at Sandy Bottoms.', this.body);
  }

  private renderProgress(): void {
    this.body.innerHTML = '';
    this.body.scrollTop = 0;
    el('h2', '', 'Progress', this.body);
    this.renderRank();
    const wrap = el('div', 'progress', '', this.body);
    wrap.setAttribute('data-testid', 'progress-table');
    for (const g of this.actions.progress()) {
      const sec = el('div', 'pgroup', '', wrap);
      el('h3', '', escapeHtml(g.title), sec);
      const t = el('table', 'stats', '', sec);
      t.innerHTML = g.rows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join('');
    }
    el(
      'p',
      'note',
      'Progress saves on this device by itself. To carry it to another phone or computer, copy the save code here and load it there.',
      this.body,
    );
    const btns = el('div', 'btns', '', this.body);
    const back = el('button', 'primary', 'Back', btns);
    back.onclick = () => this.renderMain();
    const copy = el('button', '', 'Copy save code', btns);
    copy.onclick = () => this.renderExport();
    const load = el('button', '', 'Load save code', btns);
    load.onclick = () => this.renderImport();
    if (!this.touch) setTimeout(() => back.focus({ preventScroll: true }), 30);
  }

  private renderExport(): void {
    const code = this.actions.exportCode();
    this.body.innerHTML = '';
    el('h2', '', 'Save code', this.body);
    el('p', 'note', 'This code holds all of her progress and stats (not the settings). Paste it into Load save code on another device.', this.body);
    const area = el('textarea', 'code', undefined, this.body);
    area.readOnly = true;
    area.value = code;
    area.rows = 4;
    area.setAttribute('data-testid', 'save-code');
    const status = el('p', 'note status', '', this.body);
    const btns = el('div', 'btns', '', this.body);
    const copy = el('button', 'primary', 'Copy', btns);
    copy.onclick = () => {
      area.focus();
      area.select();
      const done = () => (status.textContent = 'Copied. Paste it on the other device.');
      const fail = () => (status.textContent = 'Could not copy by itself: select the code above and copy it.');
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(done, () => (document.execCommand('copy') ? done() : fail()));
      else if (document.execCommand('copy')) done();
      else fail();
    };
    const back = el('button', '', 'Back', btns);
    back.onclick = () => this.renderProgress();
  }

  private renderImport(): void {
    this.body.innerHTML = '';
    el('h2', '', 'Load save code', this.body);
    el('p', 'note', 'Paste a save code from another device. It replaces the progress on this one (your settings stay).', this.body);
    const area = el('textarea', 'code', undefined, this.body);
    area.rows = 4;
    area.placeholder = 'SMAL2...';
    area.setAttribute('data-testid', 'load-code');
    area.addEventListener('keydown', (e) => e.stopPropagation());
    const status = el('p', 'note status', '', this.body);
    const btns = el('div', 'btns', '', this.body);
    const load = el('button', 'primary', 'Load', btns);
    load.setAttribute('data-testid', 'load-code-go');
    let armed = false;
    load.onclick = () => {
      const code = area.value.trim();
      if (!code) {
        status.textContent = 'Paste a code first.';
        return;
      }
      if (!armed) {
        armed = true;
        load.textContent = 'Replace progress';
        status.textContent = 'This replaces the progress on this device. Tap again to load it.';
        return;
      }
      if (this.actions.importCode(code)) {
        status.textContent = 'Loaded. Restarting...';
        load.disabled = true;
      } else {
        armed = false;
        load.textContent = 'Load';
        status.textContent = 'That code did not work. Check it was copied in full.';
      }
    };
    const back = el('button', '', 'Back', btns);
    back.onclick = () => this.renderProgress();
    setTimeout(() => area.focus({ preventScroll: true }), 30);
  }

  private renderControls(): void {
    this.body.innerHTML = '';
    el('h2', '', 'Controls', this.body);
    const table = el('table', 'controls', '', this.body);
    const rows = this.touch ? TOUCH_CONTROLS : CONTROLS;
    table.innerHTML =
      `<tr><th>${this.touch ? 'Button' : 'Key'}</th><th>On foot</th><th>In a vehicle</th></tr>` +
      rows.map(([k, a, b]) => `<tr><td>${k}</td><td>${a}</td><td>${b}</td></tr>`).join('');
    const btns = el('div', 'btns', '', this.body);
    const back = el('button', 'primary', 'Back', btns);
    back.onclick = () => this.renderMain();
    if (!this.touch) setTimeout(() => back.focus({ preventScroll: true }), 30);
  }
}
