// Game rules chosen on the new-resort screen. Plain data, so a save can store them.

export const DEFAULT_RULES = {
  money: true, // false = free play: building costs nothing and there are no bills
  startCash: 60000,
  broke: 'loan', // 'loan' (one rescue, then game over), 'gameover', or 'debt' (keep going)
  unlockAll: false, // skip research and milestone locks
  guests: 1, // multiplier on how many guests come
  skillMix: 'mixed', // 'beginners', 'mixed' or 'experts'
  injuries: true,
  dayLength: 1, // multiplier on how long a day lasts in real time
  seasons: true, // false = endless winter: every day is a ski day
  pauseSummer: true, // stop the clock when summer starts
  snowLuck: 'normal', // 'reliable', 'normal' or 'fickle' snow years
};

/** The choices offered on the new-resort screen. `money` marks rows that only matter in tycoon mode. */
export const RULE_OPTIONS = [
  {
    key: 'money',
    label: 'Mode',
    choices: [
      { value: true, label: 'Tycoon', help: 'Build with the money you earn.' },
      { value: false, label: 'Free play', help: 'No money: build anything, no bills.' },
    ],
  },
  {
    key: 'startCash',
    label: 'Starting cash',
    money: true,
    choices: [
      { value: 30000, label: '$30k' },
      { value: 60000, label: '$60k' },
      { value: 120000, label: '$120k' },
    ],
  },
  {
    key: 'broke',
    label: 'If you go broke',
    money: true,
    choices: [
      { value: 'loan', label: 'One rescue', help: 'The bank bails you out once.' },
      { value: 'gameover', label: 'Game over', help: 'No second chances.' },
      { value: 'debt', label: 'Keep going', help: 'Your cash can go below zero.' },
    ],
  },
  {
    key: 'seasons',
    label: 'Seasons',
    choices: [
      { value: true, label: 'Summer & winter', help: 'Build in summer, ski in winter. Holidays, season passes and a yearly report.' },
      { value: false, label: 'Endless winter', help: 'No summers: every day is a ski day.' },
    ],
  },
  {
    key: 'pauseSummer',
    label: 'When summer starts',
    seasons: true,
    choices: [
      { value: true, label: 'Pause', help: 'The clock stops so you can plan the summer’s projects.' },
      { value: false, label: 'Keep going', help: 'Summer runs straight on after the season report.' },
    ],
  },
  {
    key: 'snowLuck',
    label: 'Snow',
    choices: [
      { value: 'reliable', label: 'Reliable', help: 'Never a thin snow year, and fewer warm spells.' },
      { value: 'normal', label: 'Normal', help: 'Some winters are thin, some are huge.' },
      { value: 'fickle', label: 'Fickle', help: 'Thin years and warm spells come often. Snowmaking matters.' },
    ],
  },
  {
    key: 'unlockAll',
    label: 'Upgrades',
    choices: [
      { value: false, label: 'Earn them', help: 'Research and goals unlock the top tiers.' },
      { value: true, label: 'All unlocked', help: 'Every upgrade is available from day one.' },
    ],
  },
  {
    key: 'guests',
    label: 'Guests',
    choices: [
      { value: 0.6, label: 'Quiet' },
      { value: 1, label: 'Normal' },
      { value: 1.6, label: 'Crowds' },
    ],
  },
  {
    key: 'skillMix',
    label: 'Skiers',
    choices: [
      { value: 'beginners', label: 'Learners' },
      { value: 'mixed', label: 'Mixed' },
      { value: 'experts', label: 'Experts' },
    ],
  },
  {
    key: 'injuries',
    label: 'Injuries',
    choices: [
      { value: true, label: 'On' },
      { value: false, label: 'Off', help: 'Skiers still fall, but never get hurt.' },
    ],
  },
  {
    key: 'dayLength',
    label: 'Day length',
    choices: [
      { value: 0.7, label: 'Short' },
      { value: 1, label: 'Normal' },
      { value: 1.5, label: 'Long' },
    ],
  },
];

export function normalizeRules(rules = {}) {
  const out = { ...DEFAULT_RULES };
  for (const opt of RULE_OPTIONS) {
    if (opt.choices.some((c) => c.value === rules[opt.key])) out[opt.key] = rules[opt.key];
  }
  return out;
}

const NAME_A = ['Pine', 'Bluebird', 'Marmot', 'Silver', 'Fox', 'Cedar', 'Raven', 'Elk', 'Juniper', 'Aspen', 'Hollow', 'Frost', 'Lynx', 'Otter', 'Tamarack', 'Whistle', 'Copper', 'Larch', 'Ptarmigan', 'Stellar'];
const NAME_B = ['Basin', 'Peak', 'Mountain', 'Ridge', 'Valley', 'Bowl', 'Hollow', 'Notch', 'Summit', 'Pass', 'Hill', 'Crest'];

export function randomResortName(rng = Math.random) {
  const a = NAME_A[Math.floor(rng() * NAME_A.length)];
  let b = NAME_B[Math.floor(rng() * NAME_B.length)];
  if (a === b) b = 'Peak';
  return `${a} ${b}`;
}

/** Tidy a name someone typed. Returns null if nothing usable is left. */
export function cleanName(text, max = 32) {
  const name = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return name || null;
}
