#!/usr/bin/env bash
# content/films/_shared/export-web.sh — web encodes and posters for rendered films.
#   content/films/_shared/export-web.sh <dest-dir>
# For each film: <slug>.mp4 (H.264 CRF 24, AAC 128k, faststart) and <slug>.jpg (poster
# frame at the film's most representative moment). Skips the -jude cuts.
set -euo pipefail
dest=${1:?dest dir}
mkdir -p "$dest"
root=$(cd "$(dirname "$0")/.." && pwd)
# film|slug|poster time (s)
films=(
  "attractor|unreasonable-expenditure|16.8"
  "sisyphus|labours-of-sisyphus|10.5"
  "babel|apotheosis-and-overhead|13.0"
  "crown|organization-of-matter|9.0"
  "eclipse|all-this-for-what|10.3"
)
for row in "${films[@]}"; do
  IFS='|' read -r film slug at <<<"$row"
  src="$root/$film/rendered/$slug.mp4"
  [[ -f $src ]] || { echo "missing $src" >&2; exit 1; }
  ffmpeg -y -loglevel error -i "$src" -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p \
    -c:a aac -b:a 128k -movflags +faststart "$dest/$slug.mp4"
  ffmpeg -y -loglevel error -ss "$at" -i "$src" -frames:v 1 -vf scale=1280:-2 -q:v 3 "$dest/$slug.jpg"
  echo "$slug  $(du -h "$dest/$slug.mp4" | cut -f1)  poster $(du -h "$dest/$slug.jpg" | cut -f1)"
done
