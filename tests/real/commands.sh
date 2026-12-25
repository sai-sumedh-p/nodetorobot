#!/usr/bin/env bash
# Runs inside a container osrf/ros:DISTRO-desktop, from the folder of the project.
# Installs the packages that the lessons use, then asks ROS every command.
D="$ROS_DISTRO"
apt-get update -q > /dev/null
for p in ros2controlcli slam-toolbox nav2-map-server teleop-twist-keyboard joint-state-publisher-gui rosbag2-storage-mcap action-tutorials-py lifecycle rqt-graph; do
  apt-get install -yq "ros-$D-$p" > /tmp/apt.txt 2>&1 || echo "not there for $D: $p"
done
apt-get install -yq liburdfdom-tools > /dev/null 2>&1
source "/opt/ros/$D/setup.bash"
python3 tests/real/syntax.py out/commands.json "out/commands-$D.json"
