#!/usr/bin/env bash
# Runs inside a container osrf/ros:DISTRO-desktop, from the folder of the project. PART is 1/3, 2/3 or 3/3.
D="$ROS_DISTRO"
apt-get update -q > /dev/null
apt-get install -yq sudo > /tmp/apt.txt 2>&1 || tail -5 /tmp/apt.txt
useradd -m -s /bin/bash kit 2> /dev/null; printf 'kit ALL=(ALL) NOPASSWD:ALL\nDefaults env_keep += "DEBIAN_FRONTEND"\n' > /etc/sudoers.d/kit; chown -R kit out
su kit -c "rosdep update > /tmp/rosdep.txt 2>&1 || tail -5 /tmp/rosdep.txt
export ROS_DISTRO=$D
python3 tests/real/workspaces.py out/workspaces.json out/workspaces-$D-${PART%/*}.json $PART
dpkg-query -W python3-colcon-core python3-colcon-ros python3-setuptools python3-rosdep python3-rosdep-modules cmake 2>/dev/null > out/workspaces-versions-$D.txt; colcon version-check 2>/dev/null | head -40 >> out/workspaces-versions-$D.txt; true"
