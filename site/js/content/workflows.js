// The whole way from an empty folder to a running program, one file for each topic. The format:
//   # topics-py                 one way: the topic, and py, cpp or any
//   ## Title                    a step
//   @run 1 command              a command for terminal 1
//   ## In the simulator only    this entire step is omitted from the real ROS 2 test export
//   @real 1 command             the same, but only for a real ROS 2, not for the simulator here
//   @see text                   what appears then, word for word
//   @file path + code fence     a whole file
//   @add path after text + code fence   lines for a file that is there, below that text
//   Everything else is text. tests/workflows.mjs does all of it, in both languages.
import { asset } from '../core/where.js';

export const WORKFLOWS = {
  nodes: 'Your first package with a node',
  topics: 'A talker and a listener',
  services: 'The famous one: add_two_ints',
  ownsrv: 'Your own service: AddThreeInts',
  ownmsg: 'Your own message: Num',
  actions: 'Your own action: Fibonacci',
  parameters: 'A node with a parameter',
  launch: 'A package with a launch file',
  frames: 'One turtle follows the other',
  urdf: 'A package for your robot model',
  callbacks: 'A callback that waits for an answer',
  qos: 'A sender and a listener that agree',
  testing: 'A package with tests',
  bags: 'A node that records by itself',
  cameras: 'Finding edges with OpenCV',
  lifecycle: 'A managed node of your own',
  composition: 'A component of your own',
  navigation: 'Send a goal with Nav2 Simple Commander',
  control: 'Move an arm with ros2_control',
  perception: 'Find an orange marker with a camera and OpenCV',
  gazebo: 'Your own robot in your own world',
};
export function parseWorkflows(src) {
  const out = {};
  let W = null;
  let S = null;
  let text = [];
  let take = null;
  let fence = false;
  const flush = () => {
    const md = text.join('\n').replace(/^\n+|\s+$/g, '');
    if (md) S.items.push({ md });
    text = [];
  };
  for (const line of src.replace(/\r/g, '').split('\n')) {
    let m;
    if (take) {
      if (take.lang === undefined) {
        if (!(m = /^```(\w*)$/.exec(line))) throw new Error(`A code fence is missing after ${take.path}`);
        take.lang = m[1];
        take.code = '';
      } else if (line === '```') {
        S.items.push(take);
        take = null;
      } else take.code += `${line}\n`;
      continue;
    }
    if (line.startsWith('```')) fence = !fence;
    else if (!fence && (m = /^# (\w+)-(py|cpp|any)$/.exec(line))) {
      if (S) flush();
      S = null;
      W = (out[m[1]] ||= {})[m[2]] = [];
      continue;
    } else if (!fence && (m = /^## (.*)$/.exec(line))) {
      if (S) flush();
      W.push((S = { title: m[1], items: [] }));
      continue;
    } else if (!fence && (m = /^@(\w+) (.*)$/.exec(line))) {
      flush();
      const [, k, v] = m;
      if (k === 'run' || k === 'real') S.items.push({ t: Number(v[0]), run: v.slice(2), real: k === 'real' });
      else if (k === 'see') S.items.push({ see: v });
      else if (k === 'file') take = { path: v };
      else if (k === 'add') {
        const [path, after] = v.split(/ after (.*)/);
        take = { path, after };
      } else throw new Error(`Unknown line @${k}`);
      continue;
    }
    if (S) text.push(line);
    else if (line.trim()) throw new Error(`Text before the first step: ${line}`);
  }
  if (S) flush();
  return out;
}
const got = new Map();
/** The ways for one topic: { py: [steps], cpp: [steps] }. */
export function workflow(id) {
  if (!got.has(id))
    got.set(
      id,
      fetch(asset(`js/content/workflows/${id}.md`))
        .then((r) => {
          if (!r.ok) throw new Error(`workflow ${id}: ${r.status}`);
          return r.text();
        })
        .then((t) => parseWorkflows(t)[id]),
    );
  return got.get(id).catch((e) => {
    got.delete(id);
    throw e;
  });
}
