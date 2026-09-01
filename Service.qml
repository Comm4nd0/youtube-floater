import QtQuick
import Quickshell.Io
import Quickshell.Hyprland
import "floaterLogic.mjs" as Logic

// YouTube Floater: keeps a matching player window floating + pinned above the
// tiles and moves it to the next configured anchor whenever the window the
// user is working in would be covered. Decisions live in floaterLogic.mjs;
// this file only wires Hyprland events to hyprctl snapshots and dispatches.
Item {
  id: root

  // Injected by omarchy-shell (the service loader).
  property var shell: null

  readonly property var config: Logic.normalizeConfig(pluginEntry())
  property var floaterState: ({})
  // Last persisted user-set size ([w, h] or null) and whether the state file
  // has been read yet; the first probe waits for it so an adopt does not race
  // the remembered size.
  property var savedSize: null
  property bool stateLoaded: false
  property string pendingWrite: ""
  property bool herdrActive: false
  property bool floaterFocused: false

  function pluginEntry() {
    var cfg = shell && shell.shellConfig ? shell.shellConfig : null
    var entries = cfg && Array.isArray(cfg.plugins) ? cfg.plugins : []
    for (var i = 0; i < entries.length; i++) {
      if (entries[i] && entries[i].id === Logic.PLUGIN_ID) return entries[i]
    }
    return ({})
  }

  Connections {
    target: Hyprland
    function onRawEvent(event) {
      switch (event.name) {
      case "openwindow":
      case "closewindow":
      case "activewindow":
      case "movewindow":
      case "changefloatingmode":
      case "fullscreen":
      case "workspacev2":
      case "monitoraddedv2":
      case "monitorremoved":
        debounce.restart()
      }
    }
  }

  // Coalesce event bursts (tiling reflows fire several events per change) and
  // let Hyprland settle before we read geometry back.
  Timer {
    id: debounce
    interval: 150
    onTriggered: {
      if (!root.stateLoaded || probe.running) restart()
      else probe.running = true
    }
  }

  // Herdr pane focus and keyboard-driven PiP resizes happen inside an existing
  // Hyprland client. Poll only while either interaction is active.
  Timer {
    id: geometryPoll
    interval: 500
    repeat: true
    running: root.herdrActive || root.floaterFocused
    onTriggered: debounce.restart()
  }

  onConfigChanged: debounce.restart()
  Component.onCompleted: debounce.restart()

  Process {
    id: probe
    command: ["bash", "-c",
      "c=$(hyprctl -j clients); m=$(hyprctl -j monitors); a=$(hyprctl -j activewindow); " +
      "case $a in '{'*) ;; *) a=null;; esac; " +
      "h=null; pid=$(printf %s \"$a\" | jq -r '.pid // empty' 2>/dev/null); " +
      "if [ -n \"$pid\" ] && pgrep -P \"$pid\" -x herdr >/dev/null 2>&1; then " +
      "h=$(herdr api snapshot 2>/dev/null || true); fi; " +
      "case $h in '{'*) ;; *) h=null;; esac; " +
      "printf '{\"clients\":%s,\"monitors\":%s,\"active\":%s,\"herdr\":%s}' \"$c\" \"$m\" \"$a\" \"$h\""]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.evaluate(text)
    }
  }

  // Dispatch through `hyprctl eval` rather than Hyprland.dispatch(): this
  // Hyprland routes dispatches through the Lua config layer, which rejects
  // classic dispatcher strings. commandsToLua() renders the Lua script.
  Process {
    id: dispatcher
  }

  // The user's hand-set player size is remembered across window and shell
  // restarts in $XDG_STATE_HOME/youtube-floater/state.json.
  Process {
    id: stateLoader
    running: true
    command: ["bash", "-c",
      'cat "${XDG_STATE_HOME:-$HOME/.local/state}/youtube-floater/state.json" 2>/dev/null || true']
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.loadPersisted(text)
    }
  }

  Process {
    id: statePersister
    onExited: (code, status) => root.flushWrite()
  }

  function loadPersisted(text) {
    var size = null
    try {
      var s = JSON.parse(text).userSize
      if (Array.isArray(s) && s.length === 2 && Number(s[0]) > 0 && Number(s[1]) > 0)
        size = [Number(s[0]), Number(s[1])]
    } catch (e) {}
    savedSize = size
    if (size) floaterState = { userSize: size }
    stateLoaded = true
    debounce.restart()
  }

  function persistUserSize(size) {
    if (JSON.stringify(size) === JSON.stringify(savedSize)) return
    savedSize = size
    pendingWrite = JSON.stringify({ userSize: size })
    flushWrite()
  }

  function flushWrite() {
    if (pendingWrite === "" || statePersister.running) return
    statePersister.command = ["bash", "-c",
      'dir="${XDG_STATE_HOME:-$HOME/.local/state}/youtube-floater"; mkdir -p "$dir" && printf %s "$1" > "$dir/state.json"',
      "youtube-floater", pendingWrite]
    pendingWrite = ""
    statePersister.running = true
  }

  function evaluate(json) {
    var snap = null
    try {
      snap = JSON.parse(json)
    } catch (e) {
      console.warn("youtube-floater: could not parse hyprctl snapshot: " + e)
      return
    }

    root.herdrActive = !!snap.herdr

    var result = Logic.decide(root.floaterState, snap, root.config)
    root.floaterState = result.state
    root.floaterFocused = !!(snap.active && snap.active.address === result.state.address)
    persistUserSize(result.state.userSize || null)
    if (result.commands.length === 0) return

    var script = Logic.commandsToLua(result.commands)
    if (script === "") return
    if (dispatcher.running) {
      // A dispatch is still in flight; re-evaluate once it lands.
      debounce.restart()
      return
    }
    dispatcher.command = ["hyprctl", "eval", script]
    dispatcher.running = true
  }
}
