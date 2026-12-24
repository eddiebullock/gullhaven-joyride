// Pause menu: resume, volume, graphics, Wardens, controls, reset position.

import type { QualityLevel, SaveData } from '../core/save';
import { el } from './dom';

export interface PauseActions {
  resume(): void;
  resetPosition(): void;
  settings(): SaveData['settings'];
  update(patch: Partial<SaveData['settings']>): void;
  stats(): string;
}

const CONTROLS: [string, string, string][] = [
  ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / arrows', 'Move', 'Steer, accelerate, brake'],
  ['<kbd>Shift</kbd>', 'Sprint', 'Boost'],
  ['<kbd>Space</kbd>', 'Jump', 'Handbrake'],
  ['<kbd>F</kbd>', 'Get in', 'Get out (rolls if moving)'],
  ['<kbd>E</kbd>', 'Shove, punch, rob a shop', 'Horn (siren in a police car)'],
  ['<kbd>Q</kbd>', 'Shoot', 'Shoot from the window'],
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

export class PauseMenu {
  readonly root: HTMLDivElement;
  private body: HTMLDivElement;
  open = false;

  constructor(parent: HTMLElement, private actions: PauseActions) {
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

  hide(): void {
    this.open = false;
    this.root.style.display = 'none';
  }

  private renderMain(): void {
    const s = this.actions.settings();
    this.body.innerHTML = '';
    el('h2', '', 'Paused', this.body);
    const btns = el('div', 'btns', '', this.body);
    const resume = el('button', 'primary', 'Resume', btns);
    resume.onclick = () => this.actions.resume();
    const controls = el('button', '', 'Controls', btns);
    controls.onclick = () => this.renderControls();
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
    const stats = el('div', 'row', '', this.body);
    stats.style.opacity = '0.7';
    stats.style.fontSize = '15px';
    stats.textContent = this.actions.stats();
    setTimeout(() => resume.focus({ preventScroll: true }), 30);
  }

  private renderControls(): void {
    this.body.innerHTML = '';
    el('h2', '', 'Controls', this.body);
    const table = el('table', 'controls', '', this.body);
    table.innerHTML =
      '<tr><th>Key</th><th>On foot</th><th>In a vehicle</th></tr>' +
      CONTROLS.map(([k, a, b]) => `<tr><td>${k}</td><td>${a}</td><td>${b}</td></tr>`).join('');
    const btns = el('div', 'btns', '', this.body);
    const back = el('button', 'primary', 'Back', btns);
    back.onclick = () => this.renderMain();
    setTimeout(() => back.focus({ preventScroll: true }), 30);
  }
}
