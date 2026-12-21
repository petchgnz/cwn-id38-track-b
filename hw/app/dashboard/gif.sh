#!/usr/bin/env bash
# webm/mp4 -> GIF for evidence/gif/ (README เพดานขนาดไฟล์: GIF 10 fps · กว้าง 960 px · <= 3 MB · ยาว <= 20 s)
# usage: dashboard/gif.sh <input.webm> <output.gif> [start_seconds=0] [duration_seconds=20]
# Tries a 256-colour palette first, then 128/64/32 colours until the file is <= 3 MB. Exit 1 if it still does not fit.
set -euo pipefail

in="${1:-}"; out="${2:-}"; start="${3:-0}"; dur="${4:-20}"
if [[ -z "$in" || -z "$out" ]]; then
  echo "usage: $0 <input.webm> <output.gif> [start_s=0] [duration_s<=20]" >&2; exit 2
fi
[[ -f "$in" ]] || { echo "input not found: $in" >&2; exit 2; }
command -v ffmpeg >/dev/null || { echo "ffmpeg not installed" >&2; exit 2; }
MAX_BYTES=3000000   # 3 MB
MAX_DUR=20
FPS=10
WIDTH=960

# clamp duration to <= 20 s (and to what is left of the input)
total=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$in" 2>/dev/null || echo "")
if [[ -z "$total" || "$total" == "N/A" ]]; then   # webm from Playwright often has no duration header -> count by decoding
  total=$(ffmpeg -v error -i "$in" -f null - -progress pipe:1 2>/dev/null | awk -F= '/^out_time_ms=/{v=$2} END{if(v!="") printf "%.3f", v/1000000}')
fi
dur=$(awk -v d="$dur" -v m="$MAX_DUR" -v t="${total:-0}" -v s="$start" 'BEGIN{ if (d>m) d=m; if (t>0 && s+d>t) d=t-s; if (d<=0) d=m; printf "%.3f", d }')

mkdir -p "$(dirname "$out")"
tmp="$(mktemp --suffix=.gif)"
trap 'rm -f "$tmp"' EXIT
for colors in 256 128 64 32; do
  ffmpeg -y -v error -ss "$start" -t "$dur" -i "$in" -an \
    -vf "fps=${FPS},scale=${WIDTH}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" \
    -loop 0 "$tmp"
  size=$(stat -c %s "$tmp")
  echo "gif.sh: ${colors} colours -> $((size / 1000)) KB" >&2
  if (( size <= MAX_BYTES )); then
    mv -f "$tmp" "$out"; trap - EXIT
    w=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$out")
    echo "OK $out · ${w}px wide · ${FPS} fps · ${dur} s · $((size / 1000)) KB"
    exit 0
  fi
done
echo "gif.sh: still > 3 MB at 32 colours — cut a shorter clip (start/duration args) or record a smaller viewport" >&2
exit 1
