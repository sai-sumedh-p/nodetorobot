"""Lets a real ROS 2 go through the scenes of workspaces.mjs: broken workspaces, and their repair.

python3 tests/real/workspaces.py out/workspaces.json out/workspaces-DISTRO.json [PART/PARTS]
(inside a container, as the user "kit", who may use sudo without a password)
"""
import fcntl
import json
import os
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import sys
import termios
import time

from screen import screen

DISTRO = os.environ['ROS_DISTRO']
HOME = os.path.expanduser('~')
END = re.compile(r'@@(\d+)@@\n$')
MINE = re.compile(r'^(\w+_ws|\.bashrc|\.colcon)$')
LOGS = '.ros/log'  # and not all of .ros: rosdep keeps its list there
OPEN = []  # all terminals


def fit(text):
    # Until Kilted, the messages of the turtle were in the package turtlesim.
    text = text if DISTRO == 'lyrical' else text.replace('turtlesim_msgs', 'turtlesim')
    return text.replace('lyrical', DISTRO)


class Terminal:
    """A terminal that stays open. It reads ~/.bashrc when it starts, as every new one does."""

    def __init__(self, env, rc=True):
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(HOME)
            args = ['bash', '--noediting', '-i'] if rc else ['bash', '--noediting', '--norc', '-i']
            os.execvpe('bash', args, env)
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 110, 0, 0))
        a = termios.tcgetattr(self.fd)
        a[3] &= ~termios.ECHO  # what is typed is known already
        termios.tcsetattr(self.fd, termios.TCSANOW, a)
        self.later = b''
        self.busy = True
        OPEN.append(self)
        # Ubuntu sets a prompt of its own in /etc/bash.bashrc, so ours can only come after it.
        os.write(self.fd, b"PS1='@@$?@@\\n'; PS2=''\n")
        self.hello = re.sub(r'\S+@\S+:\S*[$#] ?|bash-[\d.]+[$#] ?', '', self.read(20, 20)[0])

    def read(self, secs, quiet, cap=None):
        """Reads until the prompt comes back. After `secs` it is enough that nothing has come for
        `quiet` seconds, and after `cap` seconds it ends in any case."""
        t0 = last = time.time()
        raw = b''
        while True:
            now = time.time()
            # A program whose words nobody reads stands still after a while.
            for o in OPEN:
                if o is not self:
                    o.drain()
            if select.select([self.fd], [], [], 0.05)[0]:
                try:
                    more = os.read(self.fd, 65536)
                except OSError:
                    self.busy = False
                    return screen(raw.decode(errors='replace')), None
                raw += more
                last = now
                m = END.search(raw.decode(errors='replace').replace('\r', ''))
                if m:
                    self.busy = False
                    text = raw.decode(errors='replace')
                    return screen(text[: text.rindex('@@' + m[1] + '@@')]), int(m[1])
            if (now - t0 > secs and now - last > quiet) or (cap and now - t0 > cap):
                return screen(raw.decode(errors='replace')), None

    @staticmethod
    def pause(secs):
        t0 = time.time()
        while time.time() - t0 < secs:
            for o in OPEN:
                o.drain()
            time.sleep(0.05)

    def drain(self):
        try:
            while select.select([self.fd], [], [], 0)[0]:
                self.later = (self.later + os.read(self.fd, 65536))[-60000:]
        except OSError:
            pass

    def ask(self, cmd, secs, lasts):
        if self.busy:
            self.stop()
        self.busy = True
        os.write(self.fd, (cmd + '\n').encode())
        t0 = time.time()
        if not lasts:
            out, code = self.read(secs, 0)
        elif 'colcon build' in cmd:
            out, code = self.read(10, 9, 150)
        else:
            out, code = self.read(6, 4, 14)
        return {'code': code, 'stopped': self.busy, 'secs': round(time.time() - t0, 1), 'out': out[-20000:]}

    def stop(self):
        for _ in range(3):
            if not self.busy:
                return
            os.write(self.fd, b'\x03')
            self.read(8, 0)

    def close(self):
        self.stop()
        OPEN.remove(self)
        try:
            os.killpg(os.getpgid(self.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass
        os.close(self.fd)
        os.waitpid(self.pid, 0)


def path(p):
    return p.replace('/home/kit', HOME)


EARLY = re.compile('does not appear to be published yet|Unable to find node')


def ask_again(t, cmd, secs, lasts):
    """Terminals have not always met the other nodes yet. Then a person would ask once more, and so does this."""
    r = t.ask(cmd, secs, lasts)
    if not lasts and (EARLY.search(r['out']) or ('ros2 topic hz' in cmd and not r['out'].strip())):
        time.sleep(2)
        r = t.ask(cmd, secs, lasts)
    return r


def play(n, s):
    for f in os.listdir(HOME):
        if MINE.match(f):
            p = os.path.join(HOME, f)
            shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    shutil.rmtree(os.path.join(HOME, LOGS), ignore_errors=True)
    env = {**os.environ, 'ROS_DOMAIN_ID': str(20 + n), 'NO_COLOR': '1', 'TERM': 'dumb', 'PYTHONUNBUFFERED': '1', 'QT_QPA_PLATFORM': 'offscreen', 'DEBIAN_FRONTEND': 'noninteractive'}
    for k in ('AMENT_PREFIX_PATH', 'CMAKE_PREFIX_PATH', 'COLCON_PREFIX_PATH', 'PYTHONPATH', 'LD_LIBRARY_PATH'):
        env.pop(k, None)
    if s.get('kind') == 'needs':
        subprocess.run(['sudo', 'apt-get', 'remove', '-yq', f'ros-{DISTRO}-tf-transformations', 'python3-serial'], capture_output=True)
    terms = {}
    answers = []

    def term(k):
        if k not in terms:
            terms[k] = Terminal(env)
        return terms[k]

    for x in s['steps']:
        # Old build tools compare full seconds: nobody changes a file in the second of the build.
        if ('files' in x or 'edit' in x) and answers:
            time.sleep(1.1)
        if 'files' in x:
            for p, t in x['files'].items():
                os.makedirs(os.path.dirname(path(p)), exist_ok=True)
                with open(path(p), 'w') as f:
                    f.write(fit(t))
            for p in x['gone']:
                if os.path.exists(path(p)):
                    os.remove(path(p))
        elif 'edit' in x:
            p = path(x['edit'].replace('~', HOME))
            with open(p) as f:
                text = f.read()
            if x['from'] not in text:
                answers.append({'c': f"edit {x['edit']}", 'code': 1, 'stopped': False, 'out': f"not found: {x['from']}\n{text}"})
            with open(p, 'w') as f:
                f.write(text.replace(x['from'], fit(x['to']), 1))
        elif 'wait' in x:
            Terminal.pause(x['wait'])
        elif 'sh' in x:
            t = Terminal(env, rc=False)
            t.ask(f'source /opt/ros/{DISTRO}/setup.bash', 20, False)
            answers.append({'past': True, 'c': x['sh'], **t.ask(fit(x['sh']), x['secs'], False)})
            t.close()
        elif 'stop' in x:
            term(x['stop']).stop()
        else:
            answers.append({'c': x['c'], **ask_again(term(x['t']), fit(x['c']), x['secs'], x['lasts'])})
    proof = []
    for x in s['proof']:
        if 'term' in x:
            Terminal.pause(1.5)
            out = screen(terms[x['term']].later.decode(errors='replace'))[-6000:]
            proof.append({'c': f"terminal {x['term']}", 'say': x['say'], 'ok': bool(re.search(x['say'], out, re.M)), 'code': None, 'stopped': True, 'out': out})
            continue
        t = Terminal(env)
        r = ask_again(t, fit(x['c']), x['secs'], False)
        t.close()
        proof.append({'c': x['c'], 'say': x['say'], 'ok': bool(re.search(x['say'], r['out'], re.M)), **r})
    # What lies on the disk, to see how a real build looks from the inside.
    look = {}
    if s.get('look'):
        t = Terminal(env)
        for c in ('ls -A ~/ros2_ws ~/ros2_ws/install', 'cd ~/ros2_ws/install && find . -path "*/lib/*" -type f | grep -v "\\.so\\|\\.pyc\\|\\.hpp" | head -40', 'cd ~/ros2_ws/install && head -40 */lib/*/* 2>/dev/null | head -80'):
            look[c] = t.ask(c, 15, False)['out'][:6000]
        t.close()
    hello = {k: t.hello for k, t in terms.items() if t.hello.strip()}
    for t in terms.values():
        t.close()
    subprocess.run(['bash', '-c', f'source /opt/ros/{DISTRO}/setup.bash; ros2 daemon stop'], env=env, capture_output=True)
    return {'id': s['id'], 'answers': answers, 'proof': proof, 'hello': hello, 'look': look}


def main():
    scenes = json.load(open(sys.argv[1]))
    part, parts = map(int, sys.argv[3].split('/')) if len(sys.argv) > 3 else (1, 1)
    out = []
    for n, s in enumerate(scenes):
        if n % parts != part - 1:
            continue
        t0 = time.time()
        r = play(n, s)
        out.append(r)
        bad = [p['c'] for p in r['proof'] if not p['ok']]
        print(f"{'ok  ' if not bad else 'FAIL'} {s['id']:<12} {time.time() - t0:5.0f} s  {'; '.join(bad)}", flush=True)
        json.dump({'distro': DISTRO, 'scenes': out}, open(sys.argv[2], 'w'), indent=1)
    print(sum(all(p['ok'] for p in r['proof']) for r in out), 'of', len(out), 'repaired')


main()
