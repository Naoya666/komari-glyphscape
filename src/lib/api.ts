import { useEffect, useState } from "react"

import { readNodesSnapshot, recordNodesSnapshot } from "./admin.ts"
import { whenStill } from "./still.ts"
import {
  type DayTraffic, type KLive, type KLoadHistory, type KNode, type KPingHistory,
  computeDayTraffic, localDayStart, toNodes, toMetricsHistory, toPingHistory, uuidOf, idOf,
} from "./komari.ts"

export type Metrics = {
  uptime: number
  cpu: number
  load: [number, number, number]
  mem_total: number
  mem_used: number
  swap_total: number
  swap_used: number
  disk_total: number
  disk_used: number
  net_rx: number
  net_tx: number
  total_rx: number
  total_tx: number
  month_rx: number
  month_tx: number
  tcp: number
  udp: number
  procs: number
}

export type Node = {
  id: number
  name: string
  sort: number
  public: boolean
  online: boolean
  /** ISO 3166-1 alpha-2, or empty when the hub could not locate the address. */
  country: string
  /** Set by the operator; empty is ungrouped. Absent from a hub predating groups. */
  group?: string
  /** Operator tags, parsed from Komari's semicolon-separated `tags` field. */
  tags?: string[]
  /** One line the operator wrote for visitors, plain text; empty for none. Absent on older hubs. */
  public_remark?: string
  last_seen: number
  /** Seconds since `last_seen` on the hub's clock, null for a node never seen. Absent on older hubs. */
  last_seen_ago?: number | null
  metrics: Metrics | null
  os: string
  kernel: string
  arch: string
  virt: string
  cpu_name: string
  cpu_cores: number
  mem_total: number
  swap_total: number
  disk_total: number
  agent_version: string
  price: number
  currency: string
  billing_cycle: string
  expires_at: string | null
  /**
   * Days until `expires_at` on the hub's calendar, negative once past, null
   * without a date. Absent on older hubs.
   */
  expires_in?: number | null
  traffic_limit: number
  traffic_mode: string
  traffic_reset_day: number
  total_rx: number
  total_tx: number
  month_rx: number
  month_tx: number
  /** This period's usage as the plan meters it (`traffic_mode`). Absent on older hubs. */
  month_used?: number
  month_start: string
  day_rx: number
  day_tx: number
  /** Panel only. */
  hostname?: string
  ip?: string
  remark?: string
}

