import { Plugin } from "@opencode/plugin"

// Server part: nothing to do. This export exists so the package has a server
// part for the loader; all logic lives in the TUI part (./tui).
export default Plugin.define({
  id: "opencode.usage",
  setup() {},
})
