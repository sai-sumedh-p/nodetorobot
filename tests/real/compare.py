"""Gives the scenes of scenes.mjs to a real ROS 2 and keeps what it answers.

python3 tests/real/compare.py scenes.json answers.json   (inside a container, as the user "kit")
"""
import fcntl
import json
import os
import pty
import re
import select
import signal
import struct
import subprocess
import sys
import termios
import time

from screen import screen

DISTRO = os.environ['ROS_DISTRO']
OLD = DISTRO in ('humble', 'iron', 'jazzy', 'kilted')
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\r')
HOME = os.path.expanduser('~')
SOURCE = f'source /opt/ros/{DISTRO}/setup.bash'


def fit(c):
    c = c.replace('turtlesim_msgs', 'turtlesim') if OLD else c
    return c.replace(' --topics ', ' ') if DISTRO == 'humble' else c


def ask(cmd, secs, env, where, cols, hide):
    """Runs a command in a terminal of its own, as a person would, and presses Ctrl+C when the time is over."""
    t0 = time.time()
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(where)
        os.execvpe('bash', ['bash', '-c', f'{SOURCE}; {cmd}'], env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, cols, 0, 0))
    text = b''
    stopped = False
    until = t0 + secs
    code = None
    while True:
        if select.select([fd], [], [], 0.05)[0]:
            try:
                more = os.read(fd, 65536)
            except OSError:
                break
            if not more:
                break
            text += more
            continue
        if code is None:
            done, state = os.waitpid(pid, os.WNOHANG)
            if done:
                code = os.waitstatus_to_exitcode(state)
                break
        if time.time() > until:
            if stopped:
                os.killpg(pid, signal.SIGKILL)
                break
            stopped = True
            until = time.time() + 6
            os.write(fd, b'\x03')
    if code is None:
        _, state = os.waitpid(pid, 0)
        code = os.waitstatus_to_exitcode(state)
    os.close(fd)
    return {'code': code, 'stopped': stopped, 'secs': round(time.time() - t0, 2), 'out': screen(text.decode(errors='replace')).replace(hide, '')[:40000]}


def main():
    scenes = json.load(open(sys.argv[1]))
    out = []
    for n, s in enumerate(scenes):
        os.makedirs('/tmp/run-kit', mode=0o700, exist_ok=True)
        env = {**os.environ, 'ROS_DOMAIN_ID': str(20 + n), 'QT_QPA_PLATFORM': 'offscreen', 'XDG_RUNTIME_DIR': '/tmp/run-kit', 'NO_COLOR': '1', 'TERM': 'dumb', 'PYTHONUNBUFFERED': '1'}
        where = f'{HOME}/scene{n}'
        os.makedirs(where, exist_ok=True)
        bg = [subprocess.Popen(['bash', '-c', f'{SOURCE}; exec {fit(c)}'], env=env, cwd=where, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True) for c in s.get('nodes', [])]
        subprocess.run(['bash', '-c', f'{SOURCE}; ros2 daemon start'], env=env, capture_output=True)
        time.sleep(6 if bg else 2)
        answers = []
        for a in s['ask']:
            c, secs = (a['c'], a.get('secs', 15)) if isinstance(a, dict) else [*a, 15][:2]
            do = a.get('real', c) if isinstance(a, dict) else c
            for f, text in a.get('write', {}).items() if isinstance(a, dict) else ():
                with open(os.path.join(where, f), 'w') as out_file:
                    out_file.write(text)
            answers.append({'c': c, **ask(fit(do), secs, env, where, s.get('cols', 110), f'/scene{n}')})
        nodes = []
        for b in bg:
            os.killpg(b.pid, signal.SIGINT)
            try:
                text, _ = b.communicate(timeout=8)
            except subprocess.TimeoutExpired:
                os.killpg(b.pid, signal.SIGKILL)
                text, _ = b.communicate()
            nodes.append(ANSI.sub('', text.decode(errors='replace'))[:4000])
        subprocess.run(['bash', '-c', f'{SOURCE}; ros2 daemon stop'], env=env, capture_output=True)
        out.append({'id': s['id'], 'answers': answers, 'nodes': nodes})
        print(s['id'], len(answers), flush=True)
    json.dump({'distro': DISTRO, 'scenes': out}, open(sys.argv[2], 'w'), indent=1)


main()
