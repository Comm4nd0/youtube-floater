import { test } from "node:test"
import assert from "node:assert/strict"
import {
  DEFAULTS, HIDE_WORKSPACE,
  normalizeConfig, matchWindow, fullscreenLevel,
  monitorRect, workArea, anchorRect, overlapArea,
  herdrFocusRect, proportionalSize, decide, commandsToLua,
} from "../floaterLogic.mjs"

const CFG = normalizeConfig({})
const CFG_KEY = JSON.stringify([CFG.positions, CFG.size, CFG.margin])

// 2048x1152 logical (2560x1440 @ 1.25), 22px bar reserved at the top —
// mirrors a real Omarchy monitor snapshot.
function monitor(overrides) {
  return Object.assign({
    id: 0, name: "HDMI-A-1", x: 0, y: 0,
    width: 2560, height: 1440, scale: 1.25, transform: 0,
    reserved: [0, 22, 0, 0],
    activeWorkspace: { id: 1, name: "1" },
    focused: true,
  }, overrides)
}

function win(overrides) {
  return Object.assign({
    address: "0xaaa", class: "chrome-youtube.com__-Default", title: "Some video - YouTube",
    mapped: true, floating: true, pinned: true, fullscreen: 0,
    at: [1556, 34], size: [480, 270],
    workspace: { id: 1, name: "1" }, monitor: 0,
  }, overrides)
}

function tile(overrides) {
  return Object.assign({
    address: "0xbbb", class: "Alacritty", title: "term",
    mapped: true, floating: false, pinned: false, fullscreen: 0,
    at: [8, 30], size: [1016, 1114],
    workspace: { id: 1, name: "1" }, monitor: 0,
  }, overrides)
}

function herdr(overrides) {
  const layout = Object.assign({
    area: { x: 28, y: 1, width: 178, height: 55 },
    focused_pane_id: "w1:p2",
    panes: [
      { pane_id: "w1:p1", focused: false, rect: { x: 28, y: 1, width: 89, height: 55 } },
      { pane_id: "w1:p2", focused: true, rect: { x: 117, y: 1, width: 89, height: 55 } },
    ],
    tab_id: "w1:t1", workspace_id: "w1", zoomed: false,
  }, overrides)
  return {
    id: "cli:api:snapshot",
    result: { snapshot: { focused_workspace_id: "w1", focused_tab_id: "w1:t1", layouts: [layout] } },
  }
}

test("normalizeConfig falls back to defaults on bad input", () => {
  const cfg = normalizeConfig({ positions: ["diagonal"], size: [0, -3], margin: -1, matchers: [42] })
  assert.deepEqual(cfg.positions, DEFAULTS.positions)
  assert.deepEqual(cfg.size, DEFAULTS.size)
  assert.equal(cfg.margin, DEFAULTS.margin)
  assert.deepEqual(cfg.matchers, DEFAULTS.matchers)
  assert.equal(cfg.auto, true)
})

test("normalizeConfig keeps valid user values", () => {
  const cfg = normalizeConfig({ positions: ["bottom-left", "center"], size: [640, 360], margin: 0, auto: false })
  assert.deepEqual(cfg.positions, ["bottom-left", "center"])
  assert.deepEqual(cfg.size, [640, 360])
  assert.equal(cfg.margin, 0)
  assert.equal(cfg.auto, false)
})

test("matchWindow matches webapp class and PiP titles across browsers", () => {
  assert.ok(matchWindow(win(), CFG.matchers))
  assert.ok(matchWindow(win({ class: "brave-youtube.com__-Default" }), CFG.matchers))
  assert.ok(matchWindow(win({ class: "firefox", title: "Picture-in-Picture" }), CFG.matchers))
  assert.ok(matchWindow(win({ class: "chromium", title: "Picture in picture" }), CFG.matchers))
  assert.ok(!matchWindow(win({ class: "Alacritty", title: "youtube-dl" }), CFG.matchers))
  assert.ok(!matchWindow(win({ mapped: false }), CFG.matchers))
})

test("matchWindow survives an invalid user regex", () => {
  assert.ok(!matchWindow(win(), [{ class: "(" }]))
})

test("fullscreenLevel normalizes bools and ints", () => {
  assert.equal(fullscreenLevel({ fullscreen: 0 }), 0)
  assert.equal(fullscreenLevel({ fullscreen: 2 }), 2)
  assert.equal(fullscreenLevel({ fullscreen: true }), 2)
  assert.equal(fullscreenLevel({ fullscreen: undefined }), 0)
})

