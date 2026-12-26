#!/usr/bin/env bash
# Does on a fresh Ubuntu computer with Docker what a person does with a download of the site.
# bash tests/real/home.sh FOLDER py|cpp|tracks DISTRO     Writes home-WHAT-DISTRO.txt beside FOLDER.
cd "$1" || exit 1
# The first user of an Ubuntu computer has the number 1000. The one on this computer has another number.
sudo chown -R 1000:1000 "$1"
WHAT="$2"; D="$3"; LOG="$(dirname "$1")/home-$WHAT-$D.txt"; BAD=0
say() { echo "$1" | tee -a "$LOG"; }
# check NAME COMMAND...   Runs it, keeps what it prints, and says whether it worked.
check() {
  local name="$1"; shift; local t=$SECONDS
  if "$@" > /tmp/step.txt 2>&1; then say "ok    $name ($((SECONDS - t)) s)"
  else BAD=$((BAD + 1)); say "FAIL  $name ($((SECONDS - t)) s)"; tail -60 /tmp/step.txt | sed 's/^/      /' | tee -a "$LOG"; fi
}
FIRST=$(ls -d */ | head -1); FIRST=${FIRST%/}
# The container that VS Code builds and enters, with the settings of devcontainer.json.
check "the container for VS Code can be built" docker build -q -t dev -f "$FIRST/.devcontainer/Dockerfile" "$FIRST/.devcontainer"
HOW="--network=host --ipc=host -w /ws -e ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST -e ROS_PYTHON_CHECK_FIELDS=1"
inside() { local dir="$1"; shift; docker run --rm $HOW -v "$PWD/$dir:/ws" dev bash -ic "$1"; }
# VS Code keeps one container, so what rosdep installs in it is there for the next command, too.
stay() { docker exec -i vscode bash -ic "$1"; }
export HOW; export -f inside stay
if [ "$WHAT" != tracks ]; then
  P=my_robot
  docker run -d --name vscode $HOW -v "$PWD/$P:/ws" dev sleep infinity > /dev/null
  check "rosdep finds everything (postCreateCommand)" bash -c "stay 'sudo apt-get update -q && rosdep update -q && rosdep install --from-paths src --ignore-src -y'"
  check "colcon build --symlink-install" bash -c "stay 'colcon build --symlink-install'"
  grep -h "stderr\|warning" /tmp/step.txt | head -5 | tee -a "$LOG"
  check "colcon test, and every test passes" bash -c "stay 'colcon test && colcon test-result --verbose'"
  tail -3 /tmp/step.txt | tee -a "$LOG"
  check "the robot starts, drives and says where it is" bash -c "stay 'ros2 launch my_robot_bringup robot.launch.py > /tmp/launch.txt 2>&1 & sleep 8; timeout 6 ros2 topic pub -r 10 /cmd_vel geometry_msgs/msg/Twist \"{linear: {x: 0.3}}\" > /dev/null; timeout 10 ros2 topic echo --once /odom nav_msgs/msg/Odometry --field pose.pose.position | tee /tmp/odom.txt; cat /tmp/launch.txt; kill %1; grep -q \"base is ready\" /tmp/launch.txt && awk \"/^x:/{ok = \\\$2 > 0.5} END{exit !ok}\" /tmp/odom.txt'"
  docker rm -f vscode > /dev/null
  # The container for the robot itself.
  if [ -f $P/docker/compose.yaml ]; then
    check "docker compose builds the image for the robot" docker compose -f $P/docker/compose.yaml build -q
    check "docker compose starts it" docker compose -f $P/docker/compose.yaml up -d
    sleep 10
    check "the robot runs in its container" bash -c "docker compose -f $P/docker/compose.yaml logs | tee /tmp/logs.txt; grep -q 'base is ready' /tmp/logs.txt"
    check "it stops again" docker compose -f $P/docker/compose.yaml down
  fi
else
  # Every level that has a package: what it starts with, then our solution on top. Both have to build.
  for T in track_*; do
    for N in $( (ls "$T/levels" "$T/solutions" 2> /dev/null) | grep -E '^[0-9]+\.[0-9]+$' | sort -uV); do
      S="$T/solutions/$N/ros2_ws/src"; L="$T/levels/$N/ros2_ws/src"
      if [ -d "$S" ] || [ -d "$L" ]; then
        sudo rm -rf work; sudo install -d -o 1000 -g 1000 work work/src
        [ -d "$L" ] && sudo cp -r "$L/." work/src/; [ -d "$S" ] && sudo cp -r "$S/." work/src/
        ls work/src/*/package.xml > /dev/null 2>&1 || { say "      level $N: only files, no package"; continue; }
        sudo chown -R 1000:1000 work
        check "level $N builds" bash -c "inside work 'sudo apt-get update -q > /dev/null; rosdep update > /dev/null 2>&1; rosdep install --from-paths src --ignore-src -y -r; colcon build'"
      fi
      for F in $(cd "$T/solutions/$N" 2> /dev/null && find . -name '*.py' -not -path '*/ros2_ws/*'); do
        check "level $N: ${F#./} is Python" python3 -c 'import ast, sys; ast.parse(open(sys.argv[1]).read())' "$T/solutions/$N/$F"
      done
      for F in $(cd "$T/solutions/$N" 2> /dev/null && find . -name '*.cpp' -not -path '*/ros2_ws/*'); do
        check "level $N: ${F#./} compiles" bash -c "inside $T 'g++ -std=c++20 -Wall -fsyntax-only solutions/$N/$F'"
      done
    done
  done
fi
say ""; say "$BAD of them did not work: $WHAT, $D"
exit $((BAD > 0))
