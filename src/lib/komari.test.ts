import assert from "node:assert/strict"
import { regionToCode } from "./komari.ts"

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
