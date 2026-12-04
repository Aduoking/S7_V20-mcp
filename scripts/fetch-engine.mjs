// Download engine zip via Node fetch (the only working TLS stack on this box)
import { createWriteStream, mkdirSync, statSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { createHash } from 'node:crypto'

const dest = 'C:/Users/Admin/Downloads/西门子程序优化/downloads'
const file = dest + '/TIA_MCP_Delivery_v2.7.11_20261107.zip'
const shaExpect = '678c46fc7a6fc3fac92a3362edcd1cc3a19869405f23a5d6f0c51cb6694fd3c5'
const base = 'https://github.com/bulaofen0036-coder/TIA_Portal_Openness_MCP/releases/download/v2.7.11/TIA_MCP_Delivery_v2.7.11_20261107.zip'
const urls = ['https://ghfast.top/' + base, 'https://gh-proxy.com/' + base, base]

mkdirSync(dest, { recursive: true })

async function tryOnce(url) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(540_000) })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const total = Number(res.headers.get('content-length') || 0)
  let seen = 0, lastPct = -1
  const hash = createHash('sha256')
  const out = createWriteStream(file)
  let count = 0
  for await (const chunk of res.body) {
    hash.update(chunk)
    count += out.write(chunk)
    seen += chunk.length
    const pct = total ? Math.round((seen / total) * 100) : 0
    if (pct >= lastPct + 10) { lastPct = pct; console.log(`  ${seen}/${total} bytes (${pct}%)`) }
  }
  out.end()
  await new Promise((ok, bad) => { out.on('error', bad); out.on('finish', ok) })
  const got = hash.digest('hex')
  const size = statSync(file).size
  console.log(`downloaded ${size} bytes, sha256=${got}`)
  return got === shaExpect
}

for (let round = 1; round <= 3; round++) {
  for (const url of urls) {
    console.log(`=== try(${round}): ${url}`)
    try {
      if (await tryOnce(url)) { console.log('OK_SHA_MATCH'); process.exit(0) }
      console.log('sha mismatch, retrying')
    } catch (e) {
      console.log('failed:', e.message)
    }
  }
  await new Promise(r => setTimeout(r, 3000))
}
console.log('ALL_FAILED')
process.exit(1)
