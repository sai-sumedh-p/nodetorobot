"""Asks the real Gazebo many small questions and writes down what it says.

python3 tests/real/gazebo.py OUT.txt cli|paused|bridge|launch|model|faults|drive
Inside a container ros:DISTRO with ros-DISTRO-ros-gz, after node tests/real/gazebo.mjs out/gz.
The answers of Jetty from 1 January 2027 are in gazebo-answers.json. gazebo-compare.mjs asks the site the same.
"""
import os
import signal
import subprocess
import sys
import time

OUT = open(sys.argv[1], 'w')
ENV = {**os.environ, 'HOME': '/root', 'LIBGL_ALWAYS_SOFTWARE': '1'}
def note(s):
    OUT.write(s + '\n'); OUT.flush()
def ask(cmd, t=15, most=6000):
    t0 = time.time()
    p = subprocess.Popen(['bash', '-c', cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=ENV, preexec_fn=os.setsid, errors='replace')
    try:
        out, _ = p.communicate(timeout=t); end = f'exit {p.returncode}'
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGINT)
        try: out, _ = p.communicate(timeout=6)
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGKILL); out, _ = p.communicate()
        end = f'stopped after {t} s'
    out = out or ''
    note(f'$ {cmd}\n{out[:most]}{"...(%d more)" % (len(out)-most) if len(out) > most else ""}[{end}, {time.time()-t0:.1f} s]\n')
    return out
class Stay:
    def __init__(self, cmd, wait=4):
        self.cmd = cmd; self.f = f'/tmp/stay{id(self)}.txt'
        self.p = subprocess.Popen(['bash', '-c', cmd], stdout=open(self.f, 'w'), stderr=subprocess.STDOUT, env=ENV, preexec_fn=os.setsid)
        time.sleep(wait)
    def end(self, most=7000, quiet=False):
        alive = self.p.poll() is None
        if alive:
            os.killpg(self.p.pid, signal.SIGINT)
            try: self.p.wait(8)
            except subprocess.TimeoutExpired: os.killpg(self.p.pid, signal.SIGKILL); self.p.wait()
        t = open(self.f, errors='replace').read()
        if not quiet: note(f'$ {self.cmd}      (background, {"was running" if alive else "HAD ENDED"}, exit {self.p.returncode})\n{t[:most]}\n')
        return t
W = '/w/out/gz/src/kit_gazebo'
part = sys.argv[2]
SIM = 'gz sim -s --headless-rendering'
def box(name, x=1): return f"<?xml version='1.0'?><sdf version='1.10'><model name='{name}'><pose>{x} 0 0.25 0 0 0</pose><link name='link'><collision name='c'><geometry><box><size>0.5 0.5 0.5</size></box></geometry></collision><visual name='v'><geometry><box><size>0.5 0.5 0.5</size></box></geometry></visual></link></model></sdf>"
if part == 'cli':
    for c in ['gz', 'gz --help', 'gz --commands', 'gz --versions', 'gz sim --versions', 'gz sim --help', 'gz topic', 'gz topic --help', 'gz service --help', 'gz model --help', 'gz sdf --help', 'gz msg --help', 'gz foo', 'gz topic -l', 'gz service -l', 'gz topic -i -t /nothing', 'gz topic -e -t /nothing -n 1', 'gz model --list', 'gz topic -p "x: 1" -t /cmd_vel', 'gz topic -t /cmd_vel -m gz.msgs.Foo -p "x: 1"', 'gz topic -t /cmd_vel -m gz.msgs.Twist -p "linear: {y: abc}"', 'gz topic -t /cmd_vel -m gz.msgs.Twist -p "lin: {x: 1}"', 'gz topic -t cmd_vel -m gz.msgs.Twist -p "linear: {x: 1}"', 'gz msg -i gz.msgs.Twist', 'gz msg -l | head -20', f'{SIM} nothing.sdf', f'gz sdf -k {W}/worlds/arena.sdf', f'gz sdf -k {W}/worlds/maze.sdf', f'gz sdf -k {W}/worlds/depot.sdf', f'sed "s#</world>##" {W}/worlds/empty.sdf > /tmp/broken.sdf; gz sdf -k /tmp/broken.sdf; {SIM} -r /tmp/broken.sdf', f'xacro {W}/urdf/kit.urdf.xacro > /tmp/kit.urdf; gz sdf -p /tmp/kit.urdf', 'gz sdf -k /tmp/kit.urdf', 'ros2 pkg executables ros_gz_sim; ros2 pkg executables ros_gz_bridge; ls $(ros2 pkg prefix --share ros_gz_sim)/launch $(ros2 pkg prefix --share ros_gz_bridge)/launch', 'ros2 interface list | grep -E "ros_gz|simulation_inter"', 'ros2 run ros_gz_bridge parameter_bridge', 'ros2 run ros_gz_bridge parameter_bridge /scan', 'ros2 run ros_gz_sim create --help | head -40', 'ros2 launch ros_gz_sim gz_sim.launch.py --show-args']:
        ask(c, 12)
