// Title screen: live camera flight behind an original wordmark and one big button.

import { PERSONAL } from '../config/personal';
import { el, escapeHtml, GULL_SVG } from './dom';

export class TitleScreen {
  private root: HTMLDivElement;
  private button: HTMLButtonElement;
  private done = false;

  constructor(parent: HTMLElement, onPlay: () => void) {
    this.root = el('div', 'title');
    el('div', 'letterbox top', '', this.root);
    el('div', 'letterbox bottom', '', this.root);
    const words = PERSONAL.gameTitle.trim().split(/\s+/);
    const first = words[0] ?? PERSONAL.gameTitle;
    const rest = words.slice(1).join(' ');
    const mark = el('div', 'wordmark', '', this.root);
    el('span', 'w1', escapeHtml(first), mark).setAttribute('data-text', first);
    if (rest) el('span', 'w2', escapeHtml(rest), mark);
    mark.insertAdjacentHTML('beforeend', GULL_SVG);
    if (PERSONAL.tagline.trim()) el('div', 'tagline', escapeHtml(PERSONAL.tagline), this.root);
    if (PERSONAL.dedication.trim()) el('div', 'dedication', escapeHtml(PERSONAL.dedication), this.root);
    this.button = el('button', 'play interactive', 'Play', this.root);
    this.button.setAttribute('data-testid', 'play');
    el(
      'div',
      'title-foot',
      `<span class="keys-only"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move &nbsp; <kbd>F</kbd> borrow any vehicle &nbsp; <kbd>Esc</kbd> menu</span>` +
        `<span class="touch-only">Left thumb moves &nbsp; drag on the right to look &nbsp; Get in takes any vehicle</span>`,
      this.root,
    );
    const go = () => {
      if (this.done) return;
      this.done = true;
      window.removeEventListener('keydown', onKey);
      this.root.classList.add('gone');
      setTimeout(() => this.root.remove(), 600);
      onPlay();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
        e.preventDefault();
        go();
      }
    };
    this.button.addEventListener('click', go);
    window.addEventListener('keydown', onKey);
    parent.appendChild(this.root);
    // a focus ring on a phone just looks like a smudge
    if (!document.body.classList.contains('touch')) setTimeout(() => this.button.focus({ preventScroll: true }), 50);
  }
}
