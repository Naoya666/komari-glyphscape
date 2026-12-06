/**
 * Komari -> Glyphscape data adapter.
 *
 * The theme's own types (Node / Metrics / History / PingData) are defined against
 * Monitor's hub API. Komari serves the same ideas from different endpoints and
 * uses a UUID where the theme expects a numeric id. Everything in this file
 * exists to translate one into the other so the rest of the theme — scenes,
 * globe, cards, charts — runs unchanged.
 */
import type { Node, Metrics } from "./api.ts"

// ---------------------------------------------------------------------------
// Komari wire types (subset of what the theme consumes)
// ---------------------------------------------------------------------------

export type KNode = {
  uuid: string
  name: string
  cpu_name?: string
  virtualization?: string
  arch?: string
  cpu_cores?: number
  cpu_physical_cores?: number
  os?: string
  kernel_version?: string
  gpu_name?: string
  region?: string
  public_remark?: string
  mem_total?: number
  swap_total?: number
  disk_total?: number
  weight?: number
  price?: number
  billing_cycle?: number
  auto_renewal?: boolean
  currency?: string
  expired_at?: string | null
  group?: string
  tags?: string
  hidden?: boolean
  traffic_limit?: number
  traffic_limit_type?: "sum" | "max" | "min" | "up" | "down"
  created_at?: string
  updated_at?: string
}

export type KStats = {
  cpu?: { name?: string; cores?: number; arch?: number | string; usage?: number }
  ram?: { total?: number; used?: number }
  swap?: { total?: number; used?: number }
  disk?: { total?: number; used?: number }
  network?: { up?: number; down?: number; totalUp?: number; totalDown?: number }
  load?: { load1?: number; load5?: number; load15?: number }
  connections?: { tcp?: number; udp?: number }
  uptime?: number
  process?: number
  message?: string
  updated_at?: string
}

export type KLive = {
  status: "success"
  message?: string
  data: {
    online: string[]
    data: Record<string, KStats>
  }
}

export type KRecord = {
  client?: string
  time: string
  cpu?: number
  gpu?: number
  ram?: number
  ram_total?: number
  swap?: number
  swap_total?: number
  load?: number
  load5?: number
  load15?: number
  temp?: number
  disk?: number
  disk_total?: number
  net_in?: number
  net_out?: number
  net_total_up?: number
  net_total_down?: number
  process?: number
  connections?: number
  connections_udp?: number
}

export type KLoadHistory = {
  count?: number
  records?: KRecord[]
}

export type KPingRecord = {
  task_id: number
  time: string
  value: number
  client?: string
}

export type KPingTask = {
  id: number
  name: string
  interval?: number
  loss?: number
  type?: string
  weight?: number
  default_on?: boolean
  clients?: string[]
}

export type KPingHistory = {
  count?: number
  records?: KPingRecord[]
  tasks?: KPingTask[]
  basic_info?: unknown[]
}

export type KPublic = {
  status: "success"
  message?: string
  data: {
    sitename?: string
    description?: string
    theme?: string
    theme_settings?: Record<string, unknown>
    private_site?: boolean
    record_preserve_time?: number
    ping_record_preserve_time?: number
    record_enabled?: boolean
    [key: string]: unknown
  }
}

export type KMe = {
  logged_in: boolean
  username: string
  uuid?: string
  "2fa_enabled"?: boolean
  sso_id?: string
  sso_type?: string
}

// ---------------------------------------------------------------------------
// UUID <-> numeric id. The theme's router, cache keys and React keys are all
// numeric. Komari identifies a node by UUID. We assign a stable number per UUID
// and keep the mapping across reloads in sessionStorage so a `/node/3` link
// survives a refresh.
// ---------------------------------------------------------------------------

const UUID_KEY = "glyphscape-komari:uuids"
const REV_KEY = "glyphscape-komari:uuids-rev"

let uuidToId = new Map<string, number>()
let idToUuid = new Map<number, string>()
let loadedMap = false

function persistMap() {
  try {
    sessionStorage.setItem(UUID_KEY, JSON.stringify([...uuidToId]))
    sessionStorage.setItem(REV_KEY, JSON.stringify([...idToUuid]))
  } catch {
    /* storage disabled: mapping lasts for this page only */
  }
}

