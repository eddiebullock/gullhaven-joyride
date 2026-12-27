// Everything player-facing that might be personalised lives here.
// Change these and rebuild; nothing else needs touching.

export interface PersonalConfig {
  /** Game title shown on the title screen, tab and README. */
  gameTitle: string;
  /** Poster tagline under the title. */
  tagline: string;
  heroName: string;
  heroHair: 'blonde';
  /** Optional line under the title. Empty string hides it. */
  dedication: string;
  /** Extra shop names, plates, billboard lines or pet names. Mixed into the lists below. */
  inJokes: string[];
}

export const PERSONAL: PersonalConfig = {
  gameTitle: 'Smal Joyride',
  tagline: 'She smashes everything.',
  heroName: 'Smal',
  heroHair: 'blonde',
  dedication: '',
  inJokes: [],
};

/** First name, used in friendly messages. */
export const HERO_FIRST_NAME = PERSONAL.heroName.split(' ')[0] ?? PERSONAL.heroName;

export const SHOP_NAMES: string[] = [
  'The Salty Spoon',
  'Rock Pool Rentals',
  "Kipper's Kiosk",
  'Two Scoops',
  'Pebble & Pint',
  'Gull\u2019s Rest B&B',
  'Harbour Lights Laundrette',
  'Finch & Daughters',
  'The Jolly Winkle',
  'Sandy Bottoms Swimwear',
  'Brine & Dandy',
  'Hook, Line & Sinker',
  'Deckchair Doctor',
  'Fudge Almighty',
  'Wetsuit Willies',
  'The Pier Pantry',
  ...PERSONAL.inJokes,
];

export const NUMBER_PLATES: string[] = [
  'GU11 HVN',
  'CH1P5',
  'SAND 1',
  'W1NKL',
  'BR1NY',
  'KIPP3R',
  'PIER 9',
  'T1DES',
  'FUDG3',
  'GULL 4',
  ...PERSONAL.inJokes.map((s) => s.toUpperCase().slice(0, 8)),
];

export const BILLBOARDS: string[] = [
  'MIND THE GULLS',
  'DRIZZLE ICES: 99 FLAVOURS, 3 IN STOCK',
  'VISIT THE PIER (AT OWN RISK)',
  "TIDE'S OUT? LUCKY YOU",
  'GULLHAVEN: NOW WITH MORE SUN',
  'NO BALL GAMES (EXCEPT THE BIG ONE)',
  ...PERSONAL.inJokes,
];

/** Her second dog, the one who comes and goes (Biscuit is always with her). */
export const SCOUT_NAME = 'Scout';

export const PET_NAMES: string[] = ['Biscuit', 'Admiral', 'Pudding', 'Sprocket', 'Mrs Tuesday', ...PERSONAL.inJokes];

/** Short complaints from pedestrians. */
export const COMPLAINTS: string[] = [
  'Oi!',
  'Honestly!',
  'My chips!',
  'Not again!',
  'Watch it!',
  'Young lady!',
  'I was walking there!',
  'Steady on!',
  'Rude.',
  'I shall be writing a letter.',
  'Mind my perm!',
  'Unbelievable.',
  'Disgraceful!',
  'Every summer...',
  'Was that necessary?',
  'Ow. Ow. Ow.',
];

export const RADIO_STATIONS = [
  { id: 'surf', name: 'Breakwater 98.2', tagline: 'Twang from the tideline' },
  { id: 'electro', name: 'Neon Tide 101.5', tagline: 'Arcade lights after dark' },
  { id: 'dream', name: 'Low Cloud 88.8', tagline: 'For long drives home' },
] as const;
