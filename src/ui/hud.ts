// Sparse HUD: speed (vehicles only), toasts, an interaction prompt and key
// hints for the first minute.

import { el, escapeHtml } from './dom';

const MPS_TO_MPH = 2.23694;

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
  private lastSpeed = -1;
  private lastPrompt = '';
  private hintTimer = 0;
  private hintMode: 'foot' | 'car' | '' = '';
  hintsEnabled = true;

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
    if (html === this.lastPrompt) return;
    this.lastPrompt = html;
    this.prompt.innerHTML = html;
    this.prompt.style.opacity = html ? '1' : '0';
  }

  /** Show context key hints for the first minute of play. */
  updateHints(dt: number, mode: 'foot' | 'car'): void {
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
    if (mode === this.hintMode) return;
    this.hintMode = mode;
    this.hints.style.display = 'flex';
    const k = (keys: string, label: string) => `<span>${keys} ${label}</span>`;
    this.hints.innerHTML =
      mode === 'foot'
        ? [
            k('<kbd>WASD</kbd>', 'run'),
            k('<kbd>Shift</kbd>', 'sprint'),
            k('<kbd>Space</kbd>', 'jump'),
            k('<kbd>F</kbd>', 'get in'),
            k('<kbd>E</kbd>', 'shove'),
            k('<kbd>Q</kbd>', 'foam'),
            k('<kbd>G</kbd>', 'dance'),
            k('<kbd>Esc</kbd>', 'menu'),
          ].join('')
        : [
            k('<kbd>W</kbd><kbd>S</kbd>', 'go / brake'),
            k('<kbd>A</kbd><kbd>D</kbd>', 'steer'),
            k('<kbd>Space</kbd>', 'handbrake'),
            k('<kbd>Shift</kbd>', 'boost'),
            k('<kbd>F</kbd>', 'get out'),
            k('<kbd>E</kbd>', 'horn'),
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
