#!/usr/bin/env bash
# Runs inside a container osrf/ros:DISTRO-desktop, from the folder of the project. PART is 1/4 to 4/4.
D="$ROS_DISTRO"
apt-get update -q > /dev/null
apt-get install -yq sudo ros-$D-example-interfaces > /tmp/apt.txt 2>&1 || tail -5 /tmp/apt.txt
useradd -m -s /bin/bash kit 2> /dev/null; echo 'kit ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/kit; chown -R kit out
su kit -c "export ROS_DISTRO=$D; python3 tests/real/workspaces.py out/exercises.json out/exercises-$D-${PART%/*}.json $PART"
