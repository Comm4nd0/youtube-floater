import { afterEach, test } from "node:test"
import assert from "node:assert/strict"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"

const SCRIPT = fileURLToPath(new URL("../scripts/resize-active.sh", import.meta.url))
const temporaryDirectories = []

afterEach(() => {
  while (temporaryDirectories.length > 0)
    rmSync(temporaryDirectories.pop(), { recursive: true, force: true })
})

function invoke(direction, activeWindow, pluginConfig) {
  const directory = mkdtempSync(join(tmpdir(), "youtube-floater-resize-"))
  temporaryDirectories.push(directory)
  const output = join(directory, "hyprctl-eval.txt")
  const fakeHyprctl = join(directory, "hyprctl")
  const configHome = join(directory, "config")
  if (pluginConfig) {
    mkdirSync(join(configHome, "omarchy"), { recursive: true })
    writeFileSync(join(configHome, "omarchy", "shell.json"), JSON.stringify({
      plugins: [{ id: "io.github.comm4nd0.youtube-floater", ...pluginConfig }],
    }))
  }
  writeFileSync(fakeHyprctl, `#!/usr/bin/env bash
set -euo pipefail
if [[ \"\${1:-}\" == -j && \"\${2:-}\" == activewindow ]]; then
  printf '%s' \"$ACTIVE_WINDOW_JSON\"
elif [[ \"\${1:-}\" == eval ]]; then
  printf '%s' \"\${2:-}\" >\"$HYPRCTL_EVAL_OUTPUT\"
else
  exit 2
fi
`)
  chmodSync(fakeHyprctl, 0o755)

  const result = spawnSync(SCRIPT, [direction], {
    encoding: "utf8",
    env: {
      ...process.env,
      ACTIVE_WINDOW_JSON: JSON.stringify(activeWindow),
      HYPRCTL_EVAL_OUTPUT: output,
      PATH: `${directory}:${process.env.PATH}`,
      XDG_CONFIG_HOME: configHome,
    },
  })
  assert.equal(result.status, 0, result.stderr)
  return readFileSync(output, "utf8")
}

test("resizes a default Picture-in-Picture window in exact 16:9 steps", () => {
  const active = {
    address: "0xabc", class: "zen", title: "Picture-in-Picture",
    floating: true, size: [780, 439],
  }
  assert.match(invoke("larger", active), /x = 800, y = 450/)
  assert.match(invoke("smaller", active), /x = 768, y = 432/)
})

test("retains Omarchy's stock resize for an ordinary window", () => {
  const active = {
    address: "0xdef", class: "foot", title: "Terminal",
    floating: false, size: [1200, 800],
  }
  assert.match(invoke("smaller", active), /x = -100, y = 0, relative = true/)
  assert.match(invoke("larger", active), /x = 100, y = 0, relative = true/)
})

test("uses custom matchers and aspect ratios", () => {
  const active = {
    address: "0x123", class: "mpv", title: "Player",
    floating: true, size: [500, 375],
  }
  const config = { matchers: [{ class: "^mpv$" }], size: [400, 300] }
  assert.match(invoke("larger", active, config), /x = 512, y = 384/)
})
