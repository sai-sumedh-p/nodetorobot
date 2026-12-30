#!/bin/sh
# Run from the clone with an extracted ZIP as argument. No default browser is opened.
set -eu
copy=$1
sh -n "$copy/start.sh"
sh -n "$copy/Start on Mac.command"
bin=$(mktemp -d "$PWD/out/test-shell-XXXXXX")
# Use a stand-in for python3 so that both launchers can be checked on Git Bash.
cat > "$bin/python3" <<'END'
#!/bin/sh
if [ "$1" = "-c" ]; then exit 0; fi
test "$*" = "-I server.py" && test -f site/index.html && echo "PASS server arguments and working directory"
END
chmod +x "$bin/python3"
# Restrict PATH to the commands the launcher needs, including an empty Python case.
for name in dirname sh; do
  printf '#!/bin/sh\nexec "%s" "$@"\n' "$(command -v "$name")" > "$bin/$name"
  chmod +x "$bin/$name"
done
for name in start.sh 'Start on Mac.command'; do
  output=$(PATH="$bin" sh "$copy/$name" </dev/null)
  echo "$name with pretend Python 3"
  echo "$output" | grep 'PASS server arguments'
done
mkdir "$bin/empty"
cp "$bin/dirname" "$bin/sh" "$bin/empty/"
if output=$(PATH="$bin/empty" sh "$copy/start.sh" --no-browser </dev/null); then
  exit 1
fi
echo "$output" | grep 'Python 3.7 or later is missing'
echo 'PASS missing interpreter guidance'
