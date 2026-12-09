import assert from "node:assert/strict"
import {
  billingCycleToTheme,
  computeDayTraffic,
  currencyToCode,
  localDayStart,
  normalizeExpiry,
  parseTags,
  regionToCode,
  resolveDayTraffic,
  toNode,
  toNodes,
  toPingHistory,
} from "./komari.ts"

// Komari stores region as a flag emoji built from the GeoIP ISO code, so the
// globe and flag set (both keyed by two-letter code) need it converted back.
assert.equal(regionToCode("🇭🇰"), "HK")
assert.equal(regionToCode("🇺🇸"), "US")
assert.equal(regionToCode("🇨🇳"), "CN")
assert.equal(regionToCode("🇯🇵"), "JP")
assert.equal(regionToCode("🇸🇬"), "SG")
assert.equal(regionToCode("🇩🇪"), "DE")
assert.equal(regionToCode("🇹🇼"), "TW")
// Plain ISO codes and common lowercase spellings pass through.
assert.equal(regionToCode("us"), "US")
assert.equal(regionToCode("HK"), "HK")
// Hand-entered names/aliases map to a code too.
assert.equal(regionToCode("中国"), "CN")
assert.equal(regionToCode("Hong Kong"), "HK")
assert.equal(regionToCode("United States"), "US")
assert.equal(regionToCode("日本"), "JP")
// Empty and unknown stay harmless (no marker/flag, no crash).
assert.equal(regionToCode(""), "")
assert.equal(regionToCode("🌐"), "🌐")
assert.equal(regionToCode(undefined), "")

// Currency symbols and aliases normalize to ISO-4217 codes for rates/Intl.
assert.equal(currencyToCode("¥"), "CNY")
assert.equal(currencyToCode("￥"), "CNY")
assert.equal(currencyToCode("$"), "USD")
assert.equal(currencyToCode("€"), "EUR")
assert.equal(currencyToCode("£"), "GBP")
assert.equal(currencyToCode("HK$"), "HKD")
assert.equal(currencyToCode("NT$"), "TWD")
assert.equal(currencyToCode("JP¥"), "JPY")
assert.equal(currencyToCode("eur"), "EUR")
assert.equal(currencyToCode("USD"), "USD")
assert.equal(currencyToCode(""), "USD")
assert.equal(currencyToCode(undefined), "USD")

// Komari integer-day billing cycles map to theme cycle tokens.
assert.equal(billingCycleToTheme(30), "monthly")
assert.equal(billingCycleToTheme(31), "monthly")
assert.equal(billingCycleToTheme(90), "quarterly")
assert.equal(billingCycleToTheme(180), "semiannual")
assert.equal(billingCycleToTheme(365), "yearly")
assert.equal(billingCycleToTheme(366), "yearly")
assert.equal(billingCycleToTheme(730), "24m")
assert.equal(billingCycleToTheme(1095), "36m")
assert.equal(billingCycleToTheme(60), "2m")
assert.equal(billingCycleToTheme(14), "14d")
assert.equal(billingCycleToTheme(-1), "once")
assert.equal(billingCycleToTheme(0), "")
assert.equal(billingCycleToTheme(undefined), "")

// Expiry normalization: ISO timestamps -> local YYYY-MM-DD, Go zero time -> null.
assert.equal(normalizeExpiry("2027-08-30"), "2027-08-30")
assert.equal(normalizeExpiry("0001-01-01T00:00:00Z"), null)
assert.equal(normalizeExpiry("0001-01-01"), null)
assert.equal(normalizeExpiry(""), null)
assert.equal(normalizeExpiry(null), null)
assert.equal(normalizeExpiry("not-a-date"), null)
{
  const exp = normalizeExpiry("2028-10-27T00:00:00Z")
  assert.ok(exp && /^\d{4}-\d{2}-\d{2}$/.test(exp))
  const expSpace = normalizeExpiry("2027-09-08 16:00:00+00:00")
  assert.ok(expSpace && /^\d{4}-\d{2}-\d{2}$/.test(expSpace))
}

// Tag parsing: semicolon-separated labels, optional Komari <color> suffix, trim, dedupe.
assert.deepEqual(parseTags("skyline;1Gbps;9950x"), ["skyline", "1Gbps", "9950x"])
assert.deepEqual(parseTags(" CN2<blue> ; 1Gbps<#22c55e> ; ; 9950x ; 1Gbps "), ["CN2", "1Gbps", "9950x"])
assert.deepEqual(parseTags("<10ms; >1Gbps"), ["<10ms", ">1Gbps"])
assert.deepEqual(parseTags("<blue>; ;"), [])
assert.deepEqual(parseTags(""), [])
assert.deepEqual(parseTags(undefined), [])

