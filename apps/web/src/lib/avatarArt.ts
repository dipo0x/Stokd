// COPY of apps/mobile/src/features/avatars/art.ts (the source of truth): keep the two identical.
// The web draws the same pixel-art profile pictures the app lets people pick.
// Stokd profile pictures: an original 24×24 pixel-art PFP collection. Every character
// is a front-facing bust built from layers (base, hair or hat, eyes, accessories) and
// outlined automatically, so the set reads as one collection.
//
// Only the id is stored on the backend (users.avatar), so ids must stay in sync with
// AVATARS in backend/src/routes/users.ts.
// No imports: scripts can render this file straight to SVG for previews.

const N = 24;
const INK = '#17130F';
const WHITE = '#FFFFFF';
const GOLD = '#F2C230';
const GOLD_DARK = '#B8860B';

type Grid = (string | null)[][];

const grid = (): Grid => Array.from({ length: N }, () => Array<string | null>(N).fill(null));

function px(g: Grid, x: number, y: number, c: string | null) {
  if (x >= 0 && x < N && y >= 0 && y < N) g[y]![x] = c;
}
function rect(g: Grid, x0: number, y0: number, x1: number, y1: number, c: string | null) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(g, x, y, c);
}
function ellipse(g: Grid, cx: number, cy: number, rx: number, ry: number, c: string) {
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) px(g, x, y, c);
}
/** Paint pixels from a list of [x, y] pairs. */
function dots(g: Grid, c: string, pts: readonly (readonly [number, number])[]) {
  for (const [x, y] of pts) px(g, x, y, c);
}

/** Ink every empty pixel that touches a filled one. */
function outline(g: Grid) {
  const edge: [number, number][] = [];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (g[y]![x]) continue;
      const near = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ].some(([nx, ny]) => g[ny!]?.[nx!]);
      if (near) edge.push([x, y]);
    }
  for (const [x, y] of edge) px(g, x, y, INK);
}

// ---------------------------------------------------------------- shared body parts

/** Head, ears, neck and shoulders. Ears can be skipped for hats or helmets that cover them. */
function bust(g: Grid, skin: string, shade: string, shirt: string, { ears = true, square = false } = {}) {
  rect(g, 4, 20, 19, 23, shirt);
  px(g, 4, 20, null);
  px(g, 19, 20, null);
  rect(g, 10, 18, 13, 19, shade);
  rect(g, 7, 6, 16, 17, skin);
  if (!square) for (const [x, y] of [[7, 6], [16, 6], [7, 17], [16, 17]] as const) px(g, x, y, null);
  rect(g, 16, 8, 16, 16, shade);
  if (ears) {
    rect(g, 6, 10, 6, 12, skin);
    rect(g, 17, 10, 17, 12, shade);
  }
}

/** Two eyes looking a little to the right; `lid` gives a heavy-lidded look. */
function eyes(g: Grid, { white = WHITE, pupil = INK, lid }: { white?: string; pupil?: string; lid?: string } = {}) {
  dots(g, white, [[9, 11], [13, 11]]);
  dots(g, pupil, [[10, 11], [14, 11]]);
  if (lid) dots(g, lid, [[9, 10], [10, 10], [13, 10], [14, 10]]);
}

function mouth(g: Grid, c: string, x0 = 10, x1 = 13, y = 15) {
  rect(g, x0, y, x1, y, c);
}

function shades(g: Grid, lens = INK, shine = '#6B6B6B') {
  rect(g, 8, 10, 10, 11, lens);
  rect(g, 13, 10, 15, 11, lens);
  rect(g, 11, 10, 12, 10, lens);
  rect(g, 6, 10, 7, 10, lens);
  rect(g, 16, 10, 17, 10, lens);
  dots(g, shine, [[8, 10], [13, 10]]);
}

function goldChain(g: Grid) {
  dots(g, GOLD, [[8, 20], [9, 21], [10, 22], [11, 22], [12, 22], [13, 22], [14, 21], [15, 20]]);
  dots(g, GOLD_DARK, [[11, 23], [12, 23]]);
}

function earring(g: Grid, c = GOLD) {
  dots(g, c, [[6, 13], [6, 14]]);
}

// ---------------------------------------------------------------- the collection

type Character = {
  /** Translation key of the character's name (src/lib/i18n/en/onboarding.ts). */
  name: string;
  /** Flat backdrop colour, also used for the glow behind the big preview. */
  bg: string;
  /** Traits shown as chips in the picker, as translation keys. */
  traits: readonly string[];
  draw: (g: Grid) => void;
  /** Background decoration painted after the outline (stars, sparkles). */
  decor?: (g: Grid) => void;
};