/** Every group in use, in the order of the first node carrying it: the operator's node order decides the tab order. */
export function groupsOf(nodes: Pick<Node, "group">[]): string[] {
  return [...new Set(nodes.map((n) => n.group ?? "").filter(Boolean))]
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * Every error the hub answers is one line of plain text written for the reader.
 * Anything else came from something in front of it -- a proxy's error page, a
 * CDN's challenge, an empty 502 -- and is described by its status instead.
 */
async function failure(res: Response): Promise<ApiError> {
  const text = res.headers.get("content-type")?.startsWith("text/plain") ? (await res.text()).trim() : ""
  return new ApiError(
    res.status,
    text || (res.status >= 500 ? `服务暂时无法访问（HTTP ${res.status}），稍后再试` : `请求被拦截（HTTP ${res.status}），稍后再试`),
  )
}

/**
 * How long one attempt may go unanswered. A connection that died without
 * closing, as when a NAT on a phone's path forgets it, holds a request sent over
 * it until TCP gives up: still pending after 300 s in Chrome over HTTP/1.1,
 * which nginx serves unless configured for HTTP/2. Over HTTP/2 Chrome replaces
 * the dead connection after 10 s itself, but only for a request sent once the
 * connection has been idle 10 s; one sent sooner hangs as over HTTP/1.1.
 * Healthy, the slowest request here, a node's history, answers within 3 s on 4G.
 */
const TIMEOUT = 20_000

/**
 * Further attempts after a timeout. The aborted connection is closed, but the
 * next attempt takes the next idle one, which may be dead as well: Chrome keeps
 * up to six per host, and with four dead the fifth attempt was the first to
 * succeed. Every request here is a GET, so repeating one is safe.
 */
const RETRIES = 6

/**
 * Komari wraps most responses in `{ status, message, data }`. This peels that
 * envelope so the rest of the theme sees the payload directly. Endpoints such
 * as `/api/me` answer with a bare object and pass through unchanged.
 */
export async function api<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`/api${path}`, { signal: AbortSignal.timeout(TIMEOUT) })
      if (!res.ok) throw await failure(res)
      if (res.status === 204) return undefined as T
      // A 200 carrying HTML is a proxy's page, not the server's JSON.
      const json = await res.json().catch((e) => {
        throw e instanceof SyntaxError ? new ApiError(res.status, "收到的不是状态数据，稍后再试") : e
      })
      if (json && typeof json === "object" && "status" in json && "data" in json) {
        if (json.status === "error") throw new ApiError(res.status, json.message || "请求失败")
        return json.data as T
      }
      return json as T
    } catch (e) {
      if (e instanceof ApiError) throw e
      // Anything else failed on the network, the body's read included, where
      // the timeout also applies. Chrome names a timeout before the response
      // TimeoutError and one during the body's read AbortError; nothing else
      // here aborts a request.
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")
      if (!timedOut || attempt === RETRIES) {
        throw new ApiError(0, "网络连接失败，稍后再试")
      }
    }
  }
}

/**
 * Translate a theme-style history path (`/nodes/{id}/metrics?series=...`) into
 * the Komari endpoint that carries the same data, and back. The theme keeps
 * calling `history()` with its own paths; only this layer knows the difference.
 */
function komariHistoryPath(path: string): { url: string; series: "ping" | "metrics" | "raw" } {
  const match = path.match(/^\/nodes\/(\d+)\/metrics\?(.*)$/)
  if (!match) return { url: path, series: "raw" }
  const id = Number(match[1])
  const uuid = uuidOf(id)
  if (!uuid) return { url: "", series: "metrics" }
  const params = new URLSearchParams(match[2])
  const series = params.get("series") === "ping" ? "ping" : "metrics"
  const hours = params.get("hours") || "1"
  return {
    url: series === "ping"
      ? `/records/ping?uuid=${encodeURIComponent(uuid)}&hours=${hours}`
      : `/records/load?uuid=${encodeURIComponent(uuid)}&hours=${hours}`,
    series,
  }
}

/**
 * Throughput, one entry per push, of every node that was reporting in it. Kept
 * by node rather than summed: the summary follows whatever the list is narrowed
 * to -- a group, a country, a search -- and draws the line of exactly those
 * nodes, which a sum taken at arrival could not be split back into. Held beside
 * the stream that feeds it rather than in the tile that draws it: the summary
 * unmounts while a node page is open, so a buffer held there would restart
 * empty on every return.
 *
 * Ten minutes, on a time axis: each entry carries when it was taken. Live pushes
 * come every two seconds; what came before the page opened, or while it was
 * hidden, is filled from the hub's history in its minute buckets (`backfill`),
 * so the line is whole from the first paint and after a return, rather than a
 * sliver growing from the right edge.
 */
export const SPEED_WINDOW = 10 * 60_000
type Speeds = Map<number, { rx: number; tx: number }>
export const speedHistory: { at: number; speeds: Speeds }[] = []

function trimSpeeds(now: number) {
  while (speedHistory.length && speedHistory[0].at < now - SPEED_WINDOW) speedHistory.shift()
}

export function sample(nodes: Node[], at = Date.now()) {
  const speeds: Speeds = new Map()
  for (const n of nodes) {
    if (n.online && n.metrics) speeds.set(n.id, { rx: n.metrics.net_rx, tx: n.metrics.net_tx })
  }
  speedHistory.push({ at, speeds })
  trimSpeeds(at)
}

