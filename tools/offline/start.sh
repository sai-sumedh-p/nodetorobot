#!/bin/sh
cd "$(dirname "$0")" || exit 1
if [ "$1" != "--no-browser" ] && [ ! -t 0 ] && command -v x-terminal-emulator >/dev/null; then
  exec x-terminal-emulator -e sh "$PWD/start.sh"
fi
if ! command -v python3 >/dev/null || ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 7))' 2>/dev/null; then
  echo "Python 3.7 or later is missing. Ask the lab manager or use another computer with Python 3."
elif [ ! -f server.py ] || [ ! -f site/index.html ] || [ ! -f routes.txt ]; then
  echo "Files are missing. Extract the whole ZIP first."
else
  if [ "$1" = "--no-browser" ]; then exec python3 -I server.py "$@"; fi
  python3 -I server.py "$@" && exit 0
fi
echo "Press Enter to close."
read -r answer
exit 1
