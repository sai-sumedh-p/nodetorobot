// The robots and things of the physics lab, as MJCF: the text format of MuJoCo.
//
// Every robot has two kinds of shapes. The simple ones (group 3) are what the
// physics knows: they have the weight and touch the floor. The others (group 1)
// are only for the eyes.

const COLORS = {
  yellow: '1 .76 .1',
  ivory: '.94 .91 .86',
  red: '.88 .19 .09',
  blue: '.24 .42 .94',
  teal: '.07 .65 .58',
  orange: '1 .42 .06',
  pink: '.93 .37 .59',
  lime: '.65 .85 .18',
  dark: '.17 .18 .2',
  glow: '.72 .95 1',
};

/** A shape only for the eyes. */
const skin = (type, color, rest, alpha = 1) =>
  `<geom type="${type}" ${rest} rgba="${COLORS[color]} ${alpha}" group="1" contype="0" conaffinity="0" mass="0"/>`;
/** The same shape on the left and on the right side. */
const both = (make) => make(1) + make(-1);

const file = (name, body, { actuator = '', sensor = '', option = '' } = {}) => `<mujoco model="${name}">
  <compiler angle="degree"/>
  <option timestep="0.002" integrator="implicitfast"${option}/>
  <default>
    <default class="body"><geom group="3"/></default>
  </default>
  <worldbody>
    <geom name="floor" type="plane" size="0 0 .05" friction="1.2 .02 .001"/>
${body}
  </worldbody>
${actuator && `  <actuator>\n${actuator}\n  </actuator>\n`}${sensor && `  <sensor>\n${sensor}\n  </sensor>\n`}</mujoco>
`;
const IMU =
  '    <gyro site="imu"/>\n    <accelerometer site="imu"/>\n    <framequat objtype="site" objname="imu"/>';

// ---- two wheels ----

const wheel = (side, y) => `      <body name="wheel_${side}" pos="0 ${y} 0">
        <joint name="wheel_${side}_joint" type="hinge" axis="0 1 0" damping="0.0008" armature="0.0001"/>
        <geom class="body" type="cylinder" size=".05 .012" euler="90 0 0" mass=".051"/>
        ${skin('cylinder', 'dark', 'size=".05 .012" euler="90 0 0"')}
        ${skin('cylinder', 'yellow', 'size=".034 .0135" euler="90 0 0"')}
        ${[0, 60, 120].map((a) => skin('box', 'ivory', `size=".031 .0142 .0045" euler="0 ${a} 0"`)).join('\n        ')}
        ${skin('cylinder', 'red', 'size=".011 .0155" euler="90 0 0"')}
      </body>`;

const balance = file(
  'wobble',
  `    <body name="body" pos="0 0 .05">
      <freejoint name="root"/>
      <geom name="chassis" class="body" type="box" size=".03 .06 .02" pos="0 0 .02" mass=".35"/>
      <geom name="mast" class="body" type="box" size=".018 .05 .075" pos="0 0 .115" mass=".451"/>
      <site name="imu" pos="0 0 .04"/>
      ${skin('box', 'red', 'size=".034 .064 .025" pos="0 0 .022"')}
      ${skin('box', 'dark', 'size=".036 .045 .004" pos="0 0 .052"')}
      ${skin('box', 'yellow', 'size=".027 .05 .034" pos="0 0 .09"')}
      ${skin('box', 'ivory', 'size=".003 .028 .016" pos=".026 0 .09"')}
      ${skin('cylinder', 'dark', 'size=".013 .01" pos="0 0 .132"')}
      ${skin('box', 'ivory', 'size=".034 .046 .029" pos=".002 0 .168"')}
      ${skin('box', 'dark', 'size=".004 .036 .018" pos=".034 0 .17"')}
      ${both((s) => skin('sphere', 'glow', `size=".0085" pos=".0375 ${s * 0.017} .171"`))}
      ${both((s) => skin('capsule', 'teal', `size=".003" fromto="0 ${s * 0.024} .196 -.004 ${s * 0.032} .222"`))}
      ${both((s) => skin('sphere', 'teal', `size=".0075" pos="-.005 ${s * 0.0335} .227"`))}
      ${both((s) => skin('sphere', 'dark', `size=".012" pos="0 ${s * 0.054} .108"`))}
      ${both((s) => skin('capsule', 'blue', `size=".0085" fromto="0 ${s * 0.058} .106 .022 ${s * 0.066} .07"`))}
${wheel('left', 0.085)}
${wheel('right', -0.085)}
    </body>`,
  {
    actuator:
      '    <motor name="left" joint="wheel_left_joint" ctrllimited="true" ctrlrange="-.5 .5"/>\n    <motor name="right" joint="wheel_right_joint" ctrllimited="true" ctrlrange="-.5 .5"/>',
    sensor: IMU,
  },
);

