// What kind of device this is, decided once at boot. Touch-first devices
// (phones, tablets) get the on-screen controls from the start and a lighter
// graphics default; `?touch=1` forces that on a laptop for testing.

function query(q: string): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia(q).matches;
  } catch {
    return false;
  }
}

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const forced = params.get('touch');
const coarse = query('(pointer: coarse)');
const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
// iPadOS reports itself as a Mac; the touch points give it away
const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);

export const DEVICE = {
  /** Show the touch controls from the start. */
  touchFirst: forced === '1' || (forced !== '0' && coarse),
  /** The touch controls were forced on by the URL (never auto-hide them). */
  touchForced: forced === '1',
  /** Phones and tablets: lighter graphics defaults. */
  mobile: forced === '1' || (forced !== '0' && coarse),
  ios,
  /** Device pixel ratio, capped: nobody needs more than 2 for this game. */
  dpr: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1,
};