// Daily traffic computation from /api/records/load cumulative counters.
{
  const dayStart = new Date(2026, 11, 6, 0, 0, 0, 0).getTime()
  const iso = (offsetMin: number) => new Date(dayStart + offsetMin * 60_000).toISOString()

  // Midnight straddle interpolation + normal growth + counter reset mid-day.
  const day = computeDayTraffic(
    [
      { time: iso(-5), net_total_down: 1000, net_total_up: 500 },
      { time: iso(5), net_total_down: 2000, net_total_up: 1500 }, // half after midnight -> +500 / +500
      { time: iso(60), net_total_down: 5000, net_total_up: 3500 }, // +3000 / +2000
      { time: iso(120), net_total_down: 400, net_total_up: 200 }, // reset -> +400 / +200
    ],
    dayStart,
  )
  assert.equal(day.rx, 3900)
  assert.equal(day.tx, 2700)
  assert.equal(day.lastTotalDown, 400)
  assert.equal(day.lastTotalUp, 200)
  assert.equal(day.hasCounters, true)

  // Combining baseline with newer live WebSocket totals.
  assert.deepEqual(resolveDayTraffic(day, 650, 350, dayStart), { rx: 4150, tx: 2850 })
  // Live counter reset after last history point.
  assert.deepEqual(resolveDayTraffic(day, 100, 50, dayStart), { rx: 4000, tx: 2750 })
  // Different calendar day resets to 0 until refreshed.
  assert.deepEqual(resolveDayTraffic(day, 650, 350, dayStart + 86_400_000), { rx: 0, tx: 0 })

  // Fallback to rate integration when net_total_* are missing.
  const rateOnly = computeDayTraffic(
    [
      { time: iso(0), net_in: 100, net_out: 50 },
      { time: iso(1), net_in: 200, net_out: 100 },
    ],
    dayStart,
  )
  assert.equal(rateOnly.hasCounters, false)
  assert.equal(rateOnly.rx, 100 * 60 + 200 * 60)
  assert.equal(rateOnly.tx, 50 * 60 + 100 * 60)
}

// End-to-end toNode / toNodes mapping including traffic_limit_type and daily traffic.
{
  const now = new Date(2026, 11, 6, 12, 0, 0, 0).getTime()
  const dayStart = localDayStart(now)
  const dayMap = new Map([
    [
      "u1",
      { dayStart, rx: 1000, tx: 500, lastTotalDown: 10_000, lastTotalUp: 5_000, hasCounters: true },
    ],
  ])
  const node = toNode(
    {
      uuid: "u1",
      name: "Bero",
      region: "🇩🇪",
      price: 69,
      currency: "€",
      billing_cycle: 365,
      expired_at: "2028-10-27T00:00:00Z",
      tags: "skyline;1Gbps;9950x",
      traffic_limit: 100_000,
      traffic_limit_type: "max",
    },
    { network: { down: 10, up: 5, totalDown: 12_000, totalUp: 6_000 } },
    true,
    now,
    dayMap.get("u1"),
    dayStart,
  )
  assert.equal(node.country, "DE")
  assert.deepEqual(node.tags, ["skyline", "1Gbps", "9950x"])
  assert.equal(node.currency, "EUR")
  assert.equal(node.billing_cycle, "yearly")
  assert.ok(node.expires_at && /^\d{4}-\d{2}-\d{2}$/.test(node.expires_at))
  assert.equal(node.month_used, 12_000)
  assert.equal(node.day_rx, 3000)
  assert.equal(node.day_tx, 1500)

  const list = toNodes(
    [
      {
        uuid: "u1",
        name: "Bero",
        price: 69,
        currency: "€",
        billing_cycle: 365,
        expired_at: "2028-10-27T00:00:00Z",
        traffic_limit_type: "sum",
      },
    ],
    {
      status: "success",
      data: {
        online: ["u1"],
        data: { u1: { network: { down: 10, up: 5, totalDown: 12_000, totalUp: 6_000 } } },
      },
    },
    now,
    dayMap,
  )
  assert.equal(list.length, 1)
  assert.equal(list[0].month_used, 18_000)
  assert.equal(list[0].day_rx, 3000)
}

console.log("komari adapter: ok")

// The step must come from the task's configured interval, not from the gaps
// between records: on 6h/24h windows Komari downsamples the record list, so
// timestamps that were 300 s apart arrive ~3600 s apart. Deriving the step
// from them shrank the strip to its 8-block minimum.
const downsampled = {
  tasks: [
    { id: 1, name: "电信", interval: 300 },
    { id: 2, name: "联通", interval: 300 },
    { id: 3, name: "移动", interval: 300 },
  ],
  records: [
    { task_id: 1, time: "2026-12-06T00:00:00Z", value: 20 },
    { task_id: 1, time: "2026-12-06T01:00:00Z", value: 22 },
    { task_id: 1, time: "2026-12-06T02:00:00Z", value: 19 },
  ],
}
assert.equal(toPingHistory(downsampled).step, 300, "6h 降采样后仍用任务配置的 300 s 间隔")
// With no interval reported, fall back to the de-duplicated timestamp gap.
const noInterval = {
  tasks: [{ id: 1, name: "电信" }],
  records: [
    { task_id: 1, time: "2026-12-06T00:00:00Z", value: 20 },
    { task_id: 1, time: "2026-12-06T00:05:00Z", value: 22 },
    { task_id: 1, time: "2026-12-06T00:10:00Z", value: 19 },
  ],
}
assert.equal(toPingHistory(noInterval).step, 300, "无 interval 时回退到时间戳间隔 300 s")
// Different intervals: use the smallest to keep the strip fine-grained.
const mixed = {
  tasks: [{ id: 1, name: "电信", interval: 60 }, { id: 2, name: "联通", interval: 300 }],
  records: [],
}
assert.equal(toPingHistory(mixed).step, 60, "多任务不同间隔取最小值")

console.log("komari.toPingHistory: ok")
