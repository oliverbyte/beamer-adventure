#!/bin/bash
# Start Beamer Adventure from a terminal: ./start.sh  (PORT=8001 ./start.sh for another port; --no-open = server only)
# AI settings are read by server.py from ai.env (or from the environment).
cd "$(dirname "$0")" || exit 1
if [ "$1" = "--no-open" ]; then exec python3 server.py; fi
exec python3 server.py --open
