// Packs the built theme into a Komari-installable ZIP.
//
// Komari expects, at the ZIP root:
//   komari-theme.json   the manifest
//   preview.png         thumbnail
//   dist/               the built site, with index.html at dist/index.html
// Static assets are served by Komari under /themes/{short}/... and, via its SPA
// fallback, at the site root (/assets/..., /flags/..., /boot.js), which is why
// the theme's own absolute paths keep working.
//
// Run with `npm run pack:komari`, which builds first.
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import JSZip from "jszip"

const root = join(import.meta.dirname, "..")
const MiB = 1024 * 1024

const fail = (why) => {
  console.error(`✗ ${why}`)
  process.exit(1)
}

// Validate the manifest the same way Komari does on install.
const manifestPath = join(root, "komari-theme.json")
let manifest
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
} catch {
  fail("komari-theme.json 读取失败")
}
const nameOf = (v) => (typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v)[0] : "")
if (!nameOf(manifest.name)) fail("komari-theme.json: name 不能为空")
if (typeof manifest.short !== "string" || !/^[A-Za-z0-9_-]+$/.test(manifest.short) || manifest.short === "default") {
  fail("komari-theme.json: short 必须是字母/数字/-/_，且不能为 default")
}
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
if (manifest.version !== pkg.version) fail(`版本不一致：komari-theme.json ${manifest.version}，package.json ${pkg.version}`)

try {
  statSync(join(root, "dist/index.html"))
} catch {
  fail("没有 dist/index.html，先运行 npm run build")
}
try {
  statSync(join(root, "preview.png"))
} catch {
  fail("缺少 preview.png")
}

const zip = new JSZip()
let files = 0
let unpacked = 0

const addFile = (diskPath, zipPath) => {
  const { size } = statSync(diskPath)
  if (size > 8 * MiB) fail(`${zipPath} 超过单文件 8 MiB`)
  unpacked += size
  zip.file(zipPath, readFileSync(diskPath))
  files++
}

// Walk dist/ preserving relative paths under dist/.
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const disk = join(dir, entry.name)
    const zipPath = relative(join(root, "dist"), disk).replace(/\\/g, "/")
    if (entry.isDirectory()) walk(disk)
    else if (entry.isFile()) addFile(disk, `dist/${zipPath}`)
    else fail(`${zipPath} 不是普通文件`)
  }
}
walk(join(root, "dist"))

addFile(manifestPath, "komari-theme.json")
addFile(join(root, "preview.png"), "preview.png")

if (unpacked > 64 * MiB) fail(`解压后 ${(unpacked / MiB).toFixed(1)} MiB，超过 64 MiB`)
if (files > 2000) fail(`共 ${files} 个文件，超过 2000 个`)

const archive = await zip.generateAsync({
  type: "nodebuffer",
  compression: "DEFLATE",
  compressionOptions: { level: 9 },
})
if (archive.length > 32 * MiB) fail(`压缩包 ${(archive.length / MiB).toFixed(1)} MiB，超过 32 MiB`)

const out = join(root, `komari-${manifest.short}-theme.zip`)
writeFileSync(out, archive)
const sha = createHash("sha256").update(archive).digest("hex")
writeFileSync(`${out}.sha256`, `${sha}\n`)

console.log(`komari-${manifest.short}-theme.zip  ${nameOf(manifest.name)} ${manifest.version}`)
console.log(`  ${files} 个文件，解压后 ${(unpacked / MiB).toFixed(2)} MiB，压缩后 ${(archive.length / MiB).toFixed(2)} MiB`)
console.log(`  sha256 ${sha}`)
