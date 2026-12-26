// The shop screens: a store she has stopped at (buy, and use what she owns)
// and Gear in the pause menu (carry a gun, change outfit, bring a car round).
// Drawn into the pause menu's panel; the game does the buying.

import { VEHICLES, type VehicleKind } from '../config/tuning';
import {
  CARS,
  GUNS,
  OUTFITS,
  PAINTS,
  priceOf,
  UPGRADES,
  VEST,
  type Gun,
  type Outfit,
  type Purchase,
  type ShopData,
} from '../shop/catalogue';
import type { StoreId } from '../shop/stores';
import { el, escapeHtml } from './dom';

export interface ShopActions {
  money(): number;
  shop(): ShopData;
  /** Her level: rank outfits wait for it. */
  level(): number;
  /** Buy it: null when done, or why not. */
  buy(p: Purchase): string | null;
  equipGun(id: string): void;
  wear(id: string): void;
  /** Bring one of her cars round (closes the menu). */
  callCar(index: number): void;
  /** Back to the street. */
  close(): void;
}

const MPH = 2.237;
const money = (n: number) => `$${n.toLocaleString('en-GB')}`;
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

function gunLine(g: Gun): string {
  if (g.projectile === 'grenade') return `Thrown · reach ${g.range} m · goes bang`;
  if (g.projectile === 'rocket') return `Explosive · reach ${g.range} m`;
  const rate = 1 / g.cooldown;
  const per = rate >= 2 ? `${Math.round(rate)} shots a second` : `a shot every ${g.cooldown.toFixed(1)} s`;
  return `${g.auto ? 'Automatic · ' : ''}${g.pellets > 1 ? `${g.pellets} pellets · ` : ''}reach ${g.range} m · ${per}`;
}

function kindLabel(g: Gun): string {
  return g.projectile ? 'Explosive' : g.auto ? 'Automatic' : g.pellets > 1 ? 'Close range' : '';
}

/** A row: name, blurb, a detail line on the left; whatever buttons on the right. */
function row(list: HTMLElement, id: string, name: string, kind: string, blurb: string, detail: string): { side: HTMLElement; info: HTMLElement } {
  const r = el('div', 'crow shop', '', list);
  r.dataset.id = id;
  const info = el('div', 'cinfo', '', r);
  el('div', 'cname', `${escapeHtml(name)}${kind ? ` <span class="ckind">${escapeHtml(kind)}</span>` : ''}`, info);
  if (blurb) el('div', 'cblurb', escapeHtml(blurb), info);
  if (detail) el('div', 'ctargets', escapeHtml(detail), info);
  return { side: el('div', 'cside', '', r), info };
}

function swatches(parent: HTMLElement, colours: number[]): void {
  const s = el('div', 'swatches', '', parent);
  for (const c of colours) el('span', 'swatch', '', s).style.background = hex(c);
}

function outfitColours(o: Outfit): number[] {
  const l = o.look;
  return [l.jacket || l.top || 0xd8732a, l.top ?? 0xf6f1e8, l.bottom ?? 0x2f4a7a, l.shoes ?? 0x7fc8b0];
}

interface Ctx {
  body: HTMLElement;
  a: ShopActions;
  status: HTMLElement;
  redraw: () => void;
}

/** A Buy button: tries, and either redraws or says why not. */
function buyButton(ctx: Ctx, side: HTMLElement, p: Purchase, testId: string, label?: string): void {
  const price = priceOf(ctx.a.shop(), p, ctx.a.level());
  if (typeof price === 'string') {
    el('div', 'cmedal', escapeHtml(price), side);
    return;
  }
  const b = el('button', ctx.a.money() >= price ? 'primary' : 'poor', `${label ?? 'Buy'} ${money(price)}`, side);
  b.setAttribute('data-testid', testId);
  b.onclick = () => {
    const why = ctx.a.buy(p);
    if (why) ctx.status.textContent = why;
    else ctx.redraw();
  };
}

function gunRows(ctx: Ctx, list: HTMLElement, owned: boolean): void {
  const s = ctx.a.shop();
  for (const g of GUNS) {
    const has = s.guns.includes(g.id);
    if (owned && !has) continue;
    const { side } = row(list, g.id, g.name, kindLabel(g), g.blurb, gunLine(g));
    if (!has) buyButton(ctx, side, { kind: 'gun', id: g.id }, `buy-${g.id}`);
    else if (s.gun === g.id) el('div', 'cmedal m3', 'In hand', side);
    else {
      const b = el('button', '', 'Carry', side);
      b.setAttribute('data-testid', `use-${g.id}`);
      b.onclick = () => {
        ctx.a.equipGun(g.id);
        ctx.redraw();
      };
    }
  }
}

function outfitRows(ctx: Ctx, list: HTMLElement, owned: boolean): void {
  const s = ctx.a.shop();
  for (const o of OUTFITS) {
    const has = s.outfits.includes(o.id);
    if (owned && !has) continue;
    const { side, info } = row(list, o.id, o.name, o.level ? 'Rank' : o.perk ? 'Perk' : '', o.blurb, '');
    swatches(info, outfitColours(o));
    if (!has) buyButton(ctx, side, { kind: 'outfit', id: o.id }, `buy-${o.id}`);
    else if (s.outfit === o.id) el('div', 'cmedal m3', 'Wearing', side);
    else {
      const b = el('button', '', 'Wear', side);
      b.setAttribute('data-testid', `use-${o.id}`);
      b.onclick = () => {
        ctx.a.wear(o.id);
        ctx.redraw();
      };
    }
  }
}