/** The throughput line of the nodes `ids`: their sum in each entry kept, with its time. */
export function throughput(ids: Iterable<number>): { at: number; rx: number; tx: number }[] {
  const wanted = [...ids]
  return speedHistory.map(({ at, speeds }) => {
    const total = { at, rx: 0, tx: 0 }
    for (const id of wanted) {
      const speed = speeds.get(id)
      if (speed) {
        total.rx += speed.rx
        total.tx += speed.tx
      }
    }
    return total
  })
}

/**
 * A history query (`/nodes/{id}/metrics`), queued. The hub answers a fifth
 * concurrent one with 503 rather than queueing it, and this page asks for
 * several at once -- the throughput fill, the cards' latency, a node page --
 * so they wait here instead, two at a time, and a 503 is tried again shortly,
 * three times at most.
 */
const HISTORY_AT_ONCE = 2
const historyQueue: (() => void)[] = []
let historyRunning = 0
function historyPump() {
  while (historyRunning < HISTORY_AT_ONCE && historyQueue.length) {
    historyRunning++
    historyQueue.shift()!()
  }
}
export function history<T>(path: string, priority = false, attempt = 0): Promise<T> {
  const route = komariHistoryPath(path)
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      // An id with no known UUID (node removed between renders): resolve empty
      // rather than fetch a bogus endpoint.
      if (route.url === "" && route.series !== "raw") {
        resolve((route.series === "ping" ? { ping: [], probes: {}, loss: {} } : { metrics: [], step: 60 }) as T)
        historyRunning--
        historyPump()
        return
      }
      if (route.series === "raw") {
        api<T>(route.url)
          .then(resolve, (e: unknown) => {
            if (e instanceof ApiError && e.status === 503 && attempt < 3) {
              setTimeout(() => history<T>(path, priority, attempt + 1).then(resolve, reject), 1500 * (attempt + 1))
            } else reject(e)
          })
          .finally(() => { historyRunning--; historyPump() })
      } else if (route.series === "ping") {
        api<KPingHistory>(route.url)
          .then((raw) => resolve(toPingHistory(raw) as T), (e: unknown) => {
            if (e instanceof ApiError && e.status === 503 && attempt < 3) {
              setTimeout(() => history<T>(path, priority, attempt + 1).then(resolve, reject), 1500 * (attempt + 1))
            } else reject(e)
          })
          .finally(() => { historyRunning--; historyPump() })
      } else {
        api<KLoadHistory>(route.url)
          .then((raw) => resolve(toMetricsHistory(raw) as T), (e: unknown) => {
            if (e instanceof ApiError && e.status === 503 && attempt < 3) {
              setTimeout(() => history<T>(path, priority, attempt + 1).then(resolve, reject), 1500 * (attempt + 1))
            } else reject(e)
          })
          .finally(() => { historyRunning--; historyPump() })
      }
    }
    // Foreground detail-page queries cut ahead of background backfill / card ping queues.
    if (priority) historyQueue.unshift(run)
    else historyQueue.push(run)
    historyPump()
  })
}

// Past this many reporting nodes the fill is skipped: one request each, and a
// sum missing some of them would draw a dip that never happened.
const BACKFILL_MAX = 48

// Cached daily traffic baselines keyed by node UUID, kept across route changes
// and refreshed once per local calendar day (or on tab resume).
const dayTrafficCache = new Map<string, DayTraffic>()
const dayTrafficPending = new Set<string>()