function ensureMap() {
  if (loadedMap) return
  loadedMap = true
  try {
    const fwd = sessionStorage.getItem(UUID_KEY)
    const rev = sessionStorage.getItem(REV_KEY)
    if (fwd) uuidToId = new Map(JSON.parse(fwd) as [string, number][])
    if (rev) idToUuid = new Map(JSON.parse(rev) as [number, string][])
  } catch {
    /* ignore */
  }
}

/** Assign a stable numeric id to every UUID in the list, preserving old ids. */
export function syncIds(nodes: KNode[]) {
  ensureMap()
  let changed = false
  let max = 0
  for (const id of idToUuid.keys()) if (id > max) max = id
  for (const n of nodes) {
    if (!uuidToId.has(n.uuid)) {
      const id = ++max
      uuidToId.set(n.uuid, id)
      idToUuid.set(id, n.uuid)
      changed = true
    }
  }
  if (changed) persistMap()
}

export function idOf(uuid: string): number {
  ensureMap()
  const id = uuidToId.get(uuid)
  if (id !== undefined) return id
  // A node that appeared in a ping task but not /api/nodes: give it an id too.
  const next = Math.max(0, ...idToUuid.keys()) + 1
  uuidToId.set(uuid, next)
  idToUuid.set(next, uuid)
  persistMap()
  return next
}

export function uuidOf(id: number): string | undefined {
  ensureMap()
  return idToUuid.get(id)
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Komari timestamps are RFC3339 strings; the theme works in unix milliseconds. */
export function ts(value: string | undefined): number {
  if (!value) return 0
  const n = Date.parse(value)
  return Number.isFinite(n) ? n : 0
}

/** Komari sends bytes/sec for net_in/net_out, cumulative bytes for total*. */
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)

/**
 * Komari stores a node's region as a Unicode flag emoji (e.g. 🇭🇰), produced
 * server-side from the GeoIP ISO code with
 * `rune(0x1F1E6 + (letter - 'A'))`. The theme's globe (`placeOf`) and flags
 * (`/flags/XX.svg`) both need a two-letter ISO code, so convert it back. Also
 * accept a plain ISO code and a few common names/aliases an operator might put
 * in `region` by hand. Anything unrecognised is returned upper-cased, which
 * simply has no marker/flag rather than breaking the page.
 */
const REGION_ALIASES: Record<string, string> = {
  CN: "CN", CHINA: "CN", 中国: "CN", 中国大陆: "CN", 中国大陆地区: "CN", 中华人民共和国: "CN",
  HK: "HK", HONGKONG: "HK", "HONG KONG": "HK", 香港: "HK", 中国香港: "HK",
  MO: "MO", MACAO: "MO", MACAU: "MO", 澳门: "MO", 中国澳门: "MO",
  TW: "TW", TAIWAN: "TW", 台湾: "TW", 台灣: "TW", 中国台湾: "TW",
  US: "US", USA: "US", AMERICA: "US", "UNITED STATES": "US", 美国: "US",
  JP: "JP", JAPAN: "JP", 日本: "JP",
  KR: "KR", KOREA: "KR", "SOUTH KOREA": "KR", 韩国: "KR", 南韩: "KR",
  SG: "SG", SINGAPORE: "SG", 新加坡: "SG",
  GB: "GB", UK: "GB", "UNITED KINGDOM": "GB", BRITAIN: "GB", 英国: "GB",
  DE: "DE", GERMANY: "DE", 德国: "DE",
  FR: "FR", FRANCE: "FR", 法国: "FR",
  RU: "RU", RUSSIA: "RU", 俄罗斯: "RU",
  CA: "CA", CANADA: "CA", 加拿大: "CA",
  AU: "AU", AUSTRALIA: "AU", 澳大利亚: "AU", 澳洲: "AU",
  IN: "IN", INDIA: "IN", 印度: "IN",
}