if part == 'paused':
    s = Stay(f'{SIM} -v 3 empty.sdf', 8)
    for c in ['gz topic -l', 'gz service -l', 'gz topic -i -t /clock', 'gz topic -i -t /stats', 'gz topic -e -t /clock -n 2', 'gz topic -e -t /stats -n 1', 'gz model --list', 'gz service -i -s /world/empty/control', "gz service -s /world/empty/control --reqtype gz.msgs.WorldControl --reptype gz.msgs.Boolean --timeout 3000 --req 'multi_step: 100'", 'gz topic -e -t /stats -n 1', "gz service -s /world/empty/control --reqtype gz.msgs.WorldControl --reptype gz.msgs.Boolean --timeout 3000 --req 'pause: false'", 'gz topic -e -t /clock -n 1', 'gz topic -e -t /stats -n 1', "gz service -s /world/nope/control --reqtype gz.msgs.WorldControl --reptype gz.msgs.Boolean --timeout 2000 --req 'pause: false'"]: ask(c, 8, 9000)
    open('/tmp/box.sdf', 'w').write(box('box_1'))
    for c in ['ros2 run ros_gz_sim create -file /tmp/box.sdf -name crate -x 2 -z 0.5', 'ros2 run ros_gz_sim create -file /tmp/box.sdf -name crate -x 2 -z 0.5', 'ros2 run ros_gz_sim create -file /tmp/box.sdf -name crate -x 3 -allow_renaming', 'ros2 run ros_gz_sim create -file /tmp/nothing.sdf -name a', 'ros2 run ros_gz_sim create -world nope -file /tmp/box.sdf -name b', 'ros2 run ros_gz_sim create -topic robot_description -name b', 'ros2 run ros_gz_sim create', "ros2 run ros_gz_sim create -string 'hello' -name c", 'gz model --list', 'gz model -m crate', 'gz model -m crate -p', 'gz model -m nobody', "gz service -s /world/empty/remove --reqtype gz.msgs.Entity --reptype gz.msgs.Boolean --timeout 3000 --req 'name: \"crate\" type: MODEL'", 'gz model --list', "gz service -s /world/empty/create --reqtype gz.msgs.EntityFactory --reptype gz.msgs.Boolean --timeout 3000 --req 'sdf_filename: \"/tmp/box.sdf\" name: \"b2\" pose: {position: {x: 1 z: 1}}'", 'ros2 run ros_gz_sim remove --ros-args -p entity_name:=b2', 'ros2 run ros_gz_sim remove --ros-args -p entity_name:=b9', "gz service -s /world/empty/set_pose --reqtype gz.msgs.Pose --reptype gz.msgs.Boolean --timeout 3000 --req 'name: \"crate_1\" position: {x: 1 y: 1 z: 0.25}'", 'gz topic -e -t /world/empty/pose/info -n 1']: ask(c, 7)
    b = Stay('ros2 run ros_gz_bridge parameter_bridge /world/empty/control@ros_gz_interfaces/srv/ControlWorld /world/empty/create@ros_gz_interfaces/srv/SpawnEntity /world/empty/remove@ros_gz_interfaces/srv/DeleteEntity', 4)
    for c in ['ros2 service list', 'ros2 service call /world/empty/control ros_gz_interfaces/srv/ControlWorld "{world_control: {pause: true}}"', "ros2 service call /world/empty/create ros_gz_interfaces/srv/SpawnEntity \"{entity_factory: {name: z1, sdf_filename: /tmp/box.sdf, pose: {position: {x: 4.0}}}}\"", 'ros2 service call /world/empty/remove ros_gz_interfaces/srv/DeleteEntity "{entity: {name: z1, type: 2}}"']: ask(c, 10)
    b.end(); s.end()