async function loadDayTraffic(uuids: string[], onUpdated: () => void, force = false) {
  if (!uuids.length || uuids.length > BACKFILL_MAX) return
  const now = Date.now()
  const dayStart = localDayStart(now)
  const wanted = uuids.filter((uuid) => {
    const key = `${dayStart}:${uuid}`
    if (dayTrafficPending.has(key)) return false
    if (force) return true
    const cached = dayTrafficCache.get(uuid)
    return !cached || cached.dayStart !== dayStart
  })
  if (!wanted.length) return

  const hours = Math.min(25, Math.max(1, Math.ceil((now - dayStart) / 3_600_000) + 1))
  for (const uuid of wanted) dayTrafficPending.add(`${dayStart}:${uuid}`)

  let updated = false
  try {
    const results = await Promise.allSettled(
      wanted.map((uuid) =>
        history<KLoadHistory>(`/records/load?uuid=${encodeURIComponent(uuid)}&hours=${hours}`)
          .then((raw) => ({ uuid, day: computeDayTraffic(raw?.records ?? [], dayStart) })),
      ),
    )
    for (const r of results) {
      if (r.status === "fulfilled") {
        dayTrafficCache.set(r.value.uuid, r.value.day)
        updated = true
      }
    }
  } finally {
    for (const uuid of wanted) dayTrafficPending.delete(`${dayStart}:${uuid}`)
  }
  if (updated) onUpdated()
}

/**
 * Fills the line between `from` and `to` (ms) from the hub's minute buckets of
 * every node in `ids`, each placed at its bucket's middle, wherever no entry
 * already lies within half a minute of it: the start of the window and any
 * gap, whatever else the line holds. All or nothing: if
 * any node's history fails, nothing is added, for the same reason. A hub without
 * the history, or one that keeps it from anonymous visitors, simply adds none.
 */
export async function backfill(ids: number[], from: number, to: number) {
  if (!ids.length || ids.length > BACKFILL_MAX || to - from < 60_000) return
  type Bucket = { ts: number; net_rx: number; net_tx: number }
  const hours = Math.min(24, Math.max(1, Math.ceil((Date.now() - from) / 3_600_000)))
  const minutes = Math.ceil((Date.now() - from) / 60_000) + 2
  const answers: { id: number; metrics: Bucket[]; step: number }[] = []
  try {
    // Queued with every other history query (`history`).
    {
      const got = await Promise.all(ids.map((id) =>
        history<{ metrics?: Bucket[]; step?: number }>(`/nodes/${id}/metrics?hours=${hours}&points=${Math.min(1440, hours * 60)}&series=metrics`)
          .then((h) => ({ id, metrics: (h?.metrics ?? []).slice(-minutes), step: h?.step ?? 60 }))))
      answers.push(...got)
    }
  } catch {
    return
  }
  const filled = new Map<number, Speeds>()
  for (const { id, metrics, step } of answers) {
    for (const b of metrics) {
      const at = b.ts * 1000 + (step * 1000) / 2
      if (at < from || at >= to) continue
      if (speedHistory.some((e) => Math.abs(e.at - at) < 30_000)) continue
      let speeds = filled.get(at)
      if (!speeds) filled.set(at, (speeds = new Map()))
      speeds.set(id, { rx: b.net_rx, tx: b.net_tx })
    }
  }
  if (!filled.size) return
  for (const [at, speeds] of filled) speedHistory.push({ at, speeds })
  speedHistory.sort((a, b) => a.at - b.at)
  trimSpeeds(Date.now())
}

/** A malformed report must not remove every other node from the page. */
export function safeNodes(nodes: Node[]): Node[] {
  const number = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0
  const fields = ["uptime", "cpu", "mem_total", "mem_used", "swap_total", "swap_used", "disk_total", "disk_used",
    "net_rx", "net_tx", "total_rx", "total_tx", "month_rx", "month_tx", "tcp", "udp", "procs"] as const
  return nodes.map((node) => {
    const m = node.metrics
    return !m || (fields.every((key) => number(m[key])) && Array.isArray(m.load) && m.load.length === 3 && m.load.every(number))
      ? node : { ...node, metrics: null }
  })
}

/**
 * Whether two reports of a node say the same thing: every field equal, the
 * metrics and their load averages compared field by field. Two levels deep is
 * all a node has.
 */
