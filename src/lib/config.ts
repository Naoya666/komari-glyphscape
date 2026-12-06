import manifest from "../../komari-theme.json"
import { api } from "@/lib/api"
import type { KPublic } from "@/lib/komari"

/** The settings declared in komari-theme.json, as this theme reads them. */
export type Config = {
  notice: string
  show_summary: boolean
  show_globe: boolean
  show_toolbar: boolean
  color_mode: "auto" | "light" | "dark"
  footer: string
  show_price: boolean
  show_cost: boolean
  primary_currency: "CNY" | "USD"
  live_rates: boolean
  show_ping: boolean
  ping_probes: string
  ping_hours: "1" | "6" | "24"
  pond: boolean
  scene: "pond" | "wraith"
  pond_feed: boolean
  pond_fish: "auto" | "few" | "many"
}

type Field = {
  key?: string
  type: string
  default?: unknown
  options?: string | { value: string }[]
  min?: number
  max?: number
}

// Group headings (`type: "title"`) hold no value.
const fields = ((manifest.configuration?.data ?? []) as unknown as Field[]).filter((f) => f.type !== "title")

/** Normalise Komari's `options: "a,b,c"` into the values a select accepts. */
const optionValues = (field: Field): string[] => {
  if (Array.isArray(field.options)) return field.options.map((o) => o.value)
  if (typeof field.options === "string") return field.options.split(",").map((s) => s.trim()).filter(Boolean)
  return []
}

/**
 * Validates a saved value against its declaration. Komari uses `switch` for
 * booleans; the theme's old Monitor manifest used `boolean`. Both are handled.
 */
function fits(field: Field, value: unknown): boolean {
  switch (field.type) {
    case "switch":
    case "boolean":
      return typeof value === "boolean"
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        && value >= (field.min ?? -Infinity) && value <= (field.max ?? Infinity)
    case "select":
      return optionValues(field).includes(String(value))
    default:
      return typeof value === "string"
  }
}

const pick = (saved: Record<string, unknown>) =>
  Object.fromEntries(
    fields.filter((f) => !!f.key).map((f) => {
      const key = f.key!
      return [key, fits(f, saved[key]) ? saved[key] : f.default]
    }),
  ) as Config

/** What the page shows until the server's answer arrives, and whenever it does not. */
export const DEFAULTS = pick({})

const CACHE_KEY = "inkpond:config"

/** Last validated settings saved in this browser, for immediate mount across navigations. */
export function cachedConfig(): Config | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(CACHE_KEY) : null
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === "object" ? pick(parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * The operator's settings from Komari's `/api/public` -> `theme_settings`.
 * Komari fills in defaults for a managed theme; anything missing falls back to
 * the defaults declared in komari-theme.json.
 */
export function loadConfig(): Promise<Config> {
  return api<KPublic["data"]>("/public")
    .then((data) => {
      const saved = (data?.theme_settings && typeof data.theme_settings === "object" ? data.theme_settings : {}) as Record<string, unknown>
      const cfg = pick(saved)
      try {
        if (typeof localStorage !== "undefined") localStorage.setItem(CACHE_KEY, JSON.stringify(cfg))
      } catch {
        // Storage may be disabled for the site.
      }
      return cfg
    })
    .catch(() => cachedConfig() ?? DEFAULTS)
}
