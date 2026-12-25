// turtlesim: the window, its turtles and the nodes that ship with it.
import { rosContext } from '../engine/machine.js';
import { TAU, normAngle } from '../engine/util.js';

const SIZE = 500 / 45; // the window is 500 px wide, 45 px to a unit
const f6 = (x) => x.toFixed(6);

class Turtle {
  constructor(win, name, x, y, theta) {
    const n = win.node;
    Object.assign(this, {
      win,
      name,
      x,
      y,
      theta,
      lin: 0,
      liny: 0,
      ang: 0,
      lastCmd: -1e9,
      pen: { r: 179, g: 184, b: 255, w: 3, on: true },
      goal: null,
      look: win.count++ % 8,
    });
    this.start = win.sys.sched.now;
    const T = 'geometry_msgs/msg/Twist';
    this.ends = [
      n.sub(
        `${name}/cmd_vel`,
        T,
        (m) => {
          this.lastCmd = win.sys.sched.now;
          this.lin = m.linear.x;
          this.liny = win.node.get('holonomic') ? m.linear.y : 0;
          this.ang = m.angular.z;
        },
        7,
      ),
      (this.posePub = n.pub(`${name}/pose`, 'turtlesim_msgs/msg/Pose', 7)),
      (this.colorPub = n.pub(`${name}/color_sensor`, 'turtlesim_msgs/msg/Color', 7)),
      n.serve(`${name}/set_pen`, 'turtlesim_msgs/srv/SetPen', (r, done) => {
        this.pen = { r: r.r, g: r.g, b: r.b, w: r.width || 1, on: !r.off };
        done({});
      }),
      n.serve(`${name}/teleport_absolute`, 'turtlesim_msgs/srv/TeleportAbsolute', (r, done) => {
        this.jump(r.x, r.y, r.theta);
        done({});
      }),
      n.serve(`${name}/teleport_relative`, 'turtlesim_msgs/srv/TeleportRelative', (r, done) => {
        const th = this.theta + r.angular;
        this.jump(this.x + Math.cos(th) * r.linear, this.y + Math.sin(th) * r.linear, th);
        done({});
      }),
      n.actionServer(`${name}/rotate_absolute`, 'turtlesim_msgs/action/RotateAbsolute', {
        execute: (h) => {
          if (this.goal && !this.goal.finished) {
            n.log('warn', 'Rotation goal received before a previous goal finished. Aborting previous goal');
            this.goal.abort({ delta: this.goalStart - this.theta });
          }
          this.goal = h;
          this.goalStart = this.theta;
          this.lastCmd = -1e9;
        },
      }),
    ];
  }

  jump(x, y, th) {
    this.stroke(x, y);
    this.x = x;
    this.y = y;
    this.theta = normAngle(th);
  }
  stroke(x, y) {
    if (this.pen.on && (Math.abs(x - this.x) > 1e-5 || Math.abs(y - this.y) > 1e-5))
      this.win.line(this.x, this.y, x, y, this.pen);
  }

  step(dt) {
    const now = this.win.sys.sched.now;
    if (now - this.lastCmd > 1000) {
      this.lin = 0;
      this.liny = 0;
      this.ang = 0;
    }
    const h = this.goal;
    if (h) {
      const left = normAngle(h.goal.theta - this.theta);
      if (h.canceling) {
        this.win.node.log('info', 'Rotation goal canceled');
        h.canceled({ delta: this.goalStart - this.theta });
        this.goal = null;
        this.ang = 0;
      } else if (now - this.lastCmd < 1000) {
        this.win.node.log('warn', 'Velocity command received during rotation goal. Aborting goal');
        h.abort({ delta: this.goalStart - this.theta });
        this.goal = null;
      } else if (Math.abs(left) < 0.02) {
        this.win.node.log('info', 'Rotation goal completed successfully');
        h.succeed({ delta: this.goalStart - this.theta });
        this.goal = null;
        this.ang = 0;
      } else {
        this.ang = Math.sign(left);
        this.lin = 0;
        h.feedback({ remaining: left });
      }
    }
    this.theta = normAngle(this.theta + this.ang * dt);
    let x = this.x + (Math.cos(this.theta) * this.lin - Math.sin(this.theta) * this.liny) * dt;
    let y = this.y + (Math.sin(this.theta) * this.lin + Math.cos(this.theta) * this.liny) * dt;
    if (x < 0 || x > SIZE || y < 0 || y > SIZE) {
      if (now - (this.lastWall || -1e9) > 250) {
        this.win.node.log('warn', `Oh no! I hit the wall! (Clamping from [x=${f6(x)}, y=${f6(SIZE - y)}])`);
        this.lastWall = now;
      }
      this.hits = (this.hits || 0) + 1;
      x = Math.min(SIZE, Math.max(0, x));
      y = Math.min(SIZE, Math.max(0, y));
    }
    this.stroke(x, y);
    this.x = x;
    this.y = y;
    const f = Math.fround;
    this.posePub.publish({
      x: f(x),
      y: f(y),
      theta: f(this.theta),
      linear_velocity: f(Math.hypot(this.lin, this.liny) * (this.lin < 0 ? -1 : 1)),
      angular_velocity: f(this.ang),
    });
    const c = this.win.bg();
    this.colorPub.publish(c);
  }

