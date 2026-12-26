import { describe, expect, it } from 'vitest';
import { VEHICLES } from '../../src/config/tuning';
import { defaultSave, exportCode, importCode, sanitize } from '../../src/core/save';
import {
  armourScale,
  buy,
  CARS,
  defaultShop,
  GARAGE_SIZE,
  GUNS,
  nextGun,
  OUTFITS,
  outfitLook,
  ownedGuns,
  priceOf,
  sanitizeShop,
  tunedSpec,
  UPGRADES,
} from '../../src/shop/catalogue';
import { SMAL_LOOK } from '../../src/player/model';

describe('the shops', () => {
  it('sells guns, equips them, and never sells one twice', () => {
    const save = { money: 1000, shop: defaultShop() };
    const r1 = buy(save, { kind: 'gun', id: 'rattler' });
    expect(r1).toEqual({ ok: false, reason: 'Needs $1,500 more' });
    expect(save.money).toBe(1000);
    save.money = 3000;
    expect(buy(save, { kind: 'gun', id: 'rattler' })).toEqual({ ok: true, price: 2500 });
    expect(save.money).toBe(500);
    expect(save.shop.gun).toBe('rattler');
    expect(priceOf(save.shop, { kind: 'gun', id: 'rattler' })).toBe('Owned');
    expect(buy(save, { kind: 'gun', id: 'rattler' })).toEqual({ ok: false, reason: 'Owned' });
    expect(buy(save, { kind: 'gun', id: 'bazooka' })).toEqual({ ok: false, reason: 'Not sold here' });
  });

  it('has grenades and a rocket launcher, and swaps through what she owns', () => {
    expect(GUNS.find((g) => g.id === 'grenades')?.projectile).toBe('grenade');
    expect(GUNS.find((g) => g.id === 'rocket')?.projectile).toBe('rocket');
    const shop = defaultShop();
    expect(nextGun(shop)).toBe('pea');
    shop.guns.push('rocket', 'thunderclap');
    // shop order, not the order bought
    expect(ownedGuns(shop).map((g) => g.id)).toEqual(['pea', 'thunderclap', 'rocket']);
    expect(nextGun(shop)).toBe('thunderclap');
    shop.gun = 'rocket';
    expect(nextGun(shop)).toBe('pea');
  });

  it('dresses her: an outfit changes only what it says', () => {
    const save = { money: 10_000, shop: defaultShop() };
    expect(buy(save, { kind: 'outfit', id: 'beach' }).ok).toBe(true);
    expect(save.shop.outfit).toBe('beach');
    const look = outfitLook(SMAL_LOOK, 'beach');
    expect(look.legs).toBe('shorts');
    expect(look.jacket).toBe(0);
    expect(look.hair).toBe(SMAL_LOOK.hair);
    expect(outfitLook(SMAL_LOOK, 'marmalade')).toEqual(SMAL_LOOK);
    expect(OUTFITS.filter((o) => o.perk === 'incognito')).toHaveLength(1);
  });

  it('sells cars until the garage is full, and upgrades to the top level', () => {
    const save = { money: 1e7, shop: defaultShop() };
    for (let i = 0; i < GARAGE_SIZE; i++) expect(buy(save, { kind: 'car', car: 'pip', color: 0x2f6db5 }).ok).toBe(true);
    expect(buy(save, { kind: 'car', car: 'swift', color: 0x2f6db5 })).toEqual({ ok: false, reason: 'Garage full' });
    expect(save.shop.cars[0]).toEqual({ kind: 'pip', color: 0x2f6db5 });
    // police cars are not for sale
    expect(CARS.some((c) => c.kind === 'police' || c.kind === 'warden')).toBe(false);
    const engine = UPGRADES.find((u) => u.id === 'engine')!;
    for (const p of engine.prices) expect(buy(save, { kind: 'upgrade', id: 'engine' })).toEqual({ ok: true, price: p });
    expect(priceOf(save.shop, { kind: 'upgrade', id: 'engine' })).toBe('Fully upgraded');
    expect(save.shop.upgrades.engine).toBe(engine.prices.length);
  });

  it('tunes a copy of the car, never the shared handling', () => {
    const up = { engine: 3, grip: 2, armour: 2, nitro: 1 };
    const base = VEHICLES.swift;
    const accel = base.accel;
    const t = tunedSpec('swift', up);
    expect(t).not.toBe(base);
    expect(t.accel).toBeCloseTo(accel * 1.3);
    expect(t.topSpeed).toBeCloseTo(base.topSpeed * 1.18);
    expect(t.gripRear).toBeCloseTo(base.gripRear * 1.16);
    expect(t.boostAccel).toBeCloseTo(base.boostAccel * 1.5);
    expect(base.accel).toBe(accel);
    expect(armourScale(up)).toBe(0.5);
    expect(armourScale(defaultShop().upgrades)).toBe(1);
  });

  it('drops anything odd from a saved shop', () => {
    const s = sanitizeShop({
      guns: ['rocket', 'laser', 42, 'rocket'],
      gun: 'laser',
      outfits: ['golden', '__proto__'],
      outfit: 'golden',
      cars: [{ kind: 'swift', color: 0xff0000 }, { kind: 'police', color: 1 }, { kind: 'pip', color: -5 }, 'junk'],
      upgrades: { engine: 99, grip: -3, armour: 1.5, nitro: 1, turbo: 4 },
      vest: 'yes',
    });
    expect(s.guns).toEqual(['pea', 'rocket']);
    expect(s.gun).toBe('pea');
    expect(s.outfits).toEqual(['marmalade', 'golden']);
    expect(s.outfit).toBe('golden');
    expect(s.cars).toEqual([
      { kind: 'swift', color: 0xff0000 },
      { kind: 'pip', color: 0xe24b3b },
    ]);
    expect(s.upgrades).toEqual({ engine: 3, grip: 0, armour: 0, nitro: 1 });
    expect(s.vest).toBe(false);
    expect(sanitizeShop(null)).toEqual(defaultShop());
  });

  it('keeps what she bought in the save, and in a save code', () => {
    const save = defaultSave();
    save.money = 50_000;
    buy(save, { kind: 'gun', id: 'longtom' });
    buy(save, { kind: 'outfit', id: 'night' });
    buy(save, { kind: 'car', car: 'swift', color: 0xf2c14e });
    buy(save, { kind: 'upgrade', id: 'nitro' });
    buy(save, { kind: 'vest' });
    const again = sanitize(JSON.parse(JSON.stringify(save)));
    expect(again.shop).toEqual(save.shop);
    const moved = importCode(exportCode(save), defaultSave().settings);
    expect(moved?.shop).toEqual(save.shop);
    expect(moved?.money).toBe(save.money);
    // an old save, from before the shops, loads with the starting kit
    const old = sanitize({ ...JSON.parse(JSON.stringify(save)), shop: undefined });
    expect(old.shop).toEqual(defaultShop());
  });
});
