#!/usr/bin/env bash
# Runs inside a container osrf/ros:DISTRO-desktop, from the folder of the project.
D="$ROS_DISTRO"
apt-get update -q > /dev/null
apt-get install -yq "ros-$D-rosbag2-storage-mcap" "ros-$D-lifecycle" "ros-$D-composition" "ros-$D-demo-nodes-py" "ros-$D-example-interfaces" "ros-$D-rmw-fastrtps-cpp" "ros-$D-sros2" "ros-$D-xacro" liburdfdom-tools xvfb > /tmp/apt.txt 2>&1 || tail -5 /tmp/apt.txt
useradd -m kit 2> /dev/null; chown -R kit out
su kit -c "source /opt/ros/$D/setup.bash; export ROS_DISTRO=$D; python3 tests/real/compare.py out/scenes.json out/compare-$D.json; dpkg-query -W 'ros-$D-ros2cli' 'ros-$D-turtlesim' 'ros-$D-rclcpp' 'ros-$D-rosbag2' > out/versions-$D.txt"
