#!/bin/bash
# Double-click to start Beamer Adventure (opens Chrome with sound enabled right away)
cd "$(dirname "$0")"
python3 server.py --open