export const avatars = {
  'pfp-01': {
    name: 'avatars.name.degen',
    bg: '#6FA8DC',
    traits: ['avatars.trait.redBeanie', 'avatars.trait.shades', 'avatars.trait.goldChain'],
    draw: (g) => {
      bust(g, '#C68B5E', '#A8714A', '#1F2A44');
      eyes(g);
      mouth(g, '#7A3B2E', 10, 12);
      px(g, 12, 13, '#A8714A');
      // Beanie with a folded cuff and pom.
      rect(g, 7, 3, 16, 7, '#D7413A');
      px(g, 7, 3, null);
      px(g, 16, 3, null);
      rect(g, 6, 7, 17, 8, '#A92E2A');
      rect(g, 11, 1, 12, 2, '#F4EFE6');
      shades(g);
      goldChain(g);
    },
  },

  'pfp-02': {
    name: 'avatars.name.bull',
    bg: '#3FA96B',
    traits: ['avatars.trait.ivoryHorns', 'avatars.trait.noseRing', 'avatars.trait.greenTee'],
    draw: (g) => {
      bust(g, '#6B3E26', '#55301D', '#E9F5EC', { ears: false });
      // Ears out sideways, horns curling up.
      rect(g, 4, 9, 6, 10, '#6B3E26');
      rect(g, 17, 9, 19, 10, '#55301D');
      dots(g, '#F3E7CF', [[6, 7], [5, 6], [4, 5], [4, 4], [4, 3], [17, 7], [18, 6], [19, 5], [19, 4], [19, 3]]);
      dots(g, '#F3E7CF', [[7, 6], [16, 6]]);
      // Tuft between the horns.
      rect(g, 10, 4, 13, 5, '#3E2416');
      eyes(g, { lid: '#55301D' });
      // Snout, nostrils, ring.
      rect(g, 9, 13, 14, 16, '#E8A39A');
      dots(g, '#9C4F48', [[10, 14], [13, 14]]);
      dots(g, GOLD, [[10, 17], [11, 18], [12, 18], [13, 17]]);
      rect(g, 4, 20, 19, 20, '#3FA96B');
    },
  },

  'pfp-03': {
    name: 'avatars.name.ape',
    bg: '#F2A93B',
    traits: ['avatars.trait.tealSnapback', 'avatars.trait.sleepyEyes', 'avatars.trait.goldHoop'],
    draw: (g) => {
      bust(g, '#5A3B26', '#4A3020', '#F4EFE6', { ears: false });
      // Big ears with light insides.
      rect(g, 5, 9, 6, 13, '#5A3B26');
      rect(g, 17, 9, 18, 13, '#4A3020');
      dots(g, '#C9A27E', [[6, 11], [17, 11]]);
      // Face mask and muzzle.
      rect(g, 8, 9, 15, 12, '#C9A27E');
      rect(g, 9, 13, 14, 16, '#C9A27E');
      px(g, 8, 9, '#5A3B26');
      px(g, 15, 9, '#5A3B26');
      eyes(g, { lid: '#A8835F' });
      dots(g, '#5A3B26', [[11, 13], [12, 13]]);
      mouth(g, '#4A2A1A', 10, 13, 15);
      // Backwards snapback.
      rect(g, 7, 3, 16, 6, '#2BB3A3');
      px(g, 7, 3, null);
      px(g, 16, 3, null);
      rect(g, 9, 6, 14, 6, '#1E8073');
      rect(g, 11, 2, 12, 2, '#1E8073');
      dots(g, GOLD, [[5, 14], [5, 15], [6, 15]]);
    },
  },

  'pfp-04': {
    name: 'avatars.name.bot',
    bg: '#F28DB2',
    traits: ['avatars.trait.antenna', 'avatars.trait.cyanVisor', 'avatars.trait.rivets'],
    draw: (g) => {
      bust(g, '#AEB6C2', '#8C95A3', '#3A3F4B', { square: true, ears: false });
      // Bolt ears.
      rect(g, 5, 10, 6, 12, '#6E7684');
      rect(g, 17, 10, 18, 12, '#6E7684');
      // Antenna with a light.
      rect(g, 11, 3, 12, 5, '#6E7684');
      rect(g, 11, 1, 12, 2, '#FF4D5E');
      // Visor.
      rect(g, 8, 10, 15, 12, '#1B2230');
      rect(g, 9, 11, 14, 11, '#3FE0F0');
      px(g, 9, 10, '#3A4458');
      // Grill mouth and rivets.
      dots(g, '#3A3F4B', [[9, 15], [11, 15], [13, 15], [15, 15], [10, 15], [12, 15], [14, 15]]);
      dots(g, '#E3E8EF', [[10, 15], [12, 15], [14, 15]]);
      dots(g, '#6E7684', [[8, 7], [15, 7], [8, 16], [15, 16]]);
      rect(g, 9, 21, 14, 22, '#3FE0F0');
    },
  },

  'pfp-05': {
    name: 'avatars.name.kitty',
    bg: '#8E6BD8',
    traits: ['avatars.trait.gingerFur', 'avatars.trait.heartShades', 'avatars.trait.whiskers'],
    draw: (g) => {
      bust(g, '#F09A3E', '#D47F2A', '#F6E2A0', { ears: false });
      // Pointy ears.
      dots(g, '#F09A3E', [[7, 3], [7, 4], [8, 4], [7, 5], [8, 5], [9, 5], [16, 3], [16, 4], [15, 4], [16, 5], [15, 5], [14, 5]]);
      dots(g, '#F7B7C4', [[8, 5], [15, 5]]);
      // Stripes.
      dots(g, '#C26A1C', [[11, 7], [12, 7], [11, 8], [8, 13], [15, 13]]);
      // Heart shades.
      const heart = '#FF4D7D';
      for (const ox of [8, 13]) {
        dots(g, heart, [[ox, 10], [ox + 2, 10], [ox, 11], [ox + 1, 11], [ox + 2, 11], [ox + 1, 12]]);
      }
      rect(g, 11, 10, 12, 10, heart);
      // Nose and mouth.
      dots(g, '#F7B7C4', [[11, 14], [12, 14]]);
      dots(g, '#7A3B2E', [[10, 15], [11, 16], [12, 16], [13, 15]]);
    },
    decor: (g) => {
      dots(g, '#FFF4E0', [[2, 13], [3, 13], [4, 13], [2, 15], [3, 15], [4, 15], [19, 13], [20, 13], [21, 13], [19, 15], [20, 15], [21, 15]]);
    },
  },

  'pfp-06': {
    name: 'avatars.name.vibes',
    bg: '#F6E2A0',
    traits: ['avatars.trait.bigAfro', 'avatars.trait.goldCans', 'avatars.trait.hoop'],
    draw: (g) => {
      ellipse(g, 11.5, 7.5, 8.5, 6.5, '#2A1E18');
      bust(g, '#7B4B2E', '#663C24', '#E84A5F');
      // Hairline back over the forehead.
      rect(g, 7, 6, 16, 7, '#2A1E18');
      dots(g, '#3E2E25', [[6, 3], [10, 2], [15, 3], [18, 6], [5, 7]]);
      eyes(g);
      dots(g, '#D96A8A', [[10, 15], [11, 15], [12, 15], [13, 15]]);
      px(g, 12, 13, '#663C24');
      // Headphones over the afro.
      rect(g, 4, 9, 5, 13, GOLD);
      rect(g, 18, 9, 19, 13, GOLD);
      dots(g, GOLD_DARK, [[5, 9], [18, 9]]);
      rect(g, 6, 1, 17, 1, GOLD);
      dots(g, GOLD, [[5, 2], [4, 3], [4, 4], [18, 2], [19, 3], [19, 4]]);
      earring(g, '#F4EFE6');
    },
  },

  'pfp-07': {
    name: 'avatars.name.moon',
    bg: '#1E2A5A',
    traits: ['avatars.trait.spaceHelmet', 'avatars.trait.freckles', 'avatars.trait.toTheMoon'],
    draw: (g) => {
      // Helmet glass behind the head, collar ring at the neck.
      ellipse(g, 11.5, 11, 9.5, 9.5, '#3A5A9E');
      bust(g, '#F2C9A5', '#DDB08A', '#F4F4F6');
      rect(g, 8, 18, 15, 19, '#D8DCE4');
      rect(g, 7, 5, 16, 7, '#C2512E');
      px(g, 7, 5, null);
      px(g, 16, 5, null);
      eyes(g, { pupil: '#2E4A8C' });
      dots(g, '#C98A6A', [[8, 13], [9, 14], [14, 13], [15, 14]]);
      mouth(g, '#B04A3E', 10, 13);
      px(g, 13, 14, '#B04A3E');
      // Glass glint.
      dots(g, '#9FC0FF', [[5, 7], [5, 8], [6, 6]]);
      rect(g, 6, 21, 7, 22, '#E84A5F');
    },
    decor: (g) => {
      dots(g, '#FFF6C9', [[1, 2], [21, 3], [22, 16], [2, 18], [20, 21]]);
    },
  },
} as const satisfies Record<string, Character>;

export type AvatarId = keyof typeof avatars;
export const avatarIds = Object.keys(avatars) as AvatarId[];

function render(id: AvatarId): Grid {
  const a: Character = avatars[id];
  const g = grid();
  a.draw(g);
  outline(g);
  a.decor?.(g);
  return g;
}

/** Full SVG markup. Pass `background: false` to draw the character on a transparent canvas. */
export function avatarSvg(id: AvatarId, { background = true }: { background?: boolean } = {}) {
  const g = render(id);
  let rects = '';
  // One rect per horizontal run of the same colour keeps the markup small.
  for (let y = 0; y < N; y++) {
    let x = 0;
    while (x < N) {
      const c = g[y]![x];
      let end = x;
      while (end + 1 < N && g[y]![end + 1] === c) end++;
      if (c) rects += `<rect x="${x}" y="${y}" width="${end - x + 1}" height="1" fill="${c}"/>`;
      x = end + 1;
    }
  }
  const bg = background ? `<rect width="${N}" height="${N}" fill="${avatars[id].bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges">${bg}${rects}</svg>`;
}