test("monitorRect applies scale and rotation", () => {
  assert.deepEqual(monitorRect(monitor()), { x: 0, y: 0, w: 2048, h: 1152 })
  assert.deepEqual(monitorRect(monitor({ transform: 1 })), { x: 0, y: 0, w: 1152, h: 2048 })
})

test("workArea subtracts reserved insets and margin", () => {
  const area = workArea(monitor(), 12)
  assert.deepEqual(area, { x: 12, y: 34, w: 2024, h: 1106 })
})

test("anchorRect places all supported anchors inside the work area", () => {
  const area = { x: 12, y: 34, w: 2024, h: 1106 }
  assert.deepEqual(anchorRect(area, "top-right", [480, 270]), { x: 1556, y: 34, w: 480, h: 270 })
  assert.deepEqual(anchorRect(area, "top-left", [480, 270]), { x: 12, y: 34, w: 480, h: 270 })
  assert.deepEqual(anchorRect(area, "bottom-right", [480, 270]), { x: 1556, y: 870, w: 480, h: 270 })
  assert.deepEqual(anchorRect(area, "center", [480, 270]), { x: 784, y: 452, w: 480, h: 270 })
})

test("overlapArea", () => {
  assert.equal(overlapArea({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }), 25)
  assert.equal(overlapArea({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), 0)
})

test("keeps the configured ratio using the dimension that changed", () => {
  assert.deepEqual(proportionalSize([580, 270], [480, 270], [480, 270]), [580, 326])
  assert.deepEqual(proportionalSize([480, 370], [480, 270], [480, 270]), [658, 370])
  assert.deepEqual(proportionalSize([580, 326], [480, 270], [480, 270]), [580, 326])
})

test("maps Herdr's focused split pane from cells to the terminal window", () => {
  const terminal = tile({ at: [12, 38], size: [1576, 950] })
  assert.deepEqual(herdrFocusRect(terminal, herdr()), { x: 907, y: 55, w: 681, h: 933 })
})

test("uses the whole terminal when Herdr has only one pane", () => {
  const terminal = tile({ at: [12, 38], size: [1576, 950] })
  const single = herdr({
    focused_pane_id: "w1:p1",
    panes: [{ pane_id: "w1:p1", focused: true, rect: { x: 28, y: 1, width: 178, height: 55 } }],
  })
  assert.equal(herdrFocusRect(terminal, single), null)
})

test("adopts a matching tiled window: float, pin, resize, place", () => {
  const yt = win({ floating: false, pinned: false, at: [8, 30], size: [1016, 1114] })
  const snap = { clients: [yt, tile({ at: [1032, 30], size: [1008, 1114], address: "0xccc" })], monitors: [monitor()], active: null }
  const res = decide({}, snap, CFG)
  assert.deepEqual(res.state, {
    address: "0xaaa", cfgKey: CFG_KEY,
    pendingResize: { to: [480, 270], from: [1016, 1114] },
  })
  assert.deepEqual(res.commands, [
    { type: "float", address: "0xaaa" },
    { type: "pin", address: "0xaaa", on: true },
    { type: "resize", address: "0xaaa", w: 480, h: 270 },
    { type: "move", address: "0xaaa", x: 1556, y: 34 },
  ])
})

test("does nothing when auto is off and nothing is managed", () => {
  const snap = { clients: [win({ floating: false })], monitors: [monitor()], active: null }
  const res = decide({}, snap, normalizeConfig({ auto: false }))
  assert.deepEqual(res.commands, [])
  assert.deepEqual(res.state, {})
})

test("clears state when the managed window closes", () => {
  const snap = { clients: [tile()], monitors: [monitor()], active: tile() }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [])
  assert.deepEqual(res.state, {})
})

test("dodges to the next anchor when the focused window overlaps it", () => {
  // Floater sits top-right; focused tile covers the right half.
  const yt = win({ at: [1556, 34] })
  const focus = tile({ at: [1032, 30], size: [1008, 1114] })
  const snap = { clients: [yt, focus], monitors: [monitor()], active: focus }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [{ type: "move", address: "0xaaa", x: 12, y: 34 }])
})

test("dodges away from the focused Herdr pane instead of the whole terminal", () => {
  const yt = win({ at: [1556, 34] })
  const terminal = tile({ at: [12, 38], size: [1576, 950] })
  const snap = { clients: [yt, terminal], monitors: [monitor()], active: terminal, herdr: herdr() }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [{ type: "move", address: "0xaaa", x: 12, y: 34 }])
})