if part == 'bridge':
    s = Stay(f'{SIM} -r -v 3 {W}/worlds/arena.sdf', 12)
    ask('gz topic -l', 6)
    d = Stay(f'ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(xacro {W}/urdf/kit.urdf.xacro)" -p use_sim_time:=true', 3)
    for c in ['ros2 run ros_gz_sim create -name kit -topic robot_description -z 0.01', 'sleep 3; gz topic -l', 'gz model --list', 'gz model -m kit', 'gz service -l | head -60', 'gz topic -i -t /scan', 'gz topic -i -t /cmd_vel', 'gz topic -e -t /scan -n 1 | head -60', 'gz topic -e -t /odom -n 1', 'gz topic -e -t /tf -n 1', 'gz topic -e -t /imu -n 1', 'gz topic -e -t /joint_states -n 1 | head -80', 'gz topic -e -t /camera/image_raw -n 1 | head -c 1200', 'timeout 6 gz topic -f -t /scan', 'ros2 topic list']: ask(c, 12)
    def bridge(args, asks, wait=4):
        b = Stay(f'ros2 run ros_gz_bridge parameter_bridge {args}', wait)
        for c in asks: ask(c, 9, 2500)
        b.end()
    bridge('/scan@sensor_msgs/msg/LaserScan[gz.msgs.LaserScan', ['ros2 node list', 'ros2 topic list', 'ros2 topic info /scan -v', 'ros2 topic echo /scan --once --no-arr', 'ros2 topic hz /scan', 'gz topic -i -t /scan'])
    bridge('/scan@sensor_msgs/msg/LaserScan]gz.msgs.LaserScan', ['ros2 topic info /scan', 'ros2 topic echo /scan --once --no-arr', 'gz topic -i -t /scan'])
    bridge('/scan@sensor_msgs/msg/LaserScan@gz.msgs.LaserScan', ['ros2 topic info /scan', 'ros2 topic hz /scan'])
    bridge('/scan@sensor_msgs/msg/LaserScan[gz.msgs.Laserscan', ['ros2 topic list'])
    bridge('/scan@sensor_msgs/msg/Laserscan[gz.msgs.LaserScan', ['ros2 topic list'])
    bridge('/scan@sensor_msgs/LaserScan[gz.msgs.LaserScan', ['ros2 topic list'])
    bridge('/scan@sensor_msgs/msg/LaserScan[ignition.msgs.LaserScan', ['ros2 topic list'])
    bridge('/scan@sensor_msgs/msg/LaserScan[gz.msgs.Image', ['ros2 topic list'])
    bridge('/odom@nav_msgs/msg/Odometry[gz.msgs.Twist', ['ros2 topic list'])
    bridge('/scanner@sensor_msgs/msg/LaserScan[gz.msgs.LaserScan', ['ros2 topic list', 'ros2 topic echo /scanner --once --no-arr'])
    bridge('/scan@sensor_msgs/msg/LaserScan[gz.msgs.LaserScan --ros-args -r /scan:=/lidar -p override_frame_id:=laser', ['ros2 topic list', 'ros2 topic echo /lidar --once --no-arr'])
    bridge('/clock@rosgraph_msgs/msg/Clock[gz.msgs.Clock /cmd_vel@geometry_msgs/msg/Twist]gz.msgs.Twist /odom@nav_msgs/msg/Odometry[gz.msgs.Odometry', ['ros2 topic info /clock -v', 'ros2 topic echo /clock --once', 'ros2 topic hz /clock', 'ros2 topic info /cmd_vel -v', 'ros2 topic pub -r 10 -t 30 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}}" > /dev/null; ros2 topic echo /odom --once', 'sleep 2; ros2 topic echo /odom --once --field pose.pose.position; gz model -m kit -p', 'gz topic -t /cmd_vel -m gz.msgs.Twist -p "angular: {z: 1.0}"; sleep 2; ros2 topic echo /odom --once --field twist.twist', 'gz topic -t /cmd_vel -m gz.msgs.Twist -p "angular: {z: 0}"'])
    open('/tmp/b1.yaml', 'w').write(open(f'{W}/config/bridge.yaml').read())
    bridge('--ros-args -p config_file:=/tmp/b1.yaml', ['ros2 topic list', 'ros2 param list /ros_gz_bridge', 'ros2 topic echo /tf --once', 'ros2 topic echo /joint_states --once', 'ros2 topic echo /imu --once', 'ros2 topic echo /camera/image_raw --once --no-arr', 'ros2 topic info /tf -v | head -40'])
    for name, text in {'nofile': None, 'dir': open('/tmp/b1.yaml').read().replace('ROS_TO_GZ', 'ROS2GZ'), 'type': open('/tmp/b1.yaml').read().replace('gz.msgs.LaserScan', 'gz.msgs.Laserscan'), 'key': '- topic_name: /scan\n  ros_type_name: sensor_msgs/msg/LaserScan\n', 'dict': 'ros_topic_name: /scan\ngz_topic_name: /scan\n', 'typo': '- ros_topic: /scan\n  gz_topic_name: /scan\n  ros_type_name: sensor_msgs/msg/LaserScan\n  gz_type_name: gz.msgs.LaserScan\n', 'indent': '- ros_topic_name: /scan\n   gz_topic_name: /scan\n'}.items():
        if text is not None: open(f'/tmp/{name}.yaml', 'w').write(text)
        note(f'### config {name}'); bridge(f'--ros-args -p config_file:=/tmp/{name}.yaml', [], 3)
    d.end(); s.end()
