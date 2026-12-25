"""Gives every command that the site shows to a real ROS 2, and keeps the answers.

python3 tests/real/syntax.py commands.json answers.json   (inside a container)

A few well-known nodes run in the background, so that there is something to ask.
Each command gets some seconds. Commands that only wait are stopped then.
"""
import concurrent.futures as cf
import json
import os
import re
import subprocess
import sys

DISTRO = os.environ['ROS_DISTRO']
OLD = DISTRO in ('humble', 'iron', 'jazzy', 'kilted')
HOME = '/tmp/syntax'
ENV = {**os.environ, 'HOME': HOME, 'QT_QPA_PLATFORM': 'offscreen', 'XDG_RUNTIME_DIR': '/tmp', 'ROS_DOMAIN_ID': '77', 'PYTHONUNBUFFERED': '1', 'NO_COLOR': '1', 'TERM': 'dumb'}
SHOWS = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]|\r')
NODES = ['ros2 run turtlesim turtlesim_node', 'ros2 run demo_nodes_py talker', 'ros2 run demo_nodes_py listener', 'ros2 run demo_nodes_cpp add_two_ints_server', 'ros2 run action_tutorials_py fibonacci_action_server', 'ros2 run tf2_ros static_transform_publisher --x 1 --frame-id map --child-frame-id odom', 'ros2 run lifecycle lifecycle_talker', 'ros2 run rclcpp_components component_container']


def fit(c):
    c = c.replace('/opt/ros/lyrical', f'/opt/ros/{DISTRO}')
    return c.replace('turtlesim_msgs', 'turtlesim') if OLD else c


def one(n, item):
    cwd = f'{HOME}/w{n}'
    os.makedirs(cwd, exist_ok=True)
    cmd = fit(item['c'])
    try:
        r = subprocess.run(['timeout', '-s', 'INT', '-k', '3', '7', 'bash', '-c', f'source /opt/ros/{DISTRO}/setup.bash; {cmd}'], cwd=cwd, env=ENV, stdin=subprocess.DEVNULL, capture_output=True, timeout=14)
        code, out = r.returncode, (r.stdout + r.stderr).decode(errors='replace')
    except subprocess.TimeoutExpired as e:
        code, out = 124, ((e.stdout or b'') + (e.stderr or b'')).decode(errors='replace')
    return {**item, 'cmd': cmd, 'code': code, 'out': SHOWS.sub('', out)[:4000]}


if __name__ == '__main__':
    os.makedirs(HOME, exist_ok=True)
    items = json.load(open(sys.argv[1]))
    log = open('/tmp/nodes.txt', 'w')
    bg = [subprocess.Popen(['bash', '-c', f'source /opt/ros/{DISTRO}/setup.bash; exec {c}'], env=ENV, stdout=log, stderr=log, cwd=HOME) for c in NODES]
    subprocess.run(['bash', '-c', f'source /opt/ros/{DISTRO}/setup.bash; ros2 daemon start; sleep 4; ros2 node list; ros2 topic list'], env=ENV, check=False)
    with cf.ThreadPoolExecutor(6) as pool:
        res = list(pool.map(lambda x: one(*x), enumerate(items)))
    for b in bg:
        b.kill()
    json.dump({'distro': DISTRO, 'answers': res}, open(sys.argv[2], 'w'), indent=1)
    wrong = [r for r in res if re.search(r'^usage: |unrecognized arguments|invalid choice|error: argument', r['out'], re.M)]
    print(f'{DISTRO}: {len(res)} commands, {len(wrong)} are not accepted')
    for r in wrong:
        print(f"  {r['cmd'][:150]}\n      {r['out'].strip().splitlines()[-1][:200]}   ({', '.join(r['where'])[:120]})")