test("stays put when the focused window does not overlap", () => {
  const yt = win({ at: [1556, 34] })
  const focus = tile({ at: [8, 30], size: [1016, 1114] })
  const snap = { clients: [yt, focus], monitors: [monitor()], active: focus }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [])
})

test("respects a manual position while it does not overlap focus", () => {
  const yt = win({ at: [700, 500] }) // user-dragged, not an anchor
  const focus = tile({ at: [8, 30], size: [600, 400] })
  const snap = { clients: [yt, focus], monitors: [monitor()], active: focus }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [])
})

test("never moves while the floater itself is focused", () => {
  const yt = win({ at: [1556, 34] })
  const other = tile({ at: [1032, 30], size: [1008, 1114] })
  const snap = { clients: [yt, other], monitors: [monitor()], active: yt }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [])
})

test("falls back to least-overlap anchor when a maximized window covers everything", () => {
  const focus = tile({ fullscreen: 1, at: [8, 30], size: [2032, 1114] })
  const yt = win({ at: [700, 500] }) // overlapping the maximized window
  const snap = { clients: [yt, focus], monitors: [monitor()], active: focus }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  // All anchors overlap equally-ish; the first configured one wins the tie.
  assert.deepEqual(res.commands, [{ type: "move", address: "0xaaa", x: 1556, y: 34 }])
})

test("moves to the second monitor when the first has a fullscreen window", () => {
  const mon2 = monitor({ id: 1, name: "DP-1", x: 2048, focused: false, activeWorkspace: { id: 6, name: "6" } })
  const fs = tile({ fullscreen: 2, at: [0, 0], size: [2048, 1152] })
  const yt = win({ at: [1556, 34] })
  const snap = { clients: [yt, fs], monitors: [monitor(), mon2], active: fs }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [{ type: "move", address: "0xaaa", x: 3604, y: 34 }])
})

test("hides to the special workspace when fullscreen and no other monitor", () => {
  const fs = tile({ fullscreen: 2, at: [0, 0], size: [2048, 1152] })
  const yt = win({ at: [1556, 34] })
  const snap = { clients: [yt, fs], monitors: [monitor()], active: fs }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [
    { type: "pin", address: "0xaaa", on: false },
    { type: "workspace", address: "0xaaa", target: HIDE_WORKSPACE },
  ])
})

test("stays hidden while fullscreen persists, restores when it ends", () => {
  const fs = tile({ fullscreen: 2, at: [0, 0], size: [2048, 1152] })
  const hiddenYt = win({ pinned: false, workspace: { id: -99, name: HIDE_WORKSPACE } })
  const during = decide({ address: "0xaaa" }, { clients: [hiddenYt, fs], monitors: [monitor()], active: fs }, CFG)
  assert.deepEqual(during.commands, [])

  const after = decide({ address: "0xaaa" }, { clients: [hiddenYt, tile()], monitors: [monitor()], active: null }, CFG)
  assert.deepEqual(after.commands, [
    { type: "workspace", address: "0xaaa", target: 1 },
    { type: "pin", address: "0xaaa", on: true },
    { type: "move", address: "0xaaa", x: 1556, y: 34 },
  ])
})

test("anchors with the window's real size after a manual resize", () => {
  // User resized the floater to 800x450; the old top-right x for a 480-wide
  // window (1556) would hang 308px past the 2048px monitor edge.
  const yt = win({ at: [1556, 34], size: [800, 450] })
  const focus = tile({ at: [1032, 30], size: [1008, 1114] }) // overlaps it
  const mon2 = monitor({ id: 1, name: "DP-1", x: 2048, focused: false, activeWorkspace: { id: 6, name: "6" } })
  const snap = { clients: [yt, focus], monitors: [monitor(), mon2], active: focus }
  const res = decide({ address: "0xaaa", cfgKey: CFG_KEY }, snap, CFG)
  // top-left is the first anchor clear of the focused tile; sized for 800x450.
  assert.deepEqual(res.commands, [{ type: "move", address: "0xaaa", x: 12, y: 34 }])
})