if part == 'launch':
    ask('mkdir -p /root/gzws && cp -r /w/out/gz/src /root/gzws/ && cd /root/gzws && colcon build 2>&1 | tail -3', 90)
    SRC = 'source /root/gzws/install/setup.bash; '
    for world in ['arena', 'maze', 'depot']:
        l = Stay(SRC + f"ros2 launch kit_gazebo sim.launch.py world:={world} options:='-r -s --headless-rendering'", 16)
        for c in ['ros2 node list', 'ros2 topic list', 'ros2 topic hz /scan', 'ros2 topic echo /odom --once --field pose.pose.position', 'ros2 param get /robot_state_publisher use_sim_time', 'ros2 run tf2_ros tf2_echo odom base_scan'] if world == 'arena' else ['ros2 topic echo /scan --once --no-arr', 'gz model --list']: ask(SRC + c, 9, 2500)
        if world == 'arena':
            # does a light crate move, and does a post stop the robot?
            for c in ['ros2 topic pub -r 10 -t 90 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}}" > /dev/null; gz model -m crate_1 -p; gz model -m kit -p; ros2 topic echo /odom --once --field pose.pose.position', 'ros2 topic pub -r 10 -t 40 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: -0.3}}" > /dev/null; gz model -m kit -p']: ask(SRC + c, 30)
        l.end()
        time.sleep(3)
    l = Stay('ros2 launch ros_gz_sim gz_sim.launch.py gz_args:="-s empty.sdf"', 8); ask('gz topic -l', 5); l.end()
    l = Stay('ros2 launch ros_gz_sim gz_sim.launch.py gz_args:="-s nothing.sdf"', 8); l.end()
    l = Stay('ros2 launch ros_gz_sim gz_server.launch.py world_sdf_file:=empty.sdf', 8)
    for c in ['ros2 node list', 'ros2 service list | grep -v param', 'ros2 service call /gzserver/get_simulation_state simulation_interfaces/srv/GetSimulationState "{}"', 'ros2 service call /gzserver/get_entities simulation_interfaces/srv/GetEntities "{}"']: ask(c, 9)
    l.end()
    # the famous traps: frames without gz_frame_id, and a drive without names
    ask(f"sed -E '/gz_frame_id|<topic>|odom_topic|tf_topic|<frame_id>|child_frame_id/d' {W}/urdf/kit.urdf.xacro > /tmp/bare.xacro; xacro /tmp/bare.xacro > /tmp/bare.urdf; grep -c . /tmp/bare.urdf")
    s = Stay(f'{SIM} -r {W}/worlds/arena.sdf', 12)
    for c in ['ros2 run ros_gz_sim create -name kit -file /tmp/bare.urdf -z 0.01', 'sleep 3; gz topic -l', 'gz topic -e -t /world/arena/model/kit/link/base_footprint/sensor/lidar/scan -n 1 | head -20', 'gz topic -e -t /model/kit/odometry -n 1', 'gz topic -e -t /model/kit/tf -n 1']: ask(c, 12)
    s.end()
    # a world without the sensors system
    s = Stay(f'{SIM} -r empty.sdf', 6)
    for c in [f'ros2 run ros_gz_sim create -name kit -file /tmp/kit2.urdf -z 0.01', f'xacro {W}/urdf/kit.urdf.xacro > /tmp/kit2.urdf; ros2 run ros_gz_sim create -name kit -file /tmp/kit2.urdf -z 0.01', 'sleep 2; gz topic -l', 'gz topic -i -t /scan', 'cat /usr/share/gz/gz-sim*/worlds/empty.sdf /opt/ros/*/opt/gz_sim_vendor/share/gz/gz-sim*/worlds/empty.sdf 2>/dev/null | head -80']: ask(c, 12)
    s.end()