  remove() {
    this.ends.forEach((e) => this.win.node.drop(e));
  }
}

export class TurtleWindow {
  constructor(sys, node) {
    this.sys = sys;
    this.node = node;
    this.turtles = new Map();
    this.count = 0;
    this.lines = [];
    this.clears = 0;
    this.size = SIZE;
    sys.turtles.add(this);
    sys.emit('world');
  }

  bg() {
    const g = (k) => this.node.get(`background_${k}`);
    return { r: g('r'), g: g('g'), b: g('b') };
  }
  line(x0, y0, x1, y1, pen) {
    const l = this.lines.at(-1);
    // Long straight runs are merged so a day of driving stays cheap to draw.
    if (l && l.pen === pen && l.x1 === x0 && l.y1 === y0) {
      const a = Math.atan2(l.y1 - l.y0, l.x1 - l.x0);
      const b = Math.atan2(y1 - y0, x1 - x0);
      if (Math.abs(normAngle(a - b)) < 1e-4) {
        l.x1 = x1;
        l.y1 = y1;
        return;
      }
    }
    this.lines.push({ x0, y0, x1, y1, pen });
    if (this.lines.length > 30000) this.lines.splice(0, 5000);
  }
  clear() {
    this.lines = [];
    this.clears++;
  }
  spawn(x, y, th, name) {
    let nm = name;
    if (!nm) {
      let i = 1;
      do nm = `turtle${i++}`;
      while (this.turtles.has(nm));
    }
    if (this.turtles.has(nm)) {
      this.node.log('error', `A turtle named [${nm}] already exists`);
      return '';
    }
    const t = new Turtle(this, nm, x, y, th);
    this.turtles.set(nm, t);
    this.node.log('info', `Spawning turtle [${nm}] at x=[${f6(x)}], y=[${f6(y)}], theta=[${f6(th)}]`);
    this.sys.emit('world');
    return nm;
  }
  close() {
    this.sys.turtles.delete(this);
    this.sys.emit('world');
  }
}

async function turtlesimNode(p) {
  const c = rosContext(p);
  const n = c.node('turtlesim');
  n.sub('/parameter_events', 'rcl_interfaces/msg/ParameterEvent', () => {}, 'params');
  const col = (d) => ({ description: `${d} channel of the background color`, int_range: [0, 255, 1] });
  n.declare('background_b', { t: 'integer', v: 255 }, col('Blue'));
  n.declare('background_g', { t: 'integer', v: 86 }, col('Green'));
  n.declare('background_r', { t: 'integer', v: 69 }, col('Red'));
  n.declare('holonomic', { t: 'bool', v: false }, { description: 'If true, then turtles will be holonomic' });
  n.log('info', `Starting turtlesim with node name ${n.fq}`);
  const w = new TurtleWindow(p.sys, n);
  p.defer(() => w.close());
  w.spawn(5.544445, 5.544445, 0);
  n.serve('clear', 'std_srvs/srv/Empty', (r, done) => {
    n.log('info', 'Clearing turtlesim.');
    w.clear();
    done({});
  });
  n.serve('reset', 'std_srvs/srv/Empty', (r, done) => {
    n.log('info', 'Resetting turtlesim.');
    for (const t of w.turtles.values()) t.remove();
    w.turtles.clear();
    w.clear();
    w.count = 0;
    w.spawn(5.544445, 5.544445, 0);
    done({});
  });
  n.serve('spawn', 'turtlesim_msgs/srv/Spawn', (r, done) =>
    done({ name: w.spawn(r.x, r.y, r.theta, r.name) }),
  );
  n.serve('kill', 'turtlesim_msgs/srv/Kill', (r, done) => {
    const t = w.turtles.get(r.name);
    if (!t) n.log('error', `Tried to kill turtle [${r.name}], which does not exist`);
    else {
      t.remove();
      w.turtles.delete(r.name);
      p.sys.emit('world');
    }
    done({});
  });
  n.timer(16, () => {
    for (const t of w.turtles.values()) t.step(0.016);
  });
  return p.forever();
}