test("remembers a manual resize and reuses it for the next player", () => {
  // User resized the floater to 800x450: the size is remembered in state.
  const yt = win({ at: [12, 34], size: [800, 450] })
  const seen = decide({ address: "0xaaa", cfgKey: CFG_KEY }, { clients: [yt], monitors: [monitor()], active: null }, CFG)
  assert.deepEqual(seen.commands, [])
  assert.deepEqual(seen.state, { address: "0xaaa", cfgKey: CFG_KEY, userSize: [800, 450] })

  // The window closes: the size survives even though the address is gone.
  const closed = decide(seen.state, { clients: [tile()], monitors: [monitor()], active: null }, CFG)
  assert.deepEqual(closed.state, { userSize: [800, 450] })

  // A new player opens: adopted at the remembered size, not cfg.size.
  const fresh = win({ address: "0xddd", floating: false, pinned: false, at: [8, 30], size: [1016, 1114] })
  const adopted = decide(closed.state, { clients: [fresh], monitors: [monitor()], active: null }, CFG)
  assert.deepEqual(adopted.commands, [
    { type: "float", address: "0xddd" },
    { type: "pin", address: "0xddd", on: true },
    { type: "resize", address: "0xddd", w: 800, h: 450 },
    { type: "move", address: "0xddd", x: 1236, y: 34 }, // top-right for 800 wide
  ])
  assert.deepEqual(adopted.state.userSize, [800, 450])
})

test("resizing back to cfg.size by hand forgets the remembered size", () => {
  const yt = win({ at: [1556, 34], size: [480, 270] })
  const snap = { clients: [yt], monitors: [monitor()], active: null }
  const res = decide({ address: "0xaaa", cfgKey: CFG_KEY, userSize: [800, 450] }, snap, CFG)
  assert.deepEqual(res.commands, [])
  assert.deepEqual(res.state, { address: "0xaaa", cfgKey: CFG_KEY })
})

test("corrects a SUPER +/- width resize to the configured media ratio", () => {
  const yt = win({ size: [580, 270] })
  const snap = { clients: [yt], monitors: [monitor()], active: yt }
  const res = decide({ address: "0xaaa", cfgKey: CFG_KEY, userSize: [480, 270] }, snap, CFG)
  assert.deepEqual(res.commands, [{ type: "resize", address: "0xaaa", w: 580, h: 326 }])
  assert.deepEqual(res.state, {
    address: "0xaaa", cfgKey: CFG_KEY, userSize: [580, 326],
    pendingResize: { to: [580, 326], from: [580, 270] },
  })
})

test("repairs a remembered off-ratio PiP size", () => {
  const yt = win({ size: [580, 370] })
  const snap = { clients: [yt], monitors: [monitor()], active: yt }
  const res = decide({ address: "0xaaa", cfgKey: CFG_KEY, userSize: [580, 370] }, snap, CFG)
  assert.deepEqual(res.commands, [{ type: "resize", address: "0xaaa", w: 580, h: 326 }])
  assert.deepEqual(res.state.userSize, [580, 326])
})

test("editing size in config overrides the remembered size", () => {
  const yt = win({ at: [12, 34], size: [800, 450] })
  const snap = { clients: [yt], monitors: [monitor()], active: null }
  const cfg = normalizeConfig({ size: [640, 360] })
  const res = decide({ address: "0xaaa", cfgKey: CFG_KEY, userSize: [800, 450] }, snap, cfg)
  assert.deepEqual(res.commands, [
    { type: "resize", address: "0xaaa", w: 640, h: 360 },
    { type: "move", address: "0xaaa", x: 1396, y: 34 },
  ])
  assert.equal(res.state.userSize, undefined)
})

test("does not mistake its own in-flight resize for a user resize", () => {
  const fresh = win({ floating: false, pinned: false, at: [8, 30], size: [1016, 1114] })
  const adopted = decide({}, { clients: [fresh], monitors: [monitor()], active: null }, CFG)

  // Next snapshot arrives before the dispatched resize lands: the still-large
  // window must not be recorded as a user-chosen size.
  const before = decide(adopted.state, { clients: [fresh], monitors: [monitor()], active: null }, CFG)
  assert.equal(before.state.userSize, undefined)
  assert.deepEqual(before.state.pendingResize, { to: [480, 270], from: [1016, 1114] })

  // Once the resize lands at cfg.size, the pending marker clears silently.
  const landed = win({ at: [1556, 34], size: [480, 270] })
  const after = decide(before.state, { clients: [landed], monitors: [monitor()], active: null }, CFG)
  assert.deepEqual(after.state, { address: "0xaaa", cfgKey: CFG_KEY })
})

