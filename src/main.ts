// Boot: check WebGL 2, load physics, build the world, show the title.

import './ui/styles.css';
import { installDebug } from './core/debug';
import { initPhysics } from './core/physics';
import { Game } from './game';
import { stopTapZoom } from './ui/noZoom';
import { enterFullscreen } from './ui/pause';
import { TitleScreen } from './ui/title';

function hasWebGL2(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

function showFatal(title: string, lines: string[]): void {
  const boot = document.getElementById('boot');
  boot?.remove();
  const d = document.createElement('div');
  d.className = 'nogl';
  d.innerHTML = `<h1>${title}</h1>${lines.map((l) => `<p>${l}</p>`).join('')}`;
  document.body.appendChild(d);
}

// before anything can be tapped: a quick second tap must never zoom the page
const tapZoom = stopTapZoom();

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  if (!hasWebGL2()) {
    showFatal('Gullhaven needs WebGL 2', [
      'Your browser could not start 3D graphics, so the seaside will have to wait.',
      'Try the latest Chrome, Edge, Firefox or Safari, and make sure hardware acceleration is switched on in the browser settings.',
    ]);
    return;
  }
  const fill = document.getElementById('boot-fill') as HTMLElement | null;
  const msg = document.getElementById('boot-msg') as HTMLElement | null;
  // boot timings, for the tests and for anyone curious (window.__bootLog)
  const log: { step: string; t: number }[] = [{ step: 'script', t: performance.now() }];
  (window as unknown as { __bootLog: typeof log }).__bootLog = log;
  const progress = (f: number, m: string) => {
    if (fill) fill.style.width = `${Math.round(5 + f * 95)}%`;
    if (msg) msg.textContent = m;
    log.push({ step: m, t: performance.now() });
  };
  progress(0.05, 'Putting the kettle on');
  await initPhysics();
  progress(0.2, 'Filling the sea');

  const debug = import.meta.env.DEV || params.has('debug');
  const level = params.get('level') === 'test' ? 'test' : 'city';
  const game = new Game(document.getElementById('viewport')!, document.getElementById('ui')!, { level, debug });
  await game.build(progress);
  if (debug) {
    installDebug(game);
    (window as unknown as { __tapZoom: typeof tapZoom }).__tapZoom = tapZoom;
  }
  game.start();

  requestAnimationFrame(() => log.push({ step: 'first frame', t: performance.now() }));
  const bootEl = document.getElementById('boot');
  bootEl?.classList.add('gone');
  setTimeout(() => bootEl?.remove(), 700);

  const ui = document.getElementById('ui')!;
  const start = () => {
    // inside the tap itself: browsers only allow fullscreen from a gesture
    if (game.touch.active) enterFullscreen();
    void game.play();
  };
  if (params.has('autoplay')) start();
  else new TitleScreen(ui, start);
}

boot().catch((err) => {
  console.error(err);
  showFatal('Something went wrong', ['The game could not start. Reloading the page usually fixes it.', String(err?.message ?? err)]);
});
