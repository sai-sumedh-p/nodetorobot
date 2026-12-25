"""Plays the exam tasks of NodeToRobot on a real ROS 2, in real terminals.

python3 tests/real/run.py cases.json results.json   (inside a container with ROS 2)

Every task gets an empty home folder and its own ROS_DOMAIN_ID. The commands and
files are those of the site. Then ros2 itself says if the work is right.
"""
import json
import math
import os
import pty
import re
import select
import signal
import subprocess
import sys
import time

DISTRO = os.environ['ROS_DISTRO']
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\r')
OLD = DISTRO in ('humble', 'iron', 'jazzy', 'kilted')


def fit(text):
    """The site teaches Lyrical. Older versions have two names that differ."""
    text = text.replace('/opt/ros/lyrical', f'/opt/ros/{DISTRO}')
    if DISTRO == 'humble':
        text = text.replace(' --topics ', ' ')
    return text.replace('turtlesim_msgs', 'turtlesim') if OLD else text


class Term:
    """A terminal with a shell in it, as a person would use it."""

    def __init__(self, env):
        self.out = ''
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(env['HOME'])
            os.execvpe('bash', ['bash', '--rcfile', env['HOME'] + '/.bashrc', '-i'], env)
        self.wait(20)

    def read(self, secs=0.1):
        end = time.time() + secs
        while time.time() < end:
            if select.select([self.fd], [], [], 0.05)[0]:
                try:
                    self.out += ANSI.sub('', os.read(self.fd, 65536).decode(errors='replace'))
                except OSError:
                    return

    def idle(self):
        return self.out.rstrip(' ').endswith('<ready>')

    def wait(self, secs):
        end = time.time() + secs
        while time.time() < end and not self.idle():
            self.read(0.1)
        return self.idle()

    def run(self, cmd, secs=150):
        at = len(self.out)
        self.out += ' '
        os.write(self.fd, (cmd + '\n').encode())
        self.read(0.4)
        done = self.wait(secs)
        return done, self.out[at:]

    def stop(self):
        os.write(self.fd, b'\x03')
        self.wait(10)

    def close(self):
        for s in (signal.SIGHUP, signal.SIGKILL):
            try:
                os.killpg(self.pid, s)
                time.sleep(0.2)
            except OSError:
                pass
        os.close(self.fd)
        try:
            os.waitpid(self.pid, 0)
        except OSError:
            pass


def ask(env, cmd, secs=25):
    """One question to ROS from outside, like a teacher who looks over a shoulder."""
    line = f'source /opt/ros/{DISTRO}/setup.bash; [ -f ~/ros2_ws/install/setup.bash ] && source ~/ros2_ws/install/setup.bash; {cmd}'
    try:
        r = subprocess.run(['bash', '-c', line], env=env, cwd=env['HOME'], capture_output=True, text=True, timeout=secs)
        return r.stdout + r.stderr
    except subprocess.TimeoutExpired as e:
        return (e.stdout or b'').decode(errors='replace') + (e.stderr or b'').decode(errors='replace')


def pose(env, topic='/turtle1/pose'):
    """The first question after the start may see nothing yet, so ask again."""
    p = {}
    for _ in range(4):
        out = ask(env, f'timeout 12 ros2 topic echo {topic} --once')
        p = {k: float(v) for k, v in re.findall(r'^(\w+): (-?[\d.e+-]+)$', out, re.M)}
        if 'x' in p:
            return p
        time.sleep(2)
    raise RuntimeError(f'no pose on {topic}: {out[-300:]}')


def check(name, env, terms, notes):
    text = {n: t.out for n, t in terms.items()}
    if name == 'commands':
        red = ask(env, 'for c in r g b; do ros2 param get /turtlesim background_$c; done')
        lab = pose(env, '/lab/pose')
        count = re.search(r'Messages:\s+(\d+)', text.get(2, ''))
        notes.update(params=re.findall(r'(\d+)\s*$', red, re.M), lab=lab, messages=count and count[1])
        return re.findall(r'(\d+)\s*$', red, re.M) == ['0', '0', '255'] and abs(lab['x'] - 2) < 0.01 and int(count[1]) >= 50
    if name == 'talker':
        rate = re.findall(r'average rate: ([\d.]+)', ask(env, 'timeout 9 ros2 topic hz /chatter'))
        terms[2].read(1.5)
        notes.update(rate=rate[-1:], heard=re.findall(r'I heard: Hello \d+', terms[2].out)[-1:])
        return bool(rate) and abs(float(rate[-1]) - 2) < 0.1 and bool(notes['heard'])
    if name == 'adder':
        notes.update(line=re.findall(r'.*4 \+ 5 = .*', text[2])[-1:])
        return '4 + 5 = 9' in text[2]
    if name == 'circle':
        p = pose(env)
        notes.update(pose=p, radius=p['linear_velocity'] / p['angular_velocity'])
        return abs(notes['radius'] - 2) < 0.02 and abs(p['linear_velocity'] - 2) < 0.01
    if name == 'square':
        p = pose(env)
        away = math.hypot(p['x'] - 5.544445, p['y'] - 5.544445)
        notes.update(pose=p, distance_from_start=round(away, 3))
        return away < 0.35 and p['linear_velocity'] == 0 and p['angular_velocity'] == 0
    if name == 'interface':
        notes.update(answer=re.findall(r'result=[\d.]+', text[2])[-1:])
        return 'result=49.0' in text[2]
    if name == 'launch':
        a, b = pose(env, '/left/turtle1/pose'), pose(env, '/right/turtle1/pose')
        far = math.hypot(a['x'] - 5.544445, a['y'] - 5.544445)
        apart = math.hypot(a['x'] - b['x'], a['y'] - b['y'])
        notes.update(left=a, right=b, driven=round(far, 2), apart=round(apart, 2))
        return far > 0.8 and apart < 0.6
    if name == 'base':
        tf = ask(env, 'timeout 8 ros2 run tf2_ros tf2_echo base_link left_wheel')
        notes.update(checked='Successfully Parsed XML' in text[1], translation=re.findall(r'Translation: \[(.*?)\]', tf)[-1:])
        return notes['checked'] and '0.170' in str(notes['translation'])
    if name == 'fibonacci':
        end = text[2][text[2].rfind('Result:'):]
        notes.update(sequence=re.findall(r'- (\d+)', end), feedback=text[2].count('Feedback:'), status=re.findall(r'status: (\w+)', text[2])[-1:])
        return notes['sequence'] == ['0', '1', '1', '2', '3', '5', '8'] and notes['status'] == ['SUCCEEDED'] and notes['feedback'] >= 2
    raise ValueError(name)