test("re-places a floater that spans monitors even when nothing has focus", () => {
  // At x=1800 an 800-wide window crosses the 2048px monitor boundary.
  const yt = win({ at: [1800, 34], size: [800, 450] })
  const mon2 = monitor({ id: 1, name: "DP-1", x: 2048, focused: false, activeWorkspace: { id: 6, name: "6" } })
  const snap = { clients: [yt], monitors: [monitor(), mon2], active: null }
  const res = decide({ address: "0xaaa", cfgKey: CFG_KEY }, snap, CFG)
  assert.deepEqual(res.commands, [{ type: "move", address: "0xaaa", x: 1236, y: 34 }])
})

test("leaves the player alone when the user fullscreened it themselves", () => {
  const yt = win({ fullscreen: 2, at: [0, 0], size: [2048, 1152] })
  const snap = { clients: [yt, tile()], monitors: [monitor()], active: yt }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [])
  assert.deepEqual(res.state, { address: "0xaaa", cfgKey: CFG_KEY })
})

test("re-places and resizes when the user edits positions/size in config", () => {
  const yt = win({ at: [1556, 34] })
  const snap = { clients: [yt, tile()], monitors: [monitor()], active: null }
  const cfg = normalizeConfig({ positions: ["bottom-left"], size: [640, 360] })
  const res = decide({ address: "0xaaa", cfgKey: CFG_KEY }, snap, cfg)
  assert.deepEqual(res.commands, [
    { type: "resize", address: "0xaaa", w: 640, h: 360 },
    { type: "move", address: "0xaaa", x: 12, y: 780 },
  ])
  // Once the new cfgKey is in state, the same config is no longer "a change".
  const again = decide(res.state, snap, cfg)
  assert.deepEqual(again.commands, [])
})

test("honors custom position priority", () => {
  const cfg = normalizeConfig({ positions: ["bottom-left", "top-left"] })
  const yt = win({ floating: false, pinned: false })
  const snap = { clients: [yt], monitors: [monitor()], active: null }
  const res = decide({}, snap, cfg)
  assert.deepEqual(res.commands[res.commands.length - 1], { type: "move", address: "0xaaa", x: 12, y: 870 })
})

test("survives an empty activewindow object (fullscreen/layer focus transitions)", () => {
  // hyprctl -j activewindow returns {} when nothing has focus; this used to
  // throw in windowRect() and stall the service.
  const mon2 = monitor({ id: 1, name: "DP-1", x: 2048, focused: false, activeWorkspace: { id: 6, name: "6" } })
  const fs = tile({ fullscreen: 2, at: [0, 0], size: [2048, 1152] })
  const yt = win({ at: [1556, 34] })
  const snap = { clients: [yt, fs], monitors: [monitor(), mon2], active: {} }
  const res = decide({ address: "0xaaa" }, snap, CFG)
  assert.deepEqual(res.commands, [{ type: "move", address: "0xaaa", x: 3604, y: 34 }])
})

test("commandsToLua renders dispatch statements and rejects unsafe values", () => {
  const lua = commandsToLua([
    { type: "float", address: "0xaaa" },
    { type: "pin", address: "0xaaa", on: false },
    { type: "resize", address: "0xaaa", w: 480, h: 270 },
    { type: "move", address: "0xaaa", x: 12, y: 34 },
    { type: "workspace", address: "0xaaa", target: HIDE_WORKSPACE },
    { type: "workspace", address: "0xaaa", target: 3 },
    { type: "move", address: "not-an-address\") os.exit()", x: 0, y: 0 },
    { type: "workspace", address: "0xaaa", target: 'special:x"; bad' },
  ])
  assert.deepEqual(lua.split("\n"), [
    'hl.dispatch(hl.dsp.window.float({ action = "on", window = "address:0xaaa" }))',
    'hl.dispatch(hl.dsp.window.pin({ action = "off", window = "address:0xaaa" }))',
    'hl.dispatch(hl.dsp.window.resize({ x = 480, y = 270, window = "address:0xaaa" }))',
    'hl.dispatch(hl.dsp.window.move({ x = 12, y = 34, window = "address:0xaaa" }))',
    'hl.dispatch(hl.dsp.window.move({ workspace = "special:youtube-floater", silent = true, window = "address:0xaaa" }))',
    'hl.dispatch(hl.dsp.window.move({ workspace = 3, silent = true, window = "address:0xaaa" }))',
  ])
})