L = 'ros2 launch kit_gazebo sim.launch.py'
SRC = 'source /root/gzws/install/setup.bash; '
def ws():
    ask('mkdir -p /root/gzws && cp -r /w/out/gz/src /root/gzws/ && cd /root/gzws && colcon build 2>&1 | tail -1', 90)
if part == 'model':
    ws()
    l = Stay(SRC + L + " options:='-r -s --headless-rendering'", 14)
    for c in ['ros2 topic list', 'ros2 node list', 'gz topic -l', 'gz model -m kit 2>/dev/null', 'gz model -m kit -p 2>/dev/null', 'gz model -m kit -l 2>/dev/null | head -60', 'gz model -m kit -l wheel_left_link 2>/dev/null', 'gz model -m kit -j 2>/dev/null', 'gz model -m kit -j wheel_left_joint 2>/dev/null', 'timeout 5 gz topic -f -t /scan', 'timeout 5 gz topic -f -t /odom', 'timeout 4 gz topic -f -t /stats', 'timeout 4 gz topic -f -t /world/arena/pose/info', 'gz topic -i -t /cmd_vel', 'gz topic -i -t /scan', 'gz topic -e -t /scan -n 1 | grep -v "^ranges\\|^intensities"', 'gz topic -e -t /scan -n 1 | grep -A3 "^ranges" | head -8', 'gz topic -e -t /imu -n 1', 'gz topic -e -t /joint_states -n 1 | head -90', 'gz topic -e -t /camera/image_raw -n 1 | grep -v "^data" | cut -c1-200', 'gz topic -e -t /camera/camera_info -n 1 | head -40', 'ros2 topic echo /imu --once', 'ros2 topic echo /joint_states --once', 'ros2 topic echo /tf --once', 'ros2 topic echo /odom --once --no-arr', 'ros2 topic echo /camera/image_raw --once --no-arr', 'ros2 topic info /scan -v', 'ros2 topic info /clock -v | grep -A8 QoS', 'timeout 5 ros2 topic hz /odom', 'timeout 5 ros2 topic hz /imu', 'timeout 5 ros2 topic hz /joint_states', 'timeout 5 ros2 topic hz /camera/image_raw', 'gz sim -s -r /root/gzws/src/kit_gazebo/worlds/arena.sdf & sleep 6; kill %1', 'ros2 topic pub --once /cmd_vel geometry_msgs/msg/Twist "{angular: {z: 1.0}}" > /dev/null; sleep 1; ros2 topic echo /odom --once --field twist.twist; ros2 topic echo /imu --once --field angular_velocity', 'sleep 2; ros2 topic echo /odom --once --field twist.twist', 'gz service -s /world/arena/control --reqtype gz.msgs.WorldControl --reptype gz.msgs.Boolean --timeout 3000 --req "reset: {all: true}"', 'gz model --list 2>/dev/null', 'gz topic -e -t /stats -n 1']: ask(SRC + c, 14, 5000)
    l.end()