export function regionToCode(region: string | undefined): string {
  const raw = (region || "").trim()
  if (!raw) return ""
  // A regional-indicator pair: 🇦 (U+1F1E6) .. 🇿 (U+1F1FF) -> A .. Z.
  const chars = Array.from(raw)
  if (chars.length >= 2) {
    const [a, b] = [chars[0].codePointAt(0)!, chars[1].codePointAt(0)!]
    const RI = 0x1f1e6
    if (a >= RI && a <= 0x1f1ff && b >= RI && b <= 0x1f1ff) {
      return String.fromCharCode(65 + (a - RI), 65 + (b - RI))
    }
  }
  const upper = raw.toUpperCase()
  if (/^[A-Z]{2}$/.test(upper)) return upper
  return REGION_ALIASES[upper] ?? REGION_ALIASES[raw] ?? upper
}

/** Map a Komari node + live stats into the theme's Metrics. */
export function toMetrics(stats: KStats | undefined, node: KNode | undefined): Metrics | null {
  if (!stats) return null
  const memTotal = num(node?.mem_total) || num(stats.ram?.total)
  const swapTotal = num(node?.swap_total) || num(stats.swap?.total)
  const diskTotal = num(node?.disk_total) || num(stats.disk?.total)
  return {
    uptime: num(stats.uptime),
    cpu: num(stats.cpu?.usage),
    load: [num(stats.load?.load1), num(stats.load?.load5), num(stats.load?.load15)],
    mem_total: memTotal,
    mem_used: num(stats.ram?.used),
    swap_total: swapTotal,
    swap_used: num(stats.swap?.used),
    disk_total: diskTotal,
    disk_used: num(stats.disk?.used),
    net_rx: num(stats.network?.down),
    net_tx: num(stats.network?.up),
    total_rx: num(stats.network?.totalDown),
    total_tx: num(stats.network?.totalUp),
    // Komari has no per-month/day counters exposed publicly. Derive them from
    // the totals so the traffic meter still has something to show.
    month_rx: num(stats.network?.totalDown),
    month_tx: num(stats.network?.totalUp),
    tcp: num(stats.connections?.tcp),
    udp: num(stats.connections?.udp),
    procs: num(stats.process),
  }
}

/**
 * Map a Komari node (with optional live stats) into the theme's Node.
 * `online` comes from the WebSocket's `online` UUID list.
 */
export function toNode(n: KNode, stats: KStats | undefined, online: boolean, now: number): Node {
  const id = idOf(n.uuid)
  const metrics = toMetrics(stats, n)
  // Komari expresses a plan's length in days as a number; the theme stores it
  // as a string and feeds it to cycle().
  const billing = n.billing_cycle != null && n.billing_cycle > 0 ? String(n.billing_cycle) : ""
  const lastSeen = ts(stats?.updated_at || n.updated_at) || now
  return {
    id,
    name: n.name || n.uuid,
    sort: num(n.weight),
    public: !n.hidden,
    online,
    country: regionToCode(n.region),
    group: n.group || undefined,
    public_remark: n.public_remark || undefined,
    last_seen: lastSeen,
    last_seen_ago: Math.max(0, Math.round((now - lastSeen) / 1000)),
    metrics,
    os: n.os || "",
    kernel: n.kernel_version || "",
    arch: n.arch || "",
    virt: n.virtualization || "none",
    cpu_name: n.cpu_name || "",
    cpu_cores: num(n.cpu_cores),
    mem_total: num(n.mem_total),
    swap_total: num(n.swap_total),
    disk_total: num(n.disk_total),
    agent_version: "",
    price: num(n.price),
    currency: n.currency || "USD",
    billing_cycle: billing,
    expires_at: n.expired_at || null,
    traffic_limit: num(n.traffic_limit),
    traffic_mode: n.traffic_limit_type || "max",
    traffic_reset_day: 0,
    total_rx: num(stats?.network?.totalDown),
    total_tx: num(stats?.network?.totalUp),
    month_rx: num(stats?.network?.totalDown),
    month_tx: num(stats?.network?.totalUp),
    month_used: num(stats?.network?.totalDown) + num(stats?.network?.totalUp),
    month_start: "",
    day_rx: 0,
    day_tx: 0,
  }
}

