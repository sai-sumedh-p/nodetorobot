// Written by tests/real/results.mjs. How many answers agree with the real ROS 2, in percent.
export const MEASURED = {
  asked: '2026-12-26',
  commands: 540,
  fresh: 134,
  odd: [
    30, 72, 84, 123, 125, 171, 180, 220, 237, 247, 248, 258, 348, 349, 368, 369, 373, 376, 378, 379, 405, 431,
    490, 499, 500, 505, 525, 534,
  ],
  distros: [
    { name: 'Lyrical', now: 94.8, fresh: 83.6, old: 50.5 },
    { name: 'Jazzy', now: 77.4, fresh: 78.4, old: 48.3 },
    { name: 'Humble', now: 68.3, fresh: 70.9, old: 49.8 },
  ],
};