function garageRows(ctx: Ctx, list: HTMLElement): void {
  const s = ctx.a.shop();
  if (!s.cars.length) {
    el('p', 'note', 'No cars of her own yet. Gullhaven Motors, at the top of the quay, sells them.', list);
    return;
  }
  s.cars.forEach((c, i) => {
    const spec = VEHICLES[c.kind];
    const { side, info } = row(list, `car-${i}`, spec.name, 'Hers', '', '');
    swatches(info, [c.color]);
    const b = el('button', 'primary', 'Bring it here', side);
    b.setAttribute('data-testid', `call-${i}`);
    b.onclick = () => ctx.a.callCar(i);
  });
}

/** The paint she has picked for each car on sale (kept while the screen is open). */
const picked = new Map<VehicleKind, number>();

function carRows(ctx: Ctx, list: HTMLElement): void {
  for (const offer of CARS) {
    const spec = VEHICLES[offer.kind];
    const { side, info } = row(list, offer.kind, spec.name, spec.twoWheeler ? 'Scooter' : '', offer.blurb, `Top speed ${Math.round(spec.topSpeed * MPH)} mph`);
    const paint = picked.get(offer.kind) ?? PAINTS[0]!;
    const sw = el('div', 'swatches pick', '', info);
    for (const c of PAINTS) {
      const b = el('button', `swatch${c === paint ? ' on' : ''}`, '', sw);
      b.style.background = hex(c);
      b.setAttribute('aria-label', 'Paint');
      b.onclick = () => {
        picked.set(offer.kind, c);
        ctx.redraw();
      };
    }
    buyButton(ctx, side, { kind: 'car', car: offer.kind, color: paint }, `buy-${offer.kind}`);
  }
}

function upgradeRows(ctx: Ctx, list: HTMLElement): void {
  const s = ctx.a.shop();
  for (const u of UPGRADES) {
    const lvl = s.upgrades[u.id];
    const pips = `${'\u25A0'.repeat(lvl)}${'\u25A1'.repeat(u.prices.length - lvl)}`;
    const { side } = row(list, u.id, u.name, '', u.blurb, `${pips}  Level ${lvl} of ${u.prices.length}`);
    buyButton(ctx, side, { kind: 'upgrade', id: u.id }, `upgrade-${u.id}`, 'Fit');
  }
}

function header(body: HTMLElement, title: string, note: string, a: ShopActions): void {
  body.innerHTML = '';
  el('h2', '', escapeHtml(title), body);
  const top = el('div', 'shoptop', '', body);
  el('p', 'note', escapeHtml(note), top);
  el('div', 'cash-pill', money(a.money()), top).setAttribute('data-testid', 'shop-cash');
}

/** A store she has stopped at. */
export function renderStore(body: HTMLElement, store: { id: StoreId; name: string; blurb: string }, a: ShopActions): void {
  const scroll = body.scrollTop;
  header(body, store.name, store.blurb, a);
  body.setAttribute('data-store', store.id);
  const list = el('div', 'challenges shoplist', '', body);
  list.setAttribute('data-testid', 'store');
  const status = el('p', 'note status', '', body);
  const ctx: Ctx = { body, a, status, redraw: () => renderStore(body, store, a) };
  if (store.id === 'guns') {
    gunRows(ctx, list, false);
    const s = a.shop();
    const { side } = row(list, 'vest', VEST.name, 'Armour', VEST.blurb, '');
    if (s.vest) el('div', 'cmedal m3', 'Wearing', side);
    else buyButton(ctx, side, { kind: 'vest' }, 'buy-vest');
  } else if (store.id === 'clothes') {
    outfitRows(ctx, list, false);
  } else {
    el('h3', 'shoph', 'Cars for sale', list);
    carRows(ctx, list);
    el('h3', 'shoph', 'Upgrades for every car of hers', list);
    upgradeRows(ctx, list);
    el('h3', 'shoph', 'Her garage', list);
    garageRows(ctx, list);
  }
  body.appendChild(status);
  const btns = el('div', 'btns', '', body);
  const close = el('button', 'primary', 'Back to the street', btns);
  close.setAttribute('data-testid', 'store-close');
  close.onclick = () => a.close();
  body.scrollTop = scroll;
}

/** Gear, from the pause menu: what she owns. */
export function renderGear(body: HTMLElement, a: ShopActions, back: () => void): void {
  const scroll = body.scrollTop;
  header(body, 'Gear', 'What she owns. Buy more at the shops: the green rings, marked $ on the map.', a);
  const list = el('div', 'challenges shoplist', '', body);
  list.setAttribute('data-testid', 'gear');
  const status = el('p', 'note status', '', body);
  const ctx: Ctx = { body, a, status, redraw: () => renderGear(body, a, back) };
  el('h3', 'shoph', 'Guns', list);
  gunRows(ctx, list, true);
  el('h3', 'shoph', 'Outfits', list);
  outfitRows(ctx, list, true);
  el('h3', 'shoph', 'Her cars', list);
  garageRows(ctx, list);
  body.appendChild(status);
  const btns = el('div', 'btns', '', body);
  const b = el('button', 'primary', 'Back', btns);
  b.onclick = back;
  body.scrollTop = scroll;
}
