import assert from "node:assert/strict"
import { regionToCode, toPingHistory } from "./komari.ts"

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

console.log("komari.regionToCode: ok")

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
