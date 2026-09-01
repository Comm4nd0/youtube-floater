// Pure decision logic for the YouTube Floater plugin.
// Plain data in (hyprctl -j snapshots), Hyprland dispatch commands out,
// so everything here is unit-testable with `node --test` outside the shell.

export const PLUGIN_ID = "io.github.comm4nd0.youtube-floater"
export const HIDE_WORKSPACE = "special:youtube-floater"

export const DEFAULTS = {
  auto: true,
  positions: ["top-right", "top-left", "bottom-right", "bottom-left"],
  size: [480, 270],
  margin: 12,
  matchers: [
    { class: "-youtube\\.com__" },
    { title: "^Picture[-. ]in[-. ][Pp]icture$" },
  ],
  hideOnFullscreen: true,
}

const POSITION_RE = /^(top|bottom|center)(-(left|right|center))?$/

export function normalizeConfig(raw) {
  var cfg = {}
  raw = raw && typeof raw === "object" ? raw : {}

  cfg.auto = typeof raw.auto === "boolean" ? raw.auto : DEFAULTS.auto
  cfg.hideOnFullscreen = typeof raw.hideOnFullscreen === "boolean" ? raw.hideOnFullscreen : DEFAULTS.hideOnFullscreen
  cfg.margin = isFinite(raw.margin) && Number(raw.margin) >= 0 ? Number(raw.margin) : DEFAULTS.margin

  var size = Array.isArray(raw.size) ? raw.size : []
  cfg.size = size.length === 2 && Number(size[0]) > 0 && Number(size[1]) > 0
    ? [Number(size[0]), Number(size[1])]
    : DEFAULTS.size.slice()

  var positions = Array.isArray(raw.positions)
    ? raw.positions.filter(function (p) { return POSITION_RE.test(String(p)) })
    : []
  cfg.positions = positions.length > 0 ? positions.map(String) : DEFAULTS.positions.slice()

  var matchers = Array.isArray(raw.matchers)
    ? raw.matchers.filter(function (m) {
        return m && typeof m === "object" && (typeof m.class === "string" || typeof m.title === "string")
      })
    : []
  cfg.matchers = matchers.length > 0 ? matchers : DEFAULTS.matchers

  return cfg
}

function toRegex(pattern) {
  try { return new RegExp(pattern) } catch (e) { return null }
}

export function matchWindow(win, matchers) {
  if (!win || win.mapped === false) return false
  for (var i = 0; i < matchers.length; i++) {
    var m = matchers[i]
    var ok = true
    if (typeof m.class === "string") {
      var cre = toRegex(m.class)
      ok = ok && cre !== null && cre.test(String(win.class || ""))
    }
    if (typeof m.title === "string") {
      var tre = toRegex(m.title)
      ok = ok && tre !== null && tre.test(String(win.title || ""))
    }
    if (ok) return true
  }
  return false
}

export function fullscreenLevel(win) {
  if (win.fullscreen === true) return 2
  var n = Number(win.fullscreen)
  return isFinite(n) ? n : 0
}

// Monitor rect in the global logical coordinate space windows live in:
// mode resolution divided by scale, width/height swapped for 90°/270° transforms.
export function monitorRect(mon) {
  var scale = Number(mon.scale) > 0 ? Number(mon.scale) : 1
  var w = mon.width / scale
  var h = mon.height / scale
  if (Number(mon.transform || 0) % 2 === 1) {
    var t = w; w = h; h = t
  }
  return { x: mon.x, y: mon.y, w: w, h: h }
}

export function workArea(mon, margin) {
  var rect = monitorRect(mon)
  var r = Array.isArray(mon.reserved) && mon.reserved.length === 4 ? mon.reserved : [0, 0, 0, 0]
  return {
    x: rect.x + r[0] + margin,
    y: rect.y + r[1] + margin,
    w: rect.w - r[0] - r[2] - margin * 2,
    h: rect.h - r[1] - r[3] - margin * 2,
  }
}

export function anchorRect(area, position, size) {
  var m = POSITION_RE.exec(String(position))
  var v = m ? m[1] : "top"
  var hz = m && m[3] ? m[3] : "center"
  var x = hz === "left" ? area.x
    : hz === "right" ? area.x + area.w - size[0]
    : area.x + (area.w - size[0]) / 2
  var y = v === "top" ? area.y
    : v === "bottom" ? area.y + area.h - size[1]
    : area.y + (area.h - size[1]) / 2
  return { x: Math.round(x), y: Math.round(y), w: size[0], h: size[1] }
}

