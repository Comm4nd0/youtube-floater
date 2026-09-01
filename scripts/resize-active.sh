#!/usr/bin/env bash

set -euo pipefail

direction=${1:-}
case "$direction" in
smaller) stock_delta=-100 ;;
larger) stock_delta=100 ;;
*) exit 2 ;;
esac

active=$(hyprctl -j activewindow)
address=$(jq -r '.address // ""' <<<"$active")
class=$(jq -r '.class // ""' <<<"$active")
title=$(jq -r '.title // ""' <<<"$active")
floating=$(jq -r '.floating // false' <<<"$active")

shell_config=${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/shell.json
plugin_entry='{}'
if [[ -r "$shell_config" ]]; then
  plugin_entry=$(jq -c '
    (.plugins // [])
    | map(select(.id == "io.github.comm4nd0.youtube-floater"))
    | (last // {})
  ' "$shell_config" 2>/dev/null || printf '{}')
fi

is_player=false
if jq -e --arg class "$class" --arg title "$title" '
  (if ((.matchers | type) == "array" and (.matchers | length) > 0)
   then .matchers
   else [
     {"class":"-youtube\\.com__"},
     {"title":"^Picture[-. ][Ii]n[-. ][Pp]icture$"}
   ] end)
  | any(.[]; . as $matcher
      | (($matcher.class == null) or (try ($class | test($matcher.class)) catch false))
      and (($matcher.title == null) or (try ($title | test($matcher.title)) catch false)))
' <<<"$plugin_entry" >/dev/null; then
  is_player=true
fi

if [[ "$floating" != true || "$is_player" != true || ! "$address" =~ ^0x[0-9a-fA-F]+$ ]]; then
  hyprctl eval "hl.dispatch(hl.dsp.window.resize({ x = $stock_delta, y = 0, relative = true }))" >/dev/null
  exit 0
fi

read -r width _height < <(jq -r '.size | @tsv' <<<"$active")
ratio_width=480
ratio_height=270
configured_ratio=$(jq -r '(.size // [480, 270]) | @tsv' <<<"$plugin_entry" 2>/dev/null || true)
if [[ "$configured_ratio" =~ ^[0-9]+[[:space:]][0-9]+$ ]]; then
  read -r ratio_width ratio_height <<<"$configured_ratio"
  if (( ratio_width <= 0 || ratio_height <= 0 )); then
    ratio_width=480
    ratio_height=270
  fi
fi

gcd_left=$ratio_width
gcd_right=$ratio_height
while (( gcd_right != 0 )); do
  gcd_next=$((gcd_left % gcd_right))
  gcd_left=$gcd_right
  gcd_right=$gcd_next
done

ratio_unit_width=$((ratio_width / gcd_left))
ratio_unit_height=$((ratio_height / gcd_left))
step_units=$(((32 + ratio_unit_width - 1) / ratio_unit_width))
step_width=$((ratio_unit_width * step_units))

if [[ "$direction" == larger ]]; then
  target_width=$(((width / step_width + 1) * step_width))
else
  target_width=$((((width - 1) / step_width) * step_width))
  minimum_width=$((((240 + ratio_unit_width - 1) / ratio_unit_width) * ratio_unit_width))
  (( target_width < minimum_width )) && target_width=$minimum_width
fi
target_height=$((target_width * ratio_unit_height / ratio_unit_width))

hyprctl eval "hl.dispatch(hl.dsp.window.resize({ x = $target_width, y = $target_height, window = \"address:$address\" }))" >/dev/null
