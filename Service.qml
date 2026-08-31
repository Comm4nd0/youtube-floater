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
      if (probe.running) restart()
      else probe.running = true
    }
  }

  onConfigChanged: debounce.restart()
  Component.onCompleted: debounce.restart()

  Process {
    id: probe
    command: ["bash", "-c",
      "c=$(hyprctl -j clients); m=$(hyprctl -j monitors); a=$(hyprctl -j activewindow); " +
      "case $a in '{'*) ;; *) a=null;; esac; " +
      "printf '{\"clients\":%s,\"monitors\":%s,\"active\":%s}' \"$c\" \"$m\" \"$a\""]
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

  function evaluate(json) {
    var snap = null
    try {
      snap = JSON.parse(json)
    } catch (e) {
      console.warn("youtube-floater: could not parse hyprctl snapshot: " + e)
      return
    }

    var result = Logic.decide(root.floaterState, snap, root.config)
    root.floaterState = result.state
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
