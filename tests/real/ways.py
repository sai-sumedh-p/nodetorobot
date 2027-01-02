"""Goes the whole way of every page on a real ROS 2, as a reader would.

python3 tests/real/ways.py out/ways.json [PART/PARTS] [WORD]      (inside a container osrf/ros:DISTRO-desktop)
"""
import json
import os
import pty
import re
import select
import shutil
import signal
import sys
import time

DISTRO = os.environ['ROS_DISTRO']
HOME = '/root'
ENV = {**os.environ, 'HOME': HOME, 'QT_QPA_PLATFORM': 'xcb' if 'DISPLAY' in os.environ else 'offscreen', 'LIBGL_ALWAYS_SOFTWARE': '1', 'TERM': 'dumb', 'PS1': '',
       'PROMPT_COMMAND': 'echo "@@$?@@"'}
DONE = re.compile(r'@@(\d+)@@')
# These have a job of their own: they bring other packages and need a virtual screen and more time.
GUIDES = ('navigation', 'control', 'perception')
OPEN = []
# 'tf error:' is an [INFO] line: Nav2 waits for the starting pose.
FAULT = re.compile(r'Traceback \(most recent|command not found|No such file|(?<!tf )error:|core dumped')


def fit(text):
    # There is no screen here, so Gazebo runs without its window.
    text = text.replace("f'-r {world}'", "f'-r -s --headless-rendering {world}'")
    text = text.replace('sudo apt', 'apt-get')  # root has no sudo here
    # The page says so itself: until Kilted, the types of the turtle were in turtlesim.
    text = text if DISTRO == 'lyrical' else text.replace('turtlesim_msgs', 'turtlesim')
    text = text.replace('/opt/ros/jazzy', f'/opt/ros/{DISTRO}')
    # The guides name Jazzy. On Lyrical the same packages have its name, and the demos live on master.
    if DISTRO == 'lyrical':
        text = text.replace('ros-jazzy-', 'ros-lyrical-').replace('-b jazzy', '-b master')
    if DISTRO == 'humble':
        text = re.sub(r'((?:tf2_ros|cv_bridge)/\w+)\.hpp', r'\1.h', text)
        text = text.replace('            id=0,\n', '').replace("'mcap'", "'sqlite3'")
        text = text.replace('rclcpp::ServicesQoS()', 'rmw_qos_profile_services_default')
    return text


class Terminal:
    def __init__(self):
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(HOME)
            os.execvpe('bash', ['bash', '--noediting', '--norc', '-i'], ENV)
        self.text = ''
        OPEN.append(self)
        self.wait(lambda: DONE.search(self.text), 10)
        self.run(f'stty -echo; source /opt/ros/{DISTRO}/setup.bash')
        self.wait(self.idle, 20)

    def idle(self):
        return DONE.search(self.text)

    def read(self):
        while select.select([self.fd], [], [], 0)[0]:
            try:
                self.text += os.read(self.fd, 65536).decode(errors='replace').replace('\r', '')
            except OSError:
                return

    def wait(self, ready, seconds):
        end = time.time() + seconds
        while time.time() < end:
            for t in OPEN:  # a terminal that nobody reads would stop its programs
                t.read()
            if ready():
                return True
            time.sleep(0.05)
        return False

    def run(self, line):
        if self.text and not self.idle():
            os.write(self.fd, b'\x03')
            self.wait(self.idle, 15)
        self.read()
        self.text = ''
        os.write(self.fd, line.encode() + b'\n')

    def close(self):
        OPEN.remove(self)
        try:
            os.write(self.fd, b'\x03')
            time.sleep(0.5)
            os.kill(self.pid, signal.SIGKILL)
            os.waitpid(self.pid, 0)
            os.close(self.fd)
        except OSError:
            pass


