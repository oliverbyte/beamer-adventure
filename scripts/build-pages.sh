#!/bin/sh
# Rebuilds the playable demo for GitHub Pages: docs/play = a copy of static/ plus the demo level as "api/level".
set -e
cd "$(dirname "$0")/.."
rm -rf docs/play
mkdir -p docs/play/api
cp -R static/. docs/play/
cp demo/level.json docs/play/api/level
echo "docs/play rebuilt"
