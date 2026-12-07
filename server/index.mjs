import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { pathToFileURL } from 'node:url'
import { chartRanges, createCoinGeckoMarket, isSolanaAddress } from './market.mjs'

function cached(load, duration, maximum = 128, fallbackAge = 0) {
  const entries = new Map()
  return (key, ...args) => {
    const found = entries.get(key)
    if (found && found.until > Date.now()) return found.value
    if (entries.size >= maximum && !found) entries.delete(entries.keys().next().value)
    const entry = { until: Date.now() + duration, value: null, snapshot: found?.snapshot }
    entry.value = load(...args)
      .then((value) => {
        entry.snapshot = { value, at: Date.now() }
        return value
      })
      .catch((error) => {
        if (entry.snapshot && Date.now() - entry.snapshot.at < fallbackAge) {
          entry.until = Date.now() + 30_000
          return entry.snapshot.value
        }
        if (entries.get(key) === entry) entries.delete(key)
        throw error
      })
    entries.set(key, entry)
    return entry.value
  }
}

export function createScannerServer(market, { trustLoopbackProxy = false } = {}) {
  const scan = cached((mint) => market.scan(mint), 20_000)
  const mark = cached((mint, pool, end) => market.mark(mint, pool, end), 120_000)
  const overview = cached(() => market.overview(), 90_000, 1, 600_000)
  const chart = cached((mint, pool, range) => market.chart(mint, pool, range), 90_000, 128, 600_000)
  const limits = new Map()
  return createServer(async (request, response) => {
    function send(status, body) {
      response.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      response.end(JSON.stringify(body))
    }
    try {
      const url = new URL(request.url, 'http://localhost')
      if (request.method !== 'GET') return send(405, { error: 'Only GET is supported.' })
      if (url.pathname === '/health') return send(200, { ok: true })
      if (!['/api/scan', '/api/paper-mark', '/api/market', '/api/chart'].includes(url.pathname))
        return send(404, { error: 'Not found.' })
      const peerAddress = request.socket.remoteAddress
      const proxyAddress = request.headers['x-real-ip']
      const isLoopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peerAddress)
      const ip =
        trustLoopbackProxy && isLoopback && typeof proxyAddress === 'string' && isIP(proxyAddress)
          ? proxyAddress
          : peerAddress
      const now = Date.now()
      if (limits.size >= 1_000 && !limits.has(ip)) limits.delete(limits.keys().next().value)
      let limit = limits.get(ip)
      if (!limit || limit.until <= now) {
        limit = { count: 0, until: now + 60_000 }
        limits.set(ip, limit)
      }
      if (limit.count++ >= 30) return send(429, { error: 'Too many scans. Wait a minute and try again.' })
      if (url.pathname === '/api/market') return send(200, await overview('solana'))
      const mint = url.searchParams.get('mint')
      if (!isSolanaAddress(mint)) return send(400, { error: 'Use a valid Solana token mint address.' })
      if (url.pathname === '/api/scan') {
        const result = await scan(mint, mint)
        return result ? send(200, result) : send(404, { error: 'CoinGecko has no token data for this mint.' })
      }
      const pool = url.searchParams.get('pool')
      if (url.pathname === '/api/chart') {
        const range = url.searchParams.get('range')
        if (!isSolanaAddress(pool) || !Object.hasOwn(chartRanges, range))
          return send(400, { error: 'A valid pool and chart range are required.' })
        return send(200, await chart(`${mint}:${pool}:${range}`, mint, pool, range))
      }
      const end = Number(url.searchParams.get('expiresAt'))
      if (!isSolanaAddress(pool) || !Number.isSafeInteger(end) || end > now || now - end > 30 * 86_400_000) {
        return send(400, { error: 'Use the original pool and a completed paper window within the last 30 days.' })
      }
      const result = await mark(`${mint}:${pool}:${Math.floor(end / 60_000)}`, mint, pool, end)
      return send(200, { mark: result })
    } catch (error) {
      return send(error.status ?? 502, {
        error: error.status ? error.message : 'The data source could not complete this request.',
      })
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.SCANNER_PORT || 4365)
  const host = process.env.SCANNER_HOST || '127.0.0.1'
  createScannerServer(
    createCoinGeckoMarket({
      key: process.env.COINGECKO_API_KEY?.trim(),
      allowPublicData: process.env.SCANNER_PUBLIC_DATA === 'true',
    }),
    { trustLoopbackProxy: process.env.SCANNER_TRUST_LOOPBACK_PROXY === 'true' },
  ).listen(port, host, () => console.log(`LaunchRoom Scanner API at http://${host}:${port}`))
}