// ---- four legs ----

const LEGS = [
  ['front_left', 0.095, 0.066],
  ['front_right', 0.095, -0.066],
  ['rear_left', -0.095, 0.066],
  ['rear_right', -0.095, -0.066],
];
const leg = (name, x, y) => `      <body name="${name}_upper" pos="${x} ${y} 0">
        <joint name="${name}_hip" axis="0 1 0" range="-90 90" damping=".04" armature=".002"/>
        <geom class="body" type="capsule" fromto="0 0 0 0 0 -.09" size=".014" mass=".08"/>
        ${skin('cylinder', 'dark', 'size=".021 .011" euler="90 0 0"')}
        ${skin('cylinder', 'yellow', 'size=".01 .0125" euler="90 0 0"')}
        ${skin('capsule', 'blue', 'size=".0155" fromto="0 0 -.012 0 0 -.078"')}
        <body name="${name}_lower" pos="0 0 -.09">
          <joint name="${name}_knee" axis="0 1 0" range="0 140" damping=".03" armature=".002"/>
          <geom class="body" type="capsule" fromto="0 0 0 0 0 -.09" size=".011" mass=".04"/>
          <geom name="${name}_foot" class="body" type="sphere" pos="0 0 -.092" size=".017" mass=".02" friction="1.4 .02 .001"/>
          ${skin('cylinder', 'dark', 'size=".016 .0125" euler="90 0 0"')}
          ${skin('capsule', 'ivory', 'size=".0105" fromto="0 0 -.01 0 0 -.08"')}
          ${skin('sphere', 'dark', 'size=".017" pos="0 0 -.092"')}
        </body>
      </body>`;

const walker = file(
  'fourlegs',
  `    <body name="body" pos="0 0 .165">
      <freejoint name="root"/>
      <geom name="torso" class="body" type="box" size=".12 .05 .025" mass="1.1"/>
      <geom name="head" class="body" type="box" size=".028 .032 .024" pos=".14 0 .03" mass=".082"/>
      <site name="imu"/>
      ${skin('box', 'yellow', 'size=".118 .047 .028"')}
      ${skin('box', 'ivory', 'size=".074 .034 .008" pos="-.012 0 .031"')}
      ${skin('box', 'dark', 'size=".03 .02 .006" pos="-.03 0 .042"')}
      ${skin('box', 'red', 'size=".014 .049 .03" pos=".112 0 0"')}
      ${skin('capsule', 'dark', 'size=".014" fromto=".115 0 .02 .14 0 .045"')}
      ${skin('box', 'ivory', 'size=".034 .037 .028" pos=".163 0 .062"')}
      ${skin('box', 'dark', 'size=".004 .029 .017" pos=".196 0 .066"')}
      ${both((s) => skin('sphere', 'glow', `size=".0078" pos=".199 ${s * 0.014} .068"`))}
      ${skin('box', 'dark', 'size=".012 .012 .006" pos=".199 0 .043"')}
      ${both((s) => skin('capsule', 'teal', `size=".0075" fromto=".15 ${s * 0.031} .088 .14 ${s * 0.04} .118"`))}
      ${skin('capsule', 'orange', 'size=".006" fromto="-.118 0 .015 -.155 0 .06"')}
      ${skin('sphere', 'orange', 'size=".0105" pos="-.158 0 .064"')}
${LEGS.map((l) => leg(...l)).join('\n')}
    </body>`,
  {
    actuator: LEGS.flatMap(([n]) =>
      ['hip', 'knee'].map(
        (j) => `    <position joint="${n}_${j}" kp="14" kv=".35" forcelimited="true" forcerange="-3.5 3.5"/>`,
      ),
    ).join('\n'),
    sensor: IMU,
  },
);

