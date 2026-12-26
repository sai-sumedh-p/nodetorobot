// The exercises: whole systems to write from an empty folder. This list is small, because every page
// loads it. The questions themselves are made in the folder exercises, each from a number.

// id: [title, what it is about, minutes, 1 easy to 4 very hard, levels to do before]
export const EXERCISES = {
  report: [
    'One node, two topics',
    'One program sends a standard message and a message of your own, again and again.',
    30,
    1,
    ['c1', 'c2', 'c5'],
  ],
  decide: [
    'Listen, decide, tell',
    'The sensor is there already. Write the node that judges every message, with a limit that can be changed.',
    25,
    1,
    ['c1', 'c2', 'c3', 'b2'],
  ],
  repair: [
    'Repair a program',
    'Somebody has written a node, or a server and its client, and it does not work. Read the errors, and find three mistakes.',
    20,
    2,
    ['c1', 'c2', 'c3', 'c5'],
  ],
  inspect: [
    'Look into a running system',
    'Nothing to write. Find out with commands who sends what, how often, and what is wrong.',
    20,
    2,
    ['a2', 'a3', 'b2', 'e1'],
  ],
  three: [
    'Three nodes and a message of your own',
    'A sensor, a guard and a logger: a small system, complete, from an empty folder.',
    50,
    3,
    ['c1', 'c2', 'c3', 'c5', 'b2'],
  ],
  stop: [
    'Three nodes and an emergency stop',
    'Standard messages for a sensor, the speed and the position, and a flag that stops the robot.',
    50,
    3,
    ['c1', 'c2', 'c3', 'b2'],
  ],
  ask: [
    'A service with a type of your own',
    'One program answers, the other one asks. You define the question and the answer.',
    35,
    3,
    ['b1', 'c5'],
  ],
  job: [
    'A long job that reports its progress',
    'An action with a type of your own: a goal, news on the way, a result, and a way to cancel.',
    40,
    3,
    ['b3', 'c5', 'e3'],
  ],
  hard: [
    'The complete safety system',
    'Harder than an exam: a stop that stays, a reset, a sensor that falls silent, QoS, and one launch file for everything.',
    90,
    4,
    ['c5', 'c6', 'c7', 'e1', 'e2'],
  ],
};
export const EXERCISE_IDS = Object.keys(EXERCISES);
/** How many different questions of a kind can be asked for. */
export const QUESTIONS = 999;
/** Minutes when it is done as in an exam: half as much again, in steps of five. */
export const examMinutes = (kind) => Math.round((EXERCISES[kind][2] * 1.5) / 5) * 5;
/** "three-17" is question 17 of the kind "three", and "three-17-exam" the same against the clock. */
export const isExercise = (x) => {
  const m = /^([a-z]+)(?:-(\d{1,3})(-exam)?)?$/.exec(x);
  return !!m && m[1] in EXERCISES && (m[2] === undefined || Number(m[2]) >= 1);
};
/** Another question of the same kind. */
export const anyQuestion = (kind, not = 0) => {
  let n;
  do n = 1 + Math.floor(Math.random() * QUESTIONS);
  while (n === not);
  return `${kind}-${n}`;
};
