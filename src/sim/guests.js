// Guest identities (who visits) and skill levels.

export const SKILL_LEVELS = [
  { min: -Infinity, name: 'First-timer' },
  { min: 0.8, name: 'Beginner' },
  { min: 1.5, name: 'Intermediate' },
  { min: 2.4, name: 'Advanced' },
  { min: 3.4, name: 'Expert' },
];

export const MAX_SKILL = 4.6;

export function skillLevelIndex(skill) {
  let idx = 0;
  for (let i = 0; i < SKILL_LEVELS.length; i++) if (skill >= SKILL_LEVELS[i].min) idx = i;
  return idx;
}

export function skillName(skill) {
  return SKILL_LEVELS[skillLevelIndex(skill)].name;
}

const FIRST = [
  'Ada', 'Ben', 'Cleo', 'Dev', 'Ella', 'Finn', 'Gus', 'Hana', 'Ivo', 'June', 'Kai', 'Lena', 'Milo', 'Nia',
  'Otto', 'Pia', 'Quinn', 'Rosa', 'Sami', 'Tess', 'Uma', 'Vik', 'Wren', 'Yuki', 'Zane', 'Ari', 'Bea',
  'Cal', 'Dara', 'Eli', 'Faye', 'Gabe', 'Ines', 'Jo', 'Kit', 'Luca', 'Maya', 'Noor', 'Omar', 'Rhea',
  'Sol', 'Theo', 'Vera', 'Wes', 'Xan', 'Yara', 'Zoe', 'Remy', 'Ivy', 'Hugo',
];

const PREFERENCES = ['groomers', 'cruising', 'steeps', 'scenery', 'speed', 'powder'];

const JACKETS = ['#e4572e', '#f3a712', '#29335c', '#669bbc', '#a8c686', '#c1121f', '#7b2cbf', '#ff6f91', '#2ec4b6', '#ffbf69', '#3d5a80', '#ee6c4d'];
const HATS = ['#fdfcdc', '#f07167', '#00afb9', '#fed9b7', '#ffd166', '#8338ec', '#06d6a0', '#ef476f'];

// Share of new visitors at each ability band: [first-timers, beginner/intermediate, advanced, expert].
const MIXES = {
  beginners: [0.5, 0.8, 0.94],
  mixed: [0.32, 0.64, 0.86],
  experts: [0.12, 0.32, 0.64],
};

/** A name for person number n (staff), without touching any random stream. */
export function personName(n, salt = 0) {
  const k = Math.abs(Math.imul(n + 1, 2654435761) ^ salt) >>> 0;
  return `${FIRST[k % FIRST.length]} ${String.fromCharCode(65 + ((k >>> 8) % 26))}.`;
}

export function makeGuest(rng, id, mix = 'mixed') {
  // Mix of abilities among new visitors.
  const [a, b, c] = MIXES[mix] || MIXES.mixed;
  const r = rng.next();
  let skill;
  if (r < a) skill = rng.range(0.2, 0.9);
  else if (r < b) skill = rng.range(1.2, 2.1);
  else if (r < c) skill = rng.range(2.1, 3.1);
  else skill = rng.range(3.1, 4.2);
  return {
    id,
    name: `${rng.pick(FIRST)} ${String.fromCharCode(65 + rng.int(0, 25))}.`,
    skill,
    preference: rng.pick(PREFERENCES),
    visits: 0,
    lastMood: null,
    jacket: rng.pick(JACKETS),
    pants: rng.pick(['#2b2d42', '#3d405b', '#5c677d', '#1b263b', '#6b705c']),
    hat: rng.pick(HATS),
    totalRuns: 0,
  };
}