// ---- four propellers ----

const ROTORS = [
  ['front_left', 0.09, 0.09, -1],
  ['front_right', 0.09, -0.09, 1],
  ['rear_left', -0.09, 0.09, 1],
  ['rear_right', -0.09, -0.09, -1],
];
const drone = file(
  'drone',
  `    <body name="body" pos="0 0 .045">
      <freejoint name="root"/>
      <geom name="hull" class="body" type="box" size=".055 .055 .02" mass=".34"/>
      <site name="imu"/>
      ${skin('ellipsoid', 'ivory', 'size=".07 .056 .03" pos="0 0 .006"')}
      ${skin('ellipsoid', 'red', 'size=".05 .058 .016" pos="-.012 0 .018"')}
      ${skin('box', 'dark', 'size=".006 .032 .014" pos=".06 0 .006"')}
      ${both((s) => skin('sphere', 'glow', `size=".0075" pos=".066 ${s * 0.015} .008"`))}
${ROTORS.map(
  (
    [n, x, y],
    i,
  ) => `      <geom class="body" type="cylinder" size=".058 .008" pos="${x} ${y} .018" mass=".04"/>
      <site name="${n}" pos="${x} ${y} .022"/>
      ${skin('capsule', 'yellow', `size=".0075" fromto="${x * 0.35} ${y * 0.35} .006 ${x} ${y} .01"`)}
      ${skin('cylinder', 'dark', `size=".013 .012" pos="${x} ${y} .012"`)}
      ${skin('cylinder', i < 2 ? 'teal' : 'orange', `size=".056 .0012" pos="${x} ${y} .027"`, 0.45)}
      ${skin('sphere', 'dark', `size=".006" pos="${x} ${y} .029"`)}`,
).join('\n')}
      ${both((s) => skin('capsule', 'dark', `size=".0045" fromto="-.05 ${s * 0.05} -.032 .05 ${s * 0.05} -.032"`))}
      ${both((s) => skin('capsule', 'dark', `size=".0035" fromto="0 ${s * 0.032} -.01 0 ${s * 0.05} -.032"`))}
      <geom class="body" type="box" size=".055 .055 .004" pos="0 0 -.033" mass=".02"/>
    </body>`,
  {
    actuator: ROTORS.map(
      ([n, , , spin]) =>
        `    <motor name="${n}" site="${n}" gear="0 0 1 0 0 ${spin * 0.04}" ctrllimited="true" ctrlrange="0 5"/>`,
    ).join('\n'),
    sensor: IMU,
  },
);

// ---- things without a motor ----

const STONES = ['red', 'yellow', 'blue', 'teal', 'pink'];
function stones() {
  let out = '';
  let a = -0.6;
  for (let i = 0; i < 40; i++) {
    const r = 0.55 + i * 0.007;
    out += `    <body name="d${i}" pos="${(r * Math.cos(a)).toFixed(3)} ${(r * Math.sin(a)).toFixed(3)} .06" euler="0 0 ${((a * 180) / Math.PI).toFixed(1)}"><freejoint/><geom type="box" size=".03 .008 .06" mass=".05" rgba="${COLORS[STONES[i % 5]]} 1"/></body>\n`;
    a += 0.078 / r;
  }
  return out;
}
const dominoes = file(
  'dominoes',
  `${stones()}    <geom name="ramp" type="box" size=".13 .05 .006" pos=".341 -.4756 .06" xyaxes=".5117 .748 -.4226 -.8253 .5646 0" rgba="${COLORS.ivory} 1"/>
    <body name="ball" pos=".301 -.534 .147"><freejoint/><geom type="sphere" size=".04" mass=".3" condim="6" friction="1 .003 .0004" rgba="${COLORS.teal} 1"/></body>`,
);