async function teleop(p) {
  const c = rosContext(p);
  const n = c.node('teleop_turtle');
  n.declare('scale_angular', { t: 'double', v: 2 });
  n.declare('scale_linear', { t: 'double', v: 2 });
  const pub = n.pub('turtle1/cmd_vel', 'geometry_msgs/msg/Twist', 1);
  const act = n.actionClient('turtle1/rotate_absolute', 'turtlesim_msgs/action/RotateAbsolute');
  p.out(
    "Reading from keyboard\n---------------------------\nUse arrow keys to move the turtle.\nUse g|b|v|c|d|e|r|t keys to rotate to absolute orientations. 'f' to cancel a rotation.\n'q' to quit.\n",
  );
  if (!p.tty || p.fromLaunch) return p.forever();
  let goal = null;
  return p.wait(
    new Promise((resolve) => {
      p.tty.onKey = (k) => {
        if (!p.alive) return;
        const mv = {
          '\x1b[A': [1, 0],
          '\x1b[B': [-1, 0],
          '\x1b[C': [0, -1],
          '\x1b[D': [0, 1],
          '\x1bOA': [1, 0],
          '\x1bOB': [-1, 0],
          '\x1bOC': [0, -1],
          '\x1bOD': [0, 1],
        }[k];
        if (mv) {
          pub.publish({
            linear: { x: mv[0] * n.get('scale_linear'), y: 0, z: 0 },
            angular: { x: 0, y: 0, z: mv[1] * n.get('scale_angular') },
          });
          p.sys.emit('drive', p);
          return;
        }
        const rot = {
          g: 0,
          t: Math.PI / 4,
          r: Math.PI / 2,
          e: (3 * Math.PI) / 4,
          d: Math.PI,
          c: (-3 * Math.PI) / 4,
          v: -Math.PI / 2,
          b: -Math.PI / 4,
        }[k.toLowerCase()];
        if (rot !== undefined)
          act.sendCb(
            { theta: rot },
            {
              accepted: (h) => {
                goal = h;
              },
              result: () => {
                goal = null;
              },
            },
          );
        else if (k.toLowerCase() === 'f') goal?.cancel();
        else if (k.toLowerCase() === 'q') {
          p.sys.sched.woke = true;
          resolve(0);
        }
      };
      p.defer(() => {
        if (p.tty) p.tty.onKey = null;
      });
    }),
  );
}

async function drawSquare(p) {
  const n = rosContext(p).node('draw_square');
  const pub = n.pub('turtle1/cmd_vel', 'geometry_msgs/msg/Twist', 1);
  let pose = null;
  let goal = null;
  let state = 'fwd';
  let start = null;
  n.sub('turtle1/pose', 'turtlesim_msgs/msg/Pose', (m) => {
    pose = m;
  });
  const send = (x, z) => pub.publish({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z } });
  n.timer(16, () => {
    if (!pose) return;
    if (!start) start = { ...pose };
    if (state === 'fwd') {
      if (Math.hypot(pose.x - start.x, pose.y - start.y) > 2) {
        state = 'turn';
        goal = normAngle(start.theta + TAU / 4);
        send(0, 0);
        n.log('info', 'Reached goal');
      } else send(1, 0);
    } else if (Math.abs(normAngle(goal - pose.theta)) < 0.01) {
      state = 'fwd';
      start = { ...pose, theta: goal };
      send(0, 0);
      n.log('info', 'Reached goal');
    } else send(0, 0.4);
  });
  return p.forever();
}

async function mimic(p) {
  const n = rosContext(p).node('turtle_mimic');
  const pub = n.pub('output/cmd_vel', 'geometry_msgs/msg/Twist', 1);
  n.sub(
    'input/pose',
    'turtlesim_msgs/msg/Pose',
    (m) =>
      pub.publish({
        linear: { x: m.linear_velocity, y: 0, z: 0 },
        angular: { x: 0, y: 0, z: m.angular_velocity },
      }),
    1,
  );
  return p.forever();
}

export const turtlesimPkg = {
  name: 'turtlesim',
  version: '1.9.3',
  desc: 'turtlesim is a tool made for teaching ROS and ROS packages.',
  execs: { turtlesim_node: turtlesimNode, turtle_teleop_key: teleop, draw_square: drawSquare, mimic },
  launch: {
    'multisim.launch.py': {
      text: "from launch import LaunchDescription\nimport launch_ros.actions\n\n\ndef generate_launch_description():\n    return LaunchDescription([\n        launch_ros.actions.Node(\n            namespace='turtlesim1', package='turtlesim',\n            executable='turtlesim_node', output='screen'),\n        launch_ros.actions.Node(\n            namespace='turtlesim2', package='turtlesim',\n            executable='turtlesim_node', output='screen'),\n    ])\n",
      ir: [
        { type: 'node', pkg: 'turtlesim', exec: 'turtlesim_node', ns: 'turtlesim1', output: 'screen' },
        { type: 'node', pkg: 'turtlesim', exec: 'turtlesim_node', ns: 'turtlesim2', output: 'screen' },
      ],
    },
  },
};
