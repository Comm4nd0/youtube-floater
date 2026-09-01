# Changelog

## Unreleased

- Avoid only the focused Herdr pane when a terminal tab is split, while
  retaining normal overlay behavior for single-pane and zoomed tabs.
- Preserve the configured media ratio after manual player resizes.
- Add an optional `Super -` / `Super +` helper for fine ratio-preserving PiP
  steps without changing Omarchy's resize behavior for ordinary windows.

## 0.2.0 (2026-08-31)

- Remember the player size the user sets by hand: a manual resize now
  persists across window closes and shell restarts
  (`$XDG_STATE_HOME/youtube-floater/state.json`) and is used instead of the
  configured `size` when adopting the next player. Resizing back to the
  configured size, or editing `size` in the config, forgets it.

## 0.1.0 (2026-08-31)

- Initial release: auto-adopt YouTube webapp / Picture-in-Picture windows,
  float + pin above tiles, dodge the focused window through configurable
  anchor positions, multi-monitor fallback, hide on fullscreen when no other
  monitor is available.
