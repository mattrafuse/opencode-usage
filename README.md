# opencode-usage

OpenCode TUI plugin that renders your OpenCode Go plan usage limits — 5-hour
window, weekly, and monthly — as a section in the session sidebar, below MCP
and Todo.

```
Opencode Go - Usage
• 5-hour    (3h)        19%
• Weekly    (7h)        21%
• Monthly   (31d)       10%
```

## How it works

- Polls `GET https://opencode.ai/zen/go/v1/usage` every 60 seconds. The
  endpoint returns one meter per limit (`rolling`, `weekly`, `monthly`), each
  with `status`, `percent`, and an absolute `resetsAt` timestamp.
- Authentication shells out to `opencode auth export`, picks the credential
  for the `opencode` integration, and sends its `access` token as a Bearer
  plus the `orgID` in an `x-opencode-org-id` header. The credential is cached
  for 30 seconds; a 401 invalidates the cache and retries once (the CLI keeps
  the OAuth token refreshed).
- Rendering is a Solid JSX component contributed to the `sidebar.content`
  slot via `append`, so it lands after the built-in Context / Limit / MCP /
  Todo sections and leaves every built-in intact.
- Status dot: green while data is fresh, grey once data is older than 2.5
  poll intervals (150s) — e.g. when the endpoint is unreachable.
- Countdowns are fuzzy: `15m` (rounded up) under an hour, `1h`-`71h`
  (rounded to the nearest hour), then days. Expired windows show `now`.
- On fetch failure the last-known-good data stays visible (grey dots); with
  no data at all the section shows one muted `usage unavailable` line.

## Layout

```
package.json          name + exports: "." (server stub) and "./tui"
src/index.ts          server part (no-op, required for automatic loading)
src/tui.tsx           the whole TUI plugin: polling, auth, rendering
```

## Install (symlink)

```sh
ln -sfn ~/repos/opencode-usage ~/.config/opencode/plugins/opencode-usage
```

OpenCode discovers the directory under `~/.config/opencode/plugins/` and
loads both entrypoints from `package.json` exports. Restart the TUI (or
`touch src/tui.tsx` and restart the service) after changes.

## Install (from GitHub)

Add the plugin to your `opencode.jsonc`:

```jsonc
{
  "plugins": ["github:mattrafuse/opencode-usage"]
}
```

## License

MIT — see [LICENSE](./LICENSE).
