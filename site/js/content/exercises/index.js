// Exercises: a question made from a number, with goals that are checked, hints, a tutor and a solution.
//
//   const def = exercise('three-17')      a task that the workbench can run
//
// The same number always gives the same question, so a teacher can hand out numbers.
import { rng } from '../../engine/util.js';
import { inTheirLanguage } from '../tutor.js';
import { EXERCISES, examMinutes, isExercise } from '../exerciselist.js';
import { SCENES } from './scenes.js';
import { ask } from './ask.js';
import { hard } from './hard.js';
import { inspect } from './inspect.js';
import { job } from './job.js';
import { repair } from './repair.js';
import { report } from './report.js';
import { decide, three } from './system.js';
import { stop } from './stop.js';

const LANGUAGES =
  'Write it in Python or in C++, as you like. The page looks at what your programs do. Its own solution is in Python.';
const MAKERS = { report, decide, repair, inspect, three, stop, ask, job, hard };

/** Splits "three-17" into the kind and the number. Without a number it is question 1. */
export const parts = (id) => {
  const [kind, no, exam] = id.split('-');
  return { kind, no: Number(no) || 1, exam: !!exam };
};
export function exercise(id) {
  if (!isExercise(id)) throw new Error('there is no such exercise');
  const { kind, no, exam } = parts(id);
  const r = rng(no * 104729 + kind.length * 7 + 5);
  // The numbers go through all robots in turn, so that neighbours never look the same.
  const pick = (list, by = 1) => list[Math.floor(no / by) % list.length];
  // Whoever has written the guard of question 7 shall not meet the same robot again in repair-7.
  const at = no * 5 + (kind === 'repair' ? 3 : kind.length);
  const d = MAKERS[kind]({ r, no, scene: SCENES[at % SCENES.length], pick });
  const [title, , minutes, hard] = EXERCISES[kind];
  const writes = kind !== 'inspect' && kind !== 'repair';
  return {
    kind,
    no,
    title: d.title,
    goal: `${title}, question ${no}${exam ? ', as in an exam' : ''}.`,
    minutes,
    hard,
    exercise: true,
    /** As in an exam: so many minutes, no help, and no ticks before the work is handed in. */
    exam: exam ? examMinutes(kind) : 0,
    py: true,
    terms: 4,
    keep: true,
    views: ['files', 'graph'],
    tabs: ['files', 'graph', 'plot', 'log'],
    ...d,
    note: writes ? LANGUAGES : '',
    steps: d.steps.map((x) => (x.look ? { ...x, look: (s) => inTheirLanguage(s, x.look(s)) } : x)),
  };
}
