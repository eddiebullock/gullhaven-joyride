// Phones zoom the page on a quick second tap. iPhone Safari ignores the
// viewport's maximum-scale and user-scalable since iOS 10, and in scrolling
// panels (touch-action: pan-y) it still double-tap zooms, so tapping a button
// twice quickly blew the whole game up. The cure that works everywhere:
// cancel the second tap's touchend, which is what the zoom waits for, and
// send the click it would have made ourselves, so every tap still counts.

/** Two taps closer together than this (ms) are a double tap to the browser. */
const QUICK = 350;
/** A touch that moves further than this (px) is a drag or a scroll, not a tap. */
const SLOP = 10;

function typesText(el: Element | null): boolean {
  if (!el) return false;
  if (el.closest('textarea, select, [contenteditable=""], [contenteditable="true"]')) return true;
  const input = el.closest('input');
  return !!input && !['range', 'checkbox', 'radio', 'button', 'submit'].includes(input.type);
}

/** Install once, on the document. Returns how many taps it has rescued (for the tests). */
export function stopTapZoom(doc: Document = document): { rescued: number } {
  const stats = { rescued: 0 };
  const starts = new Map<number, { x: number; y: number }>();
  let lastTap = -Infinity;
  doc.addEventListener(
    'touchstart',
    (e) => {
      for (const t of Array.from(e.changedTouches)) starts.set(t.identifier, { x: t.clientX, y: t.clientY });
    },
    { capture: true, passive: true },
  );
  doc.addEventListener(
    'touchend',
    (e) => {
      const t = e.changedTouches[0];
      if (!t || e.changedTouches.length !== 1) return;
      const s = starts.get(t.identifier);
      starts.delete(t.identifier);
      if (!s || Math.hypot(t.clientX - s.x, t.clientY - s.y) > SLOP) return;
      const now = e.timeStamp;
      const quick = now - lastTap < QUICK;
      lastTap = now;
      // the game's own touch pad cancels its taps already; text boxes keep their own double tap (select a word)
      if (!quick || e.defaultPrevented || !e.cancelable || typesText(e.target as Element)) return;
      e.preventDefault();
      const hit = doc.elementFromPoint(t.clientX, t.clientY) ?? (e.target as Element);
      stats.rescued++;
      hit.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: doc.defaultView,
          detail: 1,
          clientX: t.clientX,
          clientY: t.clientY,
          screenX: t.screenX,
          screenY: t.screenY,
        }),
      );
    },
    { passive: false },
  );
  doc.addEventListener(
    'touchcancel',
    (e) => {
      for (const t of Array.from(e.changedTouches)) starts.delete(t.identifier);
    },
    { capture: true, passive: true },
  );
  return stats;
}
