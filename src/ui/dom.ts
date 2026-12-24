// Tiny DOM helper.

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  html?: string,
  parent?: HTMLElement,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export const GULL_SVG = `<svg viewBox="0 0 120 60" aria-hidden="true"><path d="M6 34 C22 14, 40 12, 58 32 C70 14, 92 8, 114 22" fill="none" stroke="#1C2B45" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 34 C22 14, 40 12, 58 32 C70 14, 92 8, 114 22" fill="none" stroke="#F6E7C8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="58" cy="33" r="5" fill="#F2932E" stroke="#1C2B45" stroke-width="2.5"/></svg>`;
