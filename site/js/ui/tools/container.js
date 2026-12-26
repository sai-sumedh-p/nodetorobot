// Project starter: a few questions, then a complete project as a ZIP file.
import { copy, h, icon, paint } from '../dom.js';
import { goodName, makeProject } from '../../data/project.js';
import { save, zip } from '../../data/zip.js';
import { seg } from '../tools.js';

const LANG = {
  py: 'py',
  cpp: 'cpp',
  hpp: 'cpp',
  xml: 'xml',
  xacro: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  sh: 'sh',
};
export default async function container(root) {
  const o = { name: 'my_robot', distro: 'lyrical', lang: 'py', pc: 'linux', docker: true, ci: true };
  let files = [];
  let open = null;
  const tree = h('div', { class: 'files-tree', role: 'tree', 'aria-label': 'Files of the project' });
  const text = h('pre', { tabindex: 0 });
  const title = h('span', { class: 'files-name' });
  const warn = h('p', { class: 'tool-state', role: 'status' });
  const go = h(
    'button',
    {
      type: 'button',
      class: 'btn big run',
      onclick: () => save(`${o.name}.zip`, zip(files), 'application/zip'),
    },
    'Download the project',
  );
  const field = (label, key, ph) => {
    const i = h('input', {
      type: 'text',
      value: o[key] || '',
      placeholder: ph,
      oninput: () => {
        o[key] = i.value.trim() || undefined;
        make();
      },
    });
    return h('label', { class: 'field' }, h('span', {}, label), i);
  };
  const tick = (label, key) =>
    h(
      'label',
      { class: 'tick' },
      h('input', {
        type: 'checkbox',
        checked: o[key],
        onchange: (e) => {
          o[key] = e.target.checked;
          make();
        },
      }),
      label,
    );
  const show = (f) => {
    open = f.name;
    title.textContent = f.name;
    const ext = f.name.split('.').pop();
    text.replaceChildren(
      h('code', { html: paint(/Dockerfile$/.test(f.name) ? 'sh' : LANG[ext] || '', f.data) }),
    );
    text.scrollTop = 0;
    draw();
  };
  const draw = () => {
    const dirs = new Set();
    const rows = [];
    for (const f of [...files].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = f.name.split('/');
      p.slice(1, -1).forEach((d, i) => {
        const k = p.slice(0, i + 2).join('/');
        if (!dirs.has(k)) {
          dirs.add(k);
          rows.push(h('div', { class: 'dir', style: { '--d': i + 1 } }, `${d}/`));
        }
      });
      rows.push(
        h(
          'button',
          {
            type: 'button',
            role: 'treeitem',
            class: f.name === open ? 'on' : '',
            style: { '--d': p.length - 1 },
            onclick: () => show(f),
          },
          p.at(-1),
        ),
      );
    }
    tree.replaceChildren(...rows);
  };
  const make = () => {
    const n = o.name || '';
    if (!goodName(n)) {
      warn.textContent =
        'The name may contain small letters, digits and underscores, and must begin with a letter.';
      go.disabled = true;
      return;
    }
    go.disabled = false;
    files = makeProject(o);
    warn.textContent = `${files.length} files. ${o.distro === 'jazzy' ? 'Jazzy on Ubuntu 24.04.' : 'Lyrical on Ubuntu 26.04.'}`;
    show(
      files.find((f) => f.name === open) ||
        files.find((f) => f.name.endsWith(o.lang === 'py' ? '/base.py' : '/base.cpp')) ||
        files[1],
    );
  };
  root.append(
    h(
      'div',
      { class: 'starter' },
      h(
        'div',
        { class: 'starter-form' },
        field('Name of the robot', 'name', 'my_robot'),
        seg(
          'Version of ROS 2',
          [
            ['lyrical', 'Lyrical'],
            ['jazzy', 'Jazzy'],
          ],
          o.distro,
          (v) => {
            o.distro = v;
            make();
          },
        ),
        seg(
          'Language',
          [
            ['py', 'Python'],
            ['cpp', 'C++'],
          ],
          o.lang,
          (v) => {
            o.lang = v;
            make();
          },
        ),
        seg(
          'Your computer',
          [
            ['linux', 'Ubuntu, or Windows with WSL'],
            ['mac', 'Mac'],
          ],
          o.pc,
          (v) => {
            o.pc = v;
            make();
          },
        ),
        h(
          'div',
          { class: 'row' },
          field('Your name', 'who', 'for the label of the packages'),
          field('Email', 'mail', 'you@example.com'),
        ),
        tick('Containers: one for VS Code, one for the robot', 'docker'),
        tick('Automatic checks on GitHub', 'ci'),
        go,
        warn,
      ),
      h(
        'div',
        { class: 'starter-files' },
        tree,
        h(
          'div',
          { class: 'starter-text' },
          h(
            'div',
            { class: 'files-bar' },
            title,
            h('span', { class: 'gap' }),
            h(
              'button',
              { type: 'button', class: 'mini', onclick: () => copy(text.textContent) },
              icon('copy', 16),
              'Copy',
            ),
          ),
          text,
        ),
      ),
    ),
    h(
      'div',
      { class: 'prose starter-how' },
      h('h2', {}, 'What you get'),
      h(
        'p',
        {},
        'A small robot with two wheels that runs at once, also without hardware: a base driver with a safety stop, a model for RViz, a launch file, settings, tests. Replace one function with your own motor code, and it drives for real.',
      ),
      h('h2', {}, 'How to start it'),
      h(
        'ol',
        {},
        h('li', {}, 'Unpack the ZIP file. On Windows, put it into your Ubuntu home, not onto the desktop.'),
        h(
          'li',
          {},
          'With VS Code and Docker: open the folder and choose "Reopen in Container". Nothing else has to be installed.',
        ),
        h(
          'li',
          {},
          'In the terminal: ',
          h('code', {}, 'colcon build --symlink-install'),
          ', then ',
          h('code', {}, 'source install/setup.bash'),
          ', then ',
          h('code', {}, 'ros2 launch my_robot_bringup robot.launch.py'),
          '.',
        ),
        h(
          'li',
          {},
          'In a second terminal: ',
          h('code', {}, 'ros2 run teleop_twist_keyboard teleop_twist_keyboard'),
          '. Drive.',
        ),
      ),
      h(
        'p',
        { class: 'fine' },
        'All kinds of projects, in Python and C++, for Lyrical and Jazzy, were built, tested and started with the real ROS 2 in Docker on a fresh Linux computer. Nobody has tried them on Windows or on a Mac yet. If something does not start, please tell us.',
      ),
      h(
        'p',
        {},
        'More about it: ',
        h('a', { href: '#concepts/docker' }, 'Containers'),
        ', ',
        h('a', { href: '#concepts/project' }, 'Plan a big project'),
        ', ',
        h('a', { href: '#concepts/first-robot' }, 'Build your first robot'),
        '.',
      ),
    ),
  );
  make();
  return null;
}