/** Convert the full Komari live payload into the theme's node list. */
export function toNodes(list: KNode[], live: KLive | null, now = Date.now()): Node[] {
  syncIds(list)
  const online = new Set(live?.data?.online ?? [])
  const stats = live?.data?.data ?? {}
  return list
    .filter((n) => !n.hidden)
    .map((n) => toNode(n, stats[n.uuid], online.has(n.uuid), now))
}

// ---------------------------------------------------------------------------
// History conversion
// ---------------------------------------------------------------------------

export type ThemePoint = {
  ts: number
  cpu: number
  mem_used: number
  disk_used: number
  net_rx: number
  net_tx: number
  swap_used?: number
  tcp?: number
  udp?: number
  procs?: number
}

export type ThemePingPoint = {
  task_id: number
  ts: number
  latency: number | null
}

export type ThemeHistory = {
  metrics: ThemePoint[]
  ping: ThemePingPoint[]
  probes: Record<string, string>
  loss?: Record<string, number>
  step?: number
}

/** Estimate the bucket step (seconds) from consecutive records. */
function stepOf(records: KRecord[]): number {
  if (records.length < 2) return 60
  const times = records.map((r) => ts(r.time)).filter(Boolean).sort((a, b) => a - b)
  if (times.length < 2) return 60
  const diffs: number[] = []
  for (let i = 1; i < times.length; i++) {
    const d = times[i] - times[i - 1]
    if (d > 0) diffs.push(d)
  }
  if (!diffs.length) return 60
  diffs.sort((a, b) => a - b)
  const median = diffs[Math.floor(diffs.length / 2)] / 1000
  return Math.max(10, Math.min(3600, Math.round(median)))
}

/** Convert Komari /api/records/load into the theme's metric points. */
export function toMetricsHistory(h: KLoadHistory | null): { metrics: ThemePoint[]; step: number } {
  const records = h?.records ?? []
  const step = stepOf(records)
  const metrics = records.map((r) => ({
    ts: Math.floor(ts(r.time) / 1000),
    cpu: num(r.cpu),
    mem_used: num(r.ram),
    disk_used: num(r.disk),
    net_rx: num(r.net_in),
    net_tx: num(r.net_out),
    swap_used: num(r.swap),
    tcp: num(r.connections),
    udp: num(r.connections_udp),
    procs: num(r.process),
  }))
  return { metrics, step }
}

/**
 * Convert Komari /api/records/ping into the theme's ping series.
 * Komari records a timeout as a non-positive value; the theme uses null.
 */
export function toPingHistory(h: KPingHistory | null): {
  ping: ThemePingPoint[]
  probes: Record<string, string>
  loss: Record<string, number>
  step: number
} {
  const tasks = h?.tasks ?? []
  const records = h?.records ?? []
  const probes: Record<string, string> = {}
  const loss: Record<string, number> = {}
  let stepFromTask: number | undefined
  for (const t of tasks) {
    probes[String(t.id)] = t.name
    if (typeof t.loss === "number") loss[String(t.id)] = t.loss
    // Komari reports the configured probe interval (seconds) on every task.
    // Trust it over timestamps: on 6h/24h windows the server downsamples the
    // record list (SamplePingRecordsByTask), which spaces points much further
    // apart than the real interval and would inflate the step and shrink the
    // strip to its minimum. Different tasks normally share an interval; if
    // they don't, the smallest keeps the strip as fine-grained as the data.
    if (typeof t.interval === "number" && t.interval > 0) {
      stepFromTask = stepFromTask === undefined ? t.interval : Math.min(stepFromTask, t.interval)
    }
  }
  const ping = records
    .map((r) => ({
      task_id: r.task_id,
      ts: Math.floor(ts(r.time) / 1000),
      latency: num(r.value) > 0 ? num(r.value) : null,
    }))
    .filter((p) => p.ts > 0)
    .sort((a, b) => a.ts - b.ts)
  // Fall back to the gap between distinct timestamps only when the task did
  // not report an interval. De-duplicate first: records of several tasks share
  // the same instants, which would otherwise collapse the median gap to ~0.
  const step = stepFromTask ?? (records.length >= 2
    ? stepOf([...new Set(records.map((r) => r.time))].map((time) => ({ time })))
    : 60)
  return { ping, probes, loss, step }
}