function same(a: unknown, b: unknown, depth = 2): boolean {
  if (Object.is(a, b)) return true
  if (!depth || typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], depth - 1))
}

/**
 * The nodes of `next`, each replaced by its object in `previous` when nothing
 * in it changed. Every push parses into all-new objects, so without this no
 * card could tell by identity that its node is as it was, and every card on
 * the page would draw again every two seconds -- an offline one included.
 */
export function reuseNodes(previous: Map<number, Node>, next: Node[]): Node[] {
  return next.map((node) => {
    const old = previous.get(node.id)
    return old && same(old, node) ? old : node
  })
}

/**
 * Live node list. Komari splits this across two sources: `/api/nodes` carries
 * the static machine info (name, specs, price), and the `/api/clients` WebSocket
 * pushes live stats keyed by UUID every two seconds. The two are merged here
 * into the single `Node[]` the rest of the theme expects. Polling is the
 * fallback when the socket cannot be held open.
 */
export function useNodes() {
  const [nodes, setNodes] = useState<Node[] | null>(() => {
    const cached = readNodesSnapshot<Node>()
    if (!cached) return null
    const safe = safeNodes(cached)
    if (speedHistory.length === 0) sample(safe)
    return safe
  })
  const [error, setError] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    let socket: WebSocket | null = null
    let poll: ReturnType<typeof setInterval> | null = null
    let retry: ReturnType<typeof setTimeout> | null = null
    let silent: ReturnType<typeof setTimeout> | null = null
    let heartbeat: ReturnType<typeof setInterval> | null = null

    // Static node info from /api/nodes, and the last live frame. Komari's WS
    // frame has only stats + online list, so the static part is retained and
    // re-merged on every push.
    let staticList: KNode[] = []
    let live: KLive | null = null
    let gap = true
    let previous = new Map<number, Node>()

    let epoch = 0
    const merge = () => {
      const now = Date.now()
      const list = toNodes(staticList, live, now, dayTrafficCache)
      const safe = reuseNodes(previous, safeNodes(list))
      previous = new Map(safe.map((n) => [n.id, n]))
      const started = epoch
      const visibleUuids = staticList.filter((n) => !n.hidden).map((n) => n.uuid)
      if (gap) {
        void backfill(safe.filter((n) => n.online && n.metrics).map((n) => n.id), now - SPEED_WINDOW, now)
        void loadDayTraffic(visibleUuids, () => {
          if (started === epoch) merge()
        }, true)
      } else {
        void loadDayTraffic(visibleUuids, () => {
          if (started === epoch) merge()
        })
      }
      gap = false
      sample(safe, now)
      whenStill("nodes", () => {
        setNodes(safe)
        record(safe)
        setError(null)
        setClosed(false)
      })
    }

    // Session snapshot for handoffs; written on the first push and on page exit.
    let saved = false
    const record = (list: Node[]) => {
      if (saved) return
      saved = true
      recordNodesSnapshot(list)
    }
    const save = () => {
      if (previous.size) recordNodesSnapshot([...previous.values()])
    }

    // Fetch static info. Resolves once; live updates come from the socket.
    const fetchStatic = () => {
      const started = epoch
      return api<KNode[]>("/nodes")
        .then((list) => {
          if (started !== epoch) return
          staticList = Array.isArray(list) ? list : []
          merge()
        })
        .catch((e: Error) => {
          if (started !== epoch) return
          if (e instanceof ApiError && e.status === 0 && socket?.readyState === WebSocket.OPEN) return
          setError(e.message)
          if (e instanceof ApiError && e.status === 401) setClosed(true)
        })
    }

    // Poll fallback: refetch stats from /api/recent for each node when the
    // socket is unavailable. Uses the theme's history queue via plain api().
    const pollOnce = () => {
      fetchStatic()
      if (!staticList.length) return
      Promise.all(staticList.map((n) =>
        api<{ records?: unknown[] }>(`/recent/${encodeURIComponent(n.uuid)}`).catch(() => ({ records: [] })),
      )).then((responses) => {
        const data: Record<string, import("./komari.ts").KStats> = {}
        const online: string[] = []
        staticList.forEach((n, i) => {
          const recs = responses[i]?.records
          if (!recs?.length) return
          const r = recs[0] as Record<string, number | string>
          data[n.uuid] = {
            cpu: { usage: Number(r.cpu) || 0 },
            ram: { total: Number(r.ram_total) || 0, used: Number(r.ram) || 0 },
            swap: { total: Number(r.swap_total) || 0, used: Number(r.swap) || 0 },
            disk: { total: Number(r.disk_total) || 0, used: Number(r.disk) || 0 },
            network: {
              up: Number(r.net_out) || 0, down: Number(r.net_in) || 0,
              totalUp: Number(r.net_total_up) || 0, totalDown: Number(r.net_total_down) || 0,
            },
            load: { load1: Number(r.load) || 0, load5: Number(r.load5) || 0, load15: Number(r.load15) || 0 },
            connections: { tcp: Number(r.connections) || 0, udp: Number(r.connections_udp) || 0 },
            process: Number(r.process) || 0,
            uptime: 0,
            updated_at: String(r.time ?? ""),
          }
          online.push(n.uuid)
        })
        live = { status: "success", data: { online, data } }
        merge()
      })
    }

    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/clients`
    const connect = () => {
      let opened: WebSocket
      try {
        opened = new WebSocket(url)
      } catch {
        poll ??= setInterval(pollOnce, 5000)
        return
      }
      socket = opened
      const watch = () => {
        if (silent) clearTimeout(silent)
        silent = setTimeout(() => {
          setError("实时数据中断，正在重新连接")
          resume()
        }, 10_000)
      }
      watch()
      opened.onopen = () => {
        // Komari expects a request to start the stream, repeated as a heartbeat.
        opened.send("get")
        heartbeat = setInterval(() => {
          if (opened.readyState === WebSocket.OPEN) opened.send("get")
        }, 2000)
      }
      opened.onmessage = (event) => {
        try {
          const frame = JSON.parse(typeof event.data === "string" ? event.data : "") as KLive
          if (opened.readyState !== WebSocket.OPEN) return
          if (frame?.status === "success" && frame.data?.online && frame.data?.data) {
            live = frame
            watch()
            // Static info may still be in flight; merge once it is known.
            if (staticList.length) merge()
            if (poll) { clearInterval(poll); poll = null }
          }
        } catch (e) {
          console.warn("live frame dropped:", e)
        }
      }
      opened.onerror = () => opened.close()
      opened.onclose = () => {
        if (silent) clearTimeout(silent)
        if (heartbeat) { clearInterval(heartbeat); heartbeat = null }
        poll ??= setInterval(pollOnce, 5000)
        retry = setTimeout(connect, 5000)
      }
    }

    const pause = () => {
      save()
      epoch++
      if (socket) {
        socket.onclose = null
        socket.close()
        socket = null
      }
      if (poll) clearInterval(poll)
      if (retry) clearTimeout(retry)
      if (silent) clearTimeout(silent)
      if (heartbeat) clearInterval(heartbeat)
      poll = retry = silent = heartbeat = null
    }
    const resume = () => {
      pause()
      gap = true
      fetchStatic()
      connect()
    }
    const visibility = () => (document.hidden ? pause() : resume())
    document.addEventListener("visibilitychange", visibility)
    addEventListener("pagehide", save)
    resume()

    return () => {
      document.removeEventListener("visibilitychange", visibility)
      removeEventListener("pagehide", save)
      pause()
    }
  }, [])

  return { nodes, error, closed }
}

/** Expose the UUID lookup so the router can resolve Komari node ids. */
export const resolveNodeUuid = uuidOf
export const nodeIdFor = idOf