const block = (layer, i, offset) => {
  const across = layer % 2;
  const color = COLORS[['yellow', 'ivory', 'orange'][(layer + i) % 3]];
  return `    <body name="b${layer}_${i}" pos="${across ? 0 : offset} ${across ? offset : 0} ${(0.0155 + layer * 0.0305).toFixed(4)}"><freejoint/><geom type="box" size="${across ? '.074 .024' : '.024 .074'} .015" mass=".06" rgba="${color} 1"/></body>\n`;
};
const tower = file(
  'tower',
  `${Array.from({ length: 10 }, (_, l) => [-0.05, 0, 0.05].map((o, i) => block(l, i, o)).join('')).join('')}    <body name="ball" pos="-.7 .02 .05"><freejoint/><geom type="sphere" size=".05" mass=".6" condim="6" friction="1 .003 .0004" rgba="${COLORS.red} 1"/></body>`,
);

/**
 * name: what people call it. cmd: the topic for its motors. unit: what the
 * numbers on that topic mean. hold: motor values at the beginning.
 * start: the first pose.
 */
export const MODELS = {
  balance: {
    name: 'Balancing robot',
    cmd: '/effort_controller/commands',
    unit: 'Nm for the left and the right wheel',
    start: (d) => {
      d.qpos[3] = Math.cos(0.03);
      d.qpos[5] = Math.sin(0.03);
    },
    xml: balance,
  },
  walker: {
    name: 'Four legs',
    cmd: '/position_controller/commands',
    unit: 'angles in rad: hip and knee of front left, front right, rear left, rear right',
    hold: [-0.65, 1.3, -0.65, 1.3, -0.65, 1.3, -0.65, 1.3],
    start: (d) => {
      d.qpos[2] = 0.165;
      for (let i = 0; i < 4; i++) {
        d.qpos[7 + 2 * i] = -0.65;
        d.qpos[8 + 2 * i] = 1.3;
      }
    },
    xml: walker,
  },
  drone: {
    name: 'Drone',
    cmd: '/thrust_controller/commands',
    unit: 'thrust in N: front left, front right, rear left, rear right',
    xml: drone,
  },
  dominoes: { name: 'Dominoes', xml: dominoes },
  tower: { name: 'A tower to knock over', xml: tower },
};

// ---- the SO-101 arm at its table ----

export const CUBE = 0.0125; // half an edge, in metres
export const CUBES = [
  [0.22, -0.13, 'red'],
  [0.255, -0.045, 'blue'],
  [0.25, 0.035, 'teal'],
  [0.19, -0.055, 'pink'],
];
/** Goes around so101.xml of the MuJoCo Menagerie. */
export const ARM_SCENE = `<mujoco model="arm and cubes">
  <include file="so101.xml"/>
  <worldbody>
    <geom name="floor" type="plane" size="0 0 .05" friction="1 .005 .0001"/>
${CUBES.map(
  ([x, y, c], i) =>
    `    <body name="cube_${i}" pos="${x} ${y} ${CUBE}" euler="0 0 ${Math.atan2(y, x).toFixed(4)}"><freejoint/><geom type="box" size="${CUBE} ${CUBE} ${CUBE}" density="450" friction="1 .005 .0005" condim="4" rgba="${COLORS[c]} 1"/></body>`,
).join('\n')}
  </worldbody>
</mujoco>
`;