def go(name, steps):
    problems = []
    guide = name.startswith(GUIDES)
    shutil.rmtree(f'{HOME}/ros2_ws', ignore_errors=True)
    terms = {}
    for step in steps:
        items = step['items']
        for i, x in enumerate(items):
            where = f"{name}, '{step['title']}'"
            if 'code' in x:
                path = x['path'].replace('~', HOME)
                code = fit(x['code'])
                if 'after' in x:
                    with open(path) as f:
                        old = f.read()
                    after = fit(x['after'])
                    if old.count(after) != 1:
                        problems.append(f"{where}: '{after}' is there {old.count(after)} times in {path}\n{old}")
                    code = old.replace(after, f'{after}\n{code.rstrip()}')
                with open(path, 'w') as f:
                    f.write(code)
            elif 'run' in x:
                t = terms.setdefault(x['t'], None) or Terminal()
                terms[x['t']] = t
                line = fit(x['run'])
                sees = []
                for y in items[i + 1:]:
                    if 'see' not in y:
                        break
                    sees.append(fit(y['see']))
                t.run(line)
                slow = re.search('colcon|rosdep|apt(-get)? install|git clone', line)
                stays = not sees and re.search(r'ros2 (run|launch)', line)
                ready = (lambda: all(s in t.text for s in sees)) if sees else t.idle
                t.wait(lambda: ready() or t.idle(), 1200 if slow else 4 if stays else 300 if guide else 40)
                if slow:
                    t.wait(t.idle, 1200)
                # The first list can be empty, until the daemon knows everybody. The page says: ask again.
                for _ in range(4):
                    if not re.search(r' (list|info|lifecycle) ?', line) or ready() and sees:
                        break
                    time.sleep(1.5)
                    t.run(line)
                    t.wait(t.idle, 20)
                time.sleep(0.3)
                t.read()
                if 'bag_recorder ' in line + ' ':
                    time.sleep(8)  # the page says: let it run for about ten seconds
                    t.read()
                if guide and not slow:
                    print(f'    $ {line}\n      ' + t.text[-900:].strip().replace('\n', '\n      '), flush=True)
                for s in sees:
                    if s not in t.text:
                        problems.append(f"{where}: '{line}' does not show '{s}'\n{t.text[-1500:]}")
                testing = 'colcon test' in line  # one of them fails on purpose
                if not testing and (FAULT.search(t.text) or (slow and not re.search('@@0@@', t.text))):
                    lines = [x for x in t.text.split('\n') if FAULT.search(x)]
                    problems.append(f"{where}: '{line}' shows an error\n" + '\n'.join(lines[:12] or [t.text[:2500]]))
        if guide and any('launch' in x.get('run', '') for x in items):
            print('    the launch, at the end:\n      ' + terms[2].text[-2500:].replace('\n', '\n      '), flush=True)
    if name.startswith('control'):
        t = terms[3]
        t.run('ros2 topic echo /joint_states --once')
        t.wait(t.idle, 20)
        places = [float(x) for x in re.findall(r'^- (-?[\d.]+(?:e-?\d+)?)$', t.text, re.M)][:2]
        if len(places) != 2 or sorted(round(x, 1) for x in places) != [-0.4, 0.6]:
            problems.append(f'{name}: the arm did not reach 0.6 and -0.4\n{t.text[-800:]}')
    for t in terms.values():
        t.close()
    os.system('pkill -9 -f "ros2|/lib/|component_container|turtlesim|rviz2|gz sim" 2> /dev/null; ros2 daemon stop > /dev/null 2>&1')
    time.sleep(1)
    return problems


def main():
    with open(sys.argv[1]) as f:
        ways = json.load(f)
    part, parts = (int(n) for n in (sys.argv[2] if len(sys.argv) > 2 else '1/1').split('/'))
    word = sys.argv[3] if len(sys.argv) > 3 else ''
    bad = 0
    for k, (name, steps) in enumerate(ways.items()):
        if k % parts != part - 1 or word not in name:
            continue
        if 'gazebo' in name and not word:
            continue  # it has a job of its own, without Humble, where Gazebo still has other names
        if name.startswith(GUIDES) and not word:
            continue
        t0 = time.time()
        try:
            problems = go(name, steps)
        except Exception as e:  # noqa: B902
            problems = [f'{name}: {e!r}']
        bad += len(problems)
        print(f"{'FAIL' if problems else 'ok  '} {DISTRO} {name}  {time.time() - t0:.0f} s", flush=True)
        for p in problems:
            print('  ' + p.replace('\n', '\n    '), flush=True)
    sys.exit(1 if bad else 0)


main()