if part == 'faults':
    ws()
    X = '/root/gzws/src/kit_gazebo/urdf/kit.urdf.xacro'
    def trial(name, sed, world='arena', asks=(), drive='{linear: {x: 0.2}, angular: {z: 0.5}}', secs=4):
        note(f'### {name}')
        ask(f"cd /root/gzws && sed -i.bak -E '{sed}' {X} src/kit_gazebo/worlds/{world}.sdf src/kit_gazebo/config/bridge.yaml && colcon build 2>&1 | tail -1; for f in {X} src/kit_gazebo/worlds/{world}.sdf src/kit_gazebo/config/bridge.yaml; do diff $f.bak $f; done", 30)
        l = Stay(SRC + L + f" world:={world} options:='-r -s --headless-rendering -v 2'", 12)
        ask(SRC + f'ros2 topic pub -r 10 -t {secs * 10} /cmd_vel geometry_msgs/msg/Twist "{drive}" > /dev/null; ros2 topic echo /odom --once --field pose.pose; gz model -m kit -p 2>/dev/null | tail -2', 25)
        for c in asks: ask(SRC + c, 10, 2500)
        l.end(5000)
        ask(f"cd /root/gzws && for f in {X} src/kit_gazebo/worlds/{world}.sdf src/kit_gazebo/config/bridge.yaml; do mv $f.bak $f; done")
    trial('as it is', 's#zzz#zzz#')
    trial('radius twice', 's#<wheel_radius>..wheel_radius.#<wheel_radius>0.1#')
    trial('sides swapped', 's#<left_joint>wheel_left#<left_joint>wheel_RIGHT#; s#<right_joint>wheel_right#<right_joint>wheel_left#; s#wheel_RIGHT#wheel_right#')
    trial('axis the other way', 's#<axis xyz="0 0 1"/>#<axis xyz="0 0 -1"/>#')
    trial('no such joint', 's#<left_joint>wheel_left_joint#<left_joint>left_wheel_joint#')
    trial('blind near by', 's#<min>0.12</min>#<min>1.0</min>#', drive='{linear: {x: 0.3}}', asks=['ros2 topic echo /scan --once | grep -c "\\-.inf"', 'ros2 topic echo /scan --once | sed -n 14,20p'])
    trial('too low', 's#<size>0.5 0.5 0.5</size>#<size>0.5 0.5 0.1</size>#g; s#<pose>1.6 0 0.25#<pose>1.6 0 0.05#', drive='{linear: {x: 0.0}}', asks=['ros2 topic echo /scan --once | sed -n 14,18p'])
    trial('no wheels touch', '/<collision><geometry><cylinder radius="..wheel_radius/d')
    trial('no mass', 's#<inertial><origin xyz="0 0 0.03"/>.*</inertial>##')
    trial('no sensors system', '/gz-sim-sensors-system/,/<\\/plugin>/d')
    trial('no physics', '/gz-sim-physics-system/d')
    trial('name of the plugin wrong', 's#gz-sim-diff-drive-system#gz-sim-diffdrive-system#')
    trial('old name of the plugin', 's#gz-sim-diff-drive-system#libignition-gazebo-diff-drive-system.so#; s#gz::sim::systems::DiffDrive#ignition::gazebo::systems::DiffDrive#')
    trial('a classic plugin', 's#filename="gz-sim-diff-drive-system" name="gz::sim::systems::DiffDrive"#filename="libgazebo_ros_diff_drive.so" name="diff_drive"#')
    trial('lidar of the old kind', 's#type="gpu_lidar"#type="ray"#', asks=['ros2 topic hz /scan'])
if part == 'drive':
    # The programs of the site in the real physics. At the end, Gazebo itself says where Kit stands.
    ws()
    E = '/root/gzws/src/kit_gazebo/examples'
    HEAD = " options:='-r -s --headless-rendering'"
    for name, start, program, secs, goal in [
        ('from A to B through the door', L + ' world:=depot', f'{E}/go_to_point.py --ros-args -p x:=6.8 -p y:=2.8', 60, (6.8, 2.8)),
        ('blocks: to the flag', open(f'{E}/yard.txt').read(), f'{E}/blocks_flag.py', 40, (3.9, 1.3)),
        ('blocks: wander', open(f'{E}/yard.txt').read(), f'{E}/blocks_around.py', 40, None)]:
        note(f'### {name}')
        l = Stay(SRC + start + HEAD, 14)
        p = Stay(SRC + 'python3 ' + program, 1)
        where = []
        for _ in range(secs // 4):
            time.sleep(3)
            o = subprocess.run(['bash', '-c', SRC + 'gz model -m kit -p 2>/dev/null'], capture_output=True, text=True, env=ENV).stdout
            m = [x for x in o.split('\n') if x.strip().startswith('[')]
            if m:
                where.append([float(v) for v in m[0].strip(' []').split()][:2])
            if p.p.poll() is not None:
                break
        said = p.end(1500)
        l.end(300, quiet=True)
        places = {(int(x // 1), int(y // 1)) for x, y in where}
        ok = goal is None and len(places) >= 8 or goal is not None and where and ((where[-1][0] - goal[0]) ** 2 + (where[-1][1] - goal[1]) ** 2) ** 0.5 < 0.3
        note(f'{"ok  " if ok else "FAIL"} {name}: {where[-1:]} after {len(where) * 3.4:.0f} s, {len(places)} places, way: {where}')
        print('ok  ' if ok else 'FAIL', name, where[-1:], len(places), flush=True)