def play(name, acts, number):
    home = f'/tmp/exam/{name}'
    os.makedirs(home)
    lines = f"source /opt/ros/{DISTRO}/setup.bash\nPS1='<ready> '\nPROMPT_COMMAND=\nbind 'set enable-bracketed-paste off' 2>/dev/null\n"
    if name not in ('commands', 'talker', 'base'):
        os.makedirs(home + '/ros2_ws/src')
        lines += 'cd ~/ros2_ws\n'
    with open(home + '/.bashrc', 'w') as f:
        f.write(lines)
    env = {'HOME': home, 'PATH': '/usr/local/bin:/usr/bin:/bin', 'TERM': 'xterm', 'LANG': 'C.UTF-8', 'USER': 'root', 'ROS_DISTRO': DISTRO, 'ROS_DOMAIN_ID': str(10 + number), 'QT_QPA_PLATFORM': 'offscreen', 'XDG_RUNTIME_DIR': '/tmp', 'ROS_LOG_DIR': home + '/.ros/log', 'PYTHONUNBUFFERED': '1'}
    terms, notes, t0 = {}, {}, time.time()

    def term(n):
        if n not in terms:
            terms[n] = Term(env)
        return terms[n]

    path = lambda p: p.replace('~', home, 1)
    try:
        for i, a in enumerate(acts):
            if 'put' in a:
                os.makedirs(os.path.dirname(path(a['put'])), exist_ok=True)
                with open(path(a['put']), 'w') as f:
                    f.write(fit(a['text']))
            elif 'edit' in a:
                old = open(path(a['edit'])).read()
                if a['from'] not in old:
                    raise RuntimeError(f"'{a['from']}' is not in {a['edit']}")
                with open(path(a['edit']), 'w') as f:
                    f.write(old.replace(a['from'], a['to'], 1))
            elif 'wait' in a:
                time.sleep(a['wait'] / 1000 + 1)
            elif 'stop' in a:
                term(a['stop']).stop()
            elif 'c' in a:
                cmd = fit(a['c']).replace('joint_state_publisher_gui', 'joint_state_publisher')
                stays = re.match(r'ros2 (run (?!lab2 add_client)|launch|bag record)', cmd)
                done, out = term(a['t']).run(cmd, 6 if stays else 150)
                # A person types it once more, and so do we. It is counted.
                if done and re.search(r'^Node not found$', out, re.M):
                    notes['typed_again'] = notes.get('typed_again', 0) + 1
                    time.sleep(2)
                    done, out = term(a['t']).run(cmd, 150)
                if not stays and not done:
                    raise RuntimeError(f'still running after 150 s: {cmd}\n{out[-1500:]}')
        time.sleep(1.5)
        for t in terms.values():
            t.read(0.3)
        ok = bool(check(name, env, terms, notes))
    except Exception as e:  # noqa: BLE001
        ok = False
        notes['error'] = f'{type(e).__name__}: {e}'
    for t in terms.values():
        t.read(0.2)
    result = {'ok': ok, 'seconds': round(time.time() - t0, 1), 'notes': notes, 'terminals': {n: t.out[-9000:] for n, t in terms.items()}}
    for t in terms.values():
        t.close()
    subprocess.run(['pkill', '-9', '-f', 'turtlesim|robot_state|joint_state|/tmp/exam'], check=False)
    return result


if __name__ == '__main__':
    cases = json.load(open(sys.argv[1]))
    results = {}
    for n, (name, acts) in enumerate(cases.items()):
        r = results[name] = play(name, acts, n)
        print(f"{'ok  ' if r['ok'] else 'FAIL'} {DISTRO:8} {name:10} {r['seconds']:6} s  {json.dumps(r['notes'])[:400]}", flush=True)
        if not r['ok']:
            for t, out in r['terminals'].items():
                print(f'----- terminal {t}\n{out[-1800:]}', flush=True)
    json.dump({'distro': DISTRO, 'results': results}, open(sys.argv[2], 'w'), indent=1)
    sys.exit(0 if all(r['ok'] for r in results.values()) else 1)