export function overlapArea(a, b) {
  if (!a || !b) return 0
  var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  var h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

export function windowRect(win) {
  return { x: win.at[0], y: win.at[1], w: win.size[0], h: win.size[1] }
}

// `hyprctl -j activewindow` returns `{}` when nothing has focus (e.g. during
// fullscreen transitions or when a layer surface holds focus).
export function activeWindow(snap) {
  var a = snap.active
  return a && a.address && Array.isArray(a.at) && Array.isArray(a.size) ? a : null
}

// Herdr exposes pane geometry in terminal cells. Map the focused pane back to
// the Hyprland client's logical-pixel rect so placement can avoid the pane the
// user is actually working in instead of treating the whole terminal as busy.
// A single pane (and a zoomed pane) intentionally falls back to the full
// window: there is no inactive subdivision for the floater to occupy.
export function herdrFocusRect(win, response) {
  var snap = response && response.result ? response.result.snapshot : null
  var layouts = snap && Array.isArray(snap.layouts) ? snap.layouts : []
  var layout = null
  for (var i = 0; i < layouts.length; i++) {
    if (layouts[i].workspace_id === snap.focused_workspace_id &&
        layouts[i].tab_id === snap.focused_tab_id) {
      layout = layouts[i]
      break
    }
  }
  if (!layout || layout.zoomed || !Array.isArray(layout.panes) || layout.panes.length < 2)
    return null

  var pane = null
  for (var j = 0; j < layout.panes.length; j++) {
    if (layout.panes[j].pane_id === layout.focused_pane_id || layout.panes[j].focused) {
      pane = layout.panes[j]
      break
    }
  }
  var area = layout.area
  var rect = pane ? pane.rect : null
  var cols = area ? Number(area.x) + Number(area.width) : 0
  var rows = area ? Number(area.y) + Number(area.height) : 0
  if (!rect || !Array.isArray(win.at) || !Array.isArray(win.size) ||
      !(cols > 0) || !(rows > 0) || !(Number(rect.width) > 0) || !(Number(rect.height) > 0))
    return null

  return {
    x: Math.round(win.at[0] + win.size[0] * Number(rect.x) / cols),
    y: Math.round(win.at[1] + win.size[1] * Number(rect.y) / rows),
    w: Math.round(win.size[0] * Number(rect.width) / cols),
    h: Math.round(win.size[1] * Number(rect.height) / rows),
  }
}

function focusedRect(snap, managedAddress) {
  var active = activeWindow(snap)
  if (!active || active.address === managedAddress || fullscreenLevel(active) >= 2) return null
  return herdrFocusRect(active, snap.herdr) || windowRect(active)
}

function samePoint(a, b) {
  return Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2
}

function validSize(s) {
  return Array.isArray(s) && s.length === 2 && Number(s[0]) > 0 && Number(s[1]) > 0
}

function sameSize(a, b) {
  return a[0] === b[0] && a[1] === b[1]
}

function sameAspect(size, ratioSize, tolerance) {
  var crossError = Math.abs(size[0] * ratioSize[1] - size[1] * ratioSize[0])
  return crossError <= Math.max(ratioSize[0], ratioSize[1]) * tolerance
}

// Preserve the configured media ratio after a manual resize. Hyprland's
// SUPER +/- bindings change only the width, while their shifted variants
// change only the height. For a mouse resize, whichever axis moved farther
// proportionally becomes the controlling dimension.
export function proportionalSize(size, previous, ratioSize) {
  if (!validSize(size) || !validSize(ratioSize)) return size
  if (sameAspect(size, ratioSize, 2)) return [size[0], size[1]]

  previous = validSize(previous) ? previous : size
  var dw = Math.abs(size[0] - previous[0]) / previous[0]
  var dh = Math.abs(size[1] - previous[1]) / previous[1]
  var ratio = ratioSize[0] / ratioSize[1]
  if (dh > dw)
    return [Math.max(1, Math.round(size[1] * ratio)), size[1]]
  return [size[0], Math.max(1, Math.round(size[0] / ratio))]
}

// State to keep when there is no managed window: only the remembered
// user-set size, so the next player opens at the size the user chose.
function rememberedState(state) {
  return validSize(state.userSize) ? { userSize: state.userSize } : {}
}

function rectInside(inner, outer, tol) {
  return inner.x >= outer.x - tol && inner.y >= outer.y - tol &&
    inner.x + inner.w <= outer.x + outer.w + tol &&
    inner.y + inner.h <= outer.y + outer.h + tol
}

// Hyprland 0.56+ (Omarchy 4) routes dispatches through the Lua config layer:
// classic `hyprctl dispatch <string>` syntax is rejected, so commands are
// emitted as structured objects and rendered to one `hyprctl eval` script.
export function commandsToLua(commands) {
  var lines = []
  for (var i = 0; i < commands.length; i++) {
    var c = commands[i]
    if (!/^0x[0-9a-fA-F]+$/.test(String(c.address))) continue
    var win = 'window = "address:' + c.address + '"'
    switch (c.type) {
    case "float":
      lines.push('hl.dispatch(hl.dsp.window.float({ action = "on", ' + win + ' }))')
      break
    case "pin":
      lines.push('hl.dispatch(hl.dsp.window.pin({ action = "' + (c.on ? "on" : "off") + '", ' + win + ' }))')
      break
    case "resize":
      lines.push('hl.dispatch(hl.dsp.window.resize({ x = ' + Math.round(c.w) + ', y = ' + Math.round(c.h) + ', ' + win + ' }))')
      break
    case "move":
      lines.push('hl.dispatch(hl.dsp.window.move({ x = ' + Math.round(c.x) + ', y = ' + Math.round(c.y) + ', ' + win + ' }))')
      break
    case "workspace":
      var ws = typeof c.target === "number" ? String(c.target)
        : /^special:[A-Za-z0-9._-]+$/.test(String(c.target)) ? '"' + c.target + '"'
        : null
      if (ws === null) continue
      lines.push('hl.dispatch(hl.dsp.window.move({ workspace = ' + ws + ', silent = true, ' + win + ' }))')
      break
    }
  }
  return lines.join("\n")
}

// A monitor is blocked when its visible workspace holds a truly fullscreen
// window (level >= 2). Maximized windows (level 1) don't block: the floater
// overlays them like ordinary picture-in-picture.
function monitorBlocked(mon, clients, managedAddress) {
  var wsId = mon.activeWorkspace ? mon.activeWorkspace.id : null
  for (var i = 0; i < clients.length; i++) {
    var c = clients[i]
    if (c.address === managedAddress) continue
    if (c.workspace && c.workspace.id === wsId && fullscreenLevel(c) >= 2) return true
  }
  return false
}

// Pick where the floater should sit. Returns null when it should stay put.
// `size` is the size the floater will have after this cycle's commands: the
// window's real size normally, the target size when a resize is being issued —
// anchoring with the wrong one would hang the window off the monitor edge.
function choosePlacement(managed, mustPlace, snap, cfg, size) {
  var focusRect = focusedRect(snap, managed.address)
  var current = windowRect(managed)

  // Monitors in preference order: the floater's current one first.
  var monitors = snap.monitors.slice().sort(function (a, b) {
    return (a.id === managed.monitor ? 0 : 1) - (b.id === managed.monitor ? 0 : 1)
  })

  var fallback = null
  for (var mi = 0; mi < monitors.length; mi++) {
    var mon = monitors[mi]
    if (monitorBlocked(mon, snap.clients, managed.address)) continue
    var area = workArea(mon, cfg.margin)
    if (area.w < size[0] || area.h < size[1]) continue
    for (var pi = 0; pi < cfg.positions.length; pi++) {
      var rect = anchorRect(area, cfg.positions[pi], size)
      var overlap = focusRect ? overlapArea(rect, focusRect) : 0
      if (overlap === 0) {
        if (!mustPlace && samePoint(rect, current)) return null
        return rect
      }
      if (fallback === null || overlap < fallback.overlap)
        fallback = { rect: rect, overlap: overlap }
    }
  }
  return fallback ? fallback.rect : null
}

// Main entry point. state: { address, cfgKey, userSize?, pendingResize? }
// (or {}). snap: parsed { clients, monitors, active } from hyprctl -j.
// cfg: normalizeConfig output.
// Returns { commands: [structured commands for commandsToLua], state: next }.
export function decide(state, snap, cfg) {
  var commands = []
  var cfgKey = JSON.stringify([cfg.positions, cfg.size, cfg.margin])
  var cfgChanged = state.cfgKey !== undefined && state.cfgKey !== cfgKey
  var clients = Array.isArray(snap.clients) ? snap.clients : []
  var monitors = Array.isArray(snap.monitors) ? snap.monitors : []
  if (monitors.length === 0) return { commands: commands, state: state }

  var managed = null
  if (state.address) {
    for (var i = 0; i < clients.length; i++)
      if (clients[i].address === state.address) { managed = clients[i]; break }
    if (!managed) return { commands: commands, state: rememberedState(state) }
  } else if (cfg.auto) {
    for (var j = 0; j < clients.length; j++) {
      var c = clients[j]
      var onOwnSpecial = c.workspace && c.workspace.name === HIDE_WORKSPACE
      var onOtherSpecial = c.workspace && String(c.workspace.name).indexOf("special:") === 0 && !onOwnSpecial
      if (!onOtherSpecial && matchWindow(c, cfg.matchers)) { managed = c; break }
    }
    if (!managed) return { commands: commands, state: rememberedState(state) }
  } else {
    return { commands: commands, state: state }
  }

  var a = managed.address

  // The size the user last set by hand; an explicit config edit beats it.
  var userSize = !cfgChanged && validSize(state.userSize) ? state.userSize : undefined
  // A resize we dispatched but have not yet seen land. Any size change since
  // it was issued settles it (it landed, was clamped, or the user overrode
  // it) — the plain observation logic below takes over from there.
  var pendingResize = state.pendingResize &&
    validSize(state.pendingResize.to) && validSize(state.pendingResize.from)
    ? state.pendingResize : undefined
  if (pendingResize && !sameSize(managed.size, pendingResize.from)) pendingResize = undefined

  function outState() {
    var next = { address: a, cfgKey: cfgKey }
    if (userSize) next.userSize = userSize
    if (pendingResize) next.pendingResize = pendingResize
    return next
  }

  // The user fullscreened/maximized the player on purpose — hands off.
  if (fullscreenLevel(managed) >= 1) return { commands: commands, state: outState() }

  var adopting = state.address !== managed.address
  var hidden = managed.workspace && managed.workspace.name === HIDE_WORKSPACE
  var active = activeWindow(snap)
  var focusedOnFloater = active !== null && active.address === managed.address

  var eligible = monitors.filter(function (m) {
    return !monitorBlocked(m, clients, managed.address)
  })

  if (hidden) {
    if (eligible.length === 0) return { commands: commands, state: outState() }
    // Restore onto the focused monitor when possible, else any unblocked one.
    var target = eligible.filter(function (m) { return m.focused })[0] || eligible[0]
    commands.push({ type: "workspace", address: a, target: target.activeWorkspace.id })
    commands.push({ type: "pin", address: a, on: true })
    // Keep whatever size the window had when it was hidden (it may have been
    // resized by hand); only re-place it.
    var restoreRect = anchorRect(workArea(target, cfg.margin), cfg.positions[0], managed.size)
    commands.push({ type: "move", address: a, x: restoreRect.x, y: restoreRect.y })
    return { commands: commands, state: outState() }
  }

  if (eligible.length === 0) {
    if (cfg.hideOnFullscreen) {
      commands.push({ type: "pin", address: a, on: false })
      commands.push({ type: "workspace", address: a, target: HIDE_WORKSPACE })
    }
    return { commands: commands, state: outState() }
  }

  // A size that differs from what we last asked for, with no resize in
  // flight, is the user's choice. Keep the configured media ratio while
  // retaining the dimension the user changed, then remember the result.
  // This also repairs a previously persisted off-ratio size.
  if (!adopting && !cfgChanged && !pendingResize && managed.floating) {
    var previousSize = userSize || cfg.size
    if (!sameSize(managed.size, previousSize) || !sameAspect(managed.size, cfg.size, 2)) {
      var chosenSize = proportionalSize(managed.size, previousSize, cfg.size)
      userSize = sameSize(chosenSize, cfg.size) ? undefined : chosenSize
      if (!sameSize(chosenSize, managed.size)) {
        commands.push({ type: "resize", address: a, w: chosenSize[0], h: chosenSize[1] })
        pendingResize = { to: chosenSize, from: [managed.size[0], managed.size[1]] }
      }
    }
  }

  var wantSize = userSize || cfg.size
  if (adopting && userSize) wantSize = userSize = proportionalSize(userSize, userSize, cfg.size)

  if (adopting || cfgChanged) {
    if (!managed.floating) commands.push({ type: "float", address: a })
    if (!managed.pinned) commands.push({ type: "pin", address: a, on: true })
    if (!sameSize(managed.size, wantSize)) {
      commands.push({ type: "resize", address: a, w: wantSize[0], h: wantSize[1] })
      pendingResize = { to: wantSize, from: [managed.size[0], managed.size[1]] }
    }
  }

  var floaterMonitorBlocked = !eligible.some(function (m) { return m.id === managed.monitor })

  // Leave the floater alone while the user is interacting with it.
  if (!focusedOnFloater || floaterMonitorBlocked) {
    // A floater hanging off every monitor (e.g. anchored while smaller, then
    // resized by hand over the edge) spans screens or renders clipped, so
    // re-place it even though nothing else changed.
    var offScreen = !monitors.some(function (m) {
      return rectInside(windowRect(managed), monitorRect(m), 2)
    })
    var mustPlace = adopting || floaterMonitorBlocked || cfgChanged || offScreen
    var overlapsFocus = false
    if (!mustPlace) overlapsFocus = overlapArea(windowRect(managed), focusedRect(snap, managed.address)) > 0
    if (mustPlace || overlapsFocus) {
      var willResize = commands.some(function (c) { return c.type === "resize" })
      var rect = choosePlacement(managed, mustPlace, snap, cfg, willResize ? wantSize : managed.size)
      if (rect && !samePoint(rect, windowRect(managed)))
        commands.push({ type: "move", address: a, x: rect.x, y: rect.y })
    }
  }

  return { commands: commands, state: outState() }
}
