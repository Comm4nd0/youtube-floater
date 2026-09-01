# YouTube Floater

An [Omarchy](https://omarchy.org) shell plugin that keeps your YouTube player
floating **above all tiles** while staying **out of your way**.

When a YouTube window opens (the Omarchy YouTube webapp or a browser
Picture-in-Picture window), the plugin floats it, pins it, and parks it in one
of your preferred corners. Whenever the window you're working in would be
covered, the player automatically dodges to the next configured position — on
another monitor if it has to. If something goes fullscreen and there's nowhere
left to go, the player hides (audio keeps playing) and pops back when
fullscreen ends.

When the focused terminal is running [Herdr](https://herdr.dev), the floater
also understands Herdr's pane subdivisions. It avoids only the focused pane,
so an inactive split can hold the player. Single-pane and zoomed layouts retain
the normal picture-in-picture overlay behavior.

![preview](preview.png)

## Install

```bash
omarchy plugin add https://github.com/Comm4nd0/youtube-floater
omarchy plugin enable io.github.comm4nd0.youtube-floater
```

Then open YouTube (`omarchy launch` → YouTube webapp, or any browser
Picture-in-Picture window) and it just works.

## Behavior

- **Adopt**: a matching window is floated, pinned, resized, and placed at your
  first preferred position the moment it opens.
- **Dodge**: when the focused window overlaps the player, it moves to the
  first position in your `positions` list that is clear. If every position on
  the current monitor is covered, it tries your other monitors.
- **Herdr-aware**: in a split Herdr tab, the focused pane is treated as the
  occupied region; pane focus changes are picked up automatically.
- **Fullscreen**: a fullscreen window pushes the player to another monitor;
  with no other monitor it hides on a special workspace until fullscreen ends.
- **Respectful**: it never moves the player while you're focused on it, leaves
  it alone if you fullscreen/maximize the player yourself, and won't touch a
  manually dragged position until it gets in the way again.
- **Remembers your size**: resize the player by hand and that size sticks — it
  is used instead of `size` for every later player, surviving window closes
  and shell restarts (stored in `~/.local/state/youtube-floater/`). Resize
  back to exactly the configured `size`, or edit `size` in the config, to
  forget it.
- **Keeps the media ratio**: keyboard and mouse resizes retain the aspect ratio
  from `size` instead of adding black bars.
- **Fine PiP steps**: the optional `scripts/resize-active.sh` binding helper
  moves through exact ratio-preserving sizes in roughly 32-pixel width steps.
  For 16:9 media, each step is exactly 32x18. Non-player windows retain
  Omarchy's stock 100-pixel resize behavior.

## Configuration

All settings live on the plugin's entry in `~/.config/omarchy/shell.json`
(`plugins[]`). Every key is optional; the shell hot-reloads on save.

```json
{
  "plugins": [
    {
      "id": "io.github.comm4nd0.youtube-floater",
      "auto": true,
      "positions": ["top-right", "top-left", "bottom-right", "bottom-left"],
      "size": [480, 270],
      "margin": 12,
      "matchers": [
        { "class": "-youtube\\.com__" },
        { "title": "^Picture[-. ]in[-. ][Pp]icture$" }
      ],
      "hideOnFullscreen": true
    }
  ]
}
```

| Key | Default | Meaning |
|-----|---------|---------|
| `auto` | `true` | Automatically manage matching windows when they open. Set `false` to disable without uninstalling. |
| `positions` | `["top-right", "top-left", "bottom-right", "bottom-left"]` | Ordered anchor preference. Valid values: `top-left`, `top-right`, `top-center`, `bottom-left`, `bottom-right`, `bottom-center`, `center-left`, `center-right`, `center`. |
| `size` | `[480, 270]` | Player size in logical pixels (16:9 by default). A manual resize of the player takes precedence until you resize back or change this value. |
| `margin` | `12` | Gap between the player and screen/bar edges. |
| `matchers` | YouTube webapp + PiP | Which windows to manage. Each matcher has a `class` and/or `title` regex; a window matching any matcher is adopted. Add `{ "class": "^mpv$" }` for mpv, tweak for Twitch, etc. |
| `hideOnFullscreen` | `true` | Hide to a special workspace when fullscreen leaves nowhere to go. Set `false` to overlay fullscreen windows instead. |

### Fine-grained `Super -` / `Super +` resizing

Omarchy's stock horizontal resize keys change width by 100 pixels without
changing height. To give matching player windows smaller ratio-preserving
steps while retaining the stock behavior for every other window, add this to
`~/.config/hypr/bindings.lua`:

```lua
local youtube_floater_resize = os.getenv("HOME") ..
  "/.config/omarchy/plugins/io.github.comm4nd0.youtube-floater/scripts/resize-active.sh"

hl.unbind("SUPER + code:20")
hl.unbind("SUPER + code:21")
o.bind("SUPER + code:20", "Smaller PiP / expand tiled window left", youtube_floater_resize .. " smaller")
o.bind("SUPER + code:21", "Larger PiP / shrink tiled window left", youtube_floater_resize .. " larger")
```

Hyprland reloads the binding file when it changes. Run `hyprctl configerrors`
afterward to confirm the override parsed cleanly.

## Development

```bash
node --test                # unit tests for the placement/dodge logic
./scripts/dev-install.sh   # validate + sync into ~/.config/omarchy/plugins/
omarchy restart shell      # service plugins need a shell restart to remount
```

The placement logic is pure JavaScript in `floaterLogic.mjs` (data in,
structured commands out); `Service.qml` only wires Hyprland events to
`hyprctl -j` snapshots and runs the resulting commands. Commands are executed
through `hyprctl eval` with the `hl.dsp.window.*` Lua dispatcher builders,
because Hyprland's Lua config layer (used by Omarchy 4) no longer accepts
classic `hyprctl dispatch` strings.

## Requirements

- Omarchy 4.x (Quickshell-based shell with the plugin system)
- Hyprland with the Lua config layer (ships with Omarchy 4; tested on 0.56)
- Optional: Herdr 0.8+ for pane-aware terminal placement

## License

MIT
