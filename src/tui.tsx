/**
 * @jsxImportSource @opentui/solid
 */
import { Plugin } from "@opencode/plugin/tui"
import { createSignal, For, Show } from "solid-js"
import { execFile } from "node:child_process"

const USAGE_URL = "https://opencode.ai/zen/go/v1/usage"
const POLL_MS = 60_000
const STALE_MS = 150_000 // no successful fetch for this long => grey dots
const CREDENTIAL_TTL_MS = 30_000

const SECTIONS = [
  { key: "rolling", label: "5-hour" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
] as const

type SectionKey = (typeof SECTIONS)[number]["key"]
type Meter = { status: string; percent: number; resetsAt: string }
type Usage = Record<SectionKey, Meter>
type Credentials = { token: string; org: string }
type Snapshot = { usage: Usage; at: number }

// ---------------------------------------------------------------------------
// Credentials: shell out to `opencode auth export`, cache briefly, refresh on
// 401 by invalidating the cache.
// ---------------------------------------------------------------------------

let credentialCache: { cred: Credentials; at: number } | null = null

function readCredentials(): Promise<Credentials> {
  if (credentialCache && Date.now() - credentialCache.at < CREDENTIAL_TTL_MS) {
    return Promise.resolve(credentialCache.cred)
  }
  return new Promise((resolve, reject) => {
    execFile("opencode", ["auth", "export"], { encoding: "utf8", timeout: 10_000 }, (error, stdout) => {
      if (error) return reject(error)
      try {
        const entries = JSON.parse(stdout) as Array<{
          integrationID?: string
          value?: { access?: string; metadata?: { orgID?: string } }
        }>
        const entry = entries.find((candidate) => candidate.integrationID === "opencode")
        const access = entry?.value?.access
        const orgID = entry?.value?.metadata?.orgID
        if (!access || !orgID) throw new Error("no opencode integration credential found")
        const cred = { token: access, org: orgID }
        credentialCache = { cred, at: Date.now() }
        resolve(cred)
      } catch (cause) {
        reject(cause instanceof Error ? cause : new Error(String(cause)))
      }
    })
  })
}

function invalidateCredentials() {
  credentialCache = null
}

// ---------------------------------------------------------------------------
// Usage endpoint
// ---------------------------------------------------------------------------

async function fetchUsage(): Promise<Usage> {
  let cred = await readCredentials()
  let response = await fetch(USAGE_URL, {
    headers: { Authorization: `Bearer ${cred.token}`, "x-opencode-org-id": cred.org },
    signal: AbortSignal.timeout(10_000),
  })
  if (response.status === 401) {
    // Token was rotated/expired server-side: force a fresh export, retry once.
    invalidateCredentials()
    cred = await readCredentials()
    response = await fetch(USAGE_URL, {
      headers: { Authorization: `Bearer ${cred.token}`, "x-opencode-org-id": cred.org },
      signal: AbortSignal.timeout(10_000),
    })
  }
  if (!response.ok) throw new Error(`usage endpoint returned HTTP ${response.status}`)
  const body = (await response.json()) as { usage?: Usage }
  if (!body.usage) throw new Error("usage endpoint response missing `usage`")
  return body.usage
}

// ---------------------------------------------------------------------------
// Presentation helpers
// ---------------------------------------------------------------------------

/** Fuzzy countdown: Xm (rounded up) below an hour, Xh below 72h, else Xd. */
function fuzzyCountdown(resetsAt: string, now: number): string {
  const ms = new Date(resetsAt).getTime() - now
  if (ms <= 0) return "now"
  const minutes = Math.ceil(ms / 60_000)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(ms / 3_600_000)
  if (hours < 72) return `${hours}h`
  return `${Math.round(ms / 86_400_000)}d`
}

function UsagePanel(props: {
  context: Plugin.Context
  snapshot: () => Snapshot | null
  now: () => number
}) {
  const theme = props.context.theme

  return (
    <box>
      <text fg={theme.text.base}>
        <b>Opencode Go - Usage</b>
      </text>
      <Show
        when={props.snapshot()}
        fallback={<text fg={theme.text.muted}>usage unavailable</text>}
      >
        {(snapshot) => (
          <For each={SECTIONS}>
            {(section) => {
              const meter = () => snapshot().usage[section.key]
              const stale = () => props.now() - snapshot().at > STALE_MS
              return (
                <box flexDirection="row" gap={1}>
                  <text
                    flexShrink={0}
                    style={{ fg: stale() ? theme.text.muted : theme.text.feedback.success.base }}
                  >
                    •
                  </text>
                  <text fg={theme.text.base} wrapMode="none" truncate flexShrink={1} minWidth={0}>
                    {section.label}
                  </text>
                  <text flexShrink={0} wrapMode="none" fg={theme.text.muted}>
                    ({fuzzyCountdown(meter().resetsAt, props.now())})
                  </text>
                  <box flexGrow={1} />
                  <text flexShrink={0} wrapMode="none" fg={theme.text.muted}>
                    {meter().percent}%
                  </text>
                </box>
              )
            }}
          </For>
        )}
      </Show>
    </box>
  )
}

export default Plugin.define({
  id: "opencode.usage.tui",
  setup(context) {
    const [snapshot, setSnapshot] = createSignal<Snapshot | null>(null)
    const [now, setNow] = createSignal(Date.now())

    let inFlight = false
    const poll = async () => {
      if (inFlight) return
      inFlight = true
      try {
        const usage = await fetchUsage()
        setSnapshot({ usage, at: Date.now() })
      } catch {
        // Keep last-known-good data; staleness is derived from snapshot age,
        // which turns the status dots grey once data is too old.
      } finally {
        inFlight = false
        setNow(Date.now())
      }
    }

    void poll()
    const timer = setInterval(poll, POLL_MS)

    const slot = context.ui.slot({
      append: "sidebar.content",
      render: () => <UsagePanel context={context} snapshot={snapshot} now={now} />,
    })

    return () => {
      clearInterval(timer)
      slot?.()
    }
  },
})
