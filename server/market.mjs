const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export function isSolanaAddress(value) {
  if (typeof value !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false
  let raw = 0n
  for (const char of value) raw = raw * 58n + BigInt(alphabet.indexOf(char))
  const leading = /^1*/.exec(value)[0].length
  return leading + (raw === 0n ? 0 : Math.ceil(raw.toString(16).length / 2)) === 32
}

function numeric(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim()))
    return null
  const result = Number(value)
  return Number.isFinite(result) ? result : null
}

const positive = (value) => {
  const parsed = numeric(value)
  return parsed > 0 ? parsed : null
}
const text = (value, length) =>
  typeof value === 'string'
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, length)
    : ''
const authority = (value) => (value === 'yes' || value === 'no' ? value : 'unknown')

export const chartRanges = { '1h': ['minute', '5', '12'], '24h': ['hour', '1', '24'], '7d': ['hour', '4', '42'] }

export function normalizeMarket(data, source, updatedAt) {
  const tokens = new Map(
    (data?.included ?? []).filter((item) => item.type === 'token').map((item) => [item.id, item.attributes]),
  )
  const seen = new Set()
  const movers = []
  for (const entry of data?.data ?? []) {
    const id = entry.relationships?.base_token?.data?.id
    const token = tokens.get(id)
    const mint = id?.replace(/^solana_/, '')
    const pool = entry.attributes
    const change = numeric(pool?.price_change_percentage?.h24)
    const priceUsd = positive(pool?.base_token_price_usd)
    const liquidity = positive(pool?.reserve_in_usd)
    const symbol = text(token?.symbol, 18)
    if (
      !isSolanaAddress(mint) ||
      !symbol ||
      !isSolanaAddress(pool?.address) ||
      change == null ||
      !priceUsd ||
      !liquidity ||
      seen.has(mint)
    )
      continue
    seen.add(mint)
    movers.push({ mint, symbol, name: text(token.name, 60) || symbol, pool: pool.address, priceUsd, change, liquidity })
    if (movers.length >= 12) break
  }
  return { source, updatedAt, movers }
}

export function normalizeCandles(data, mint, cutoff, seconds) {
  if (data?.meta?.base?.address !== mint && data?.meta?.quote?.address !== mint) return []
  const candles = new Map()
  for (const row of data?.data?.attributes?.ohlcv_list ?? []) {
    if (!Array.isArray(row)) continue
    const [time, open, high, low, close, volume] = row
    if (
      !Number.isInteger(time) ||
      time + seconds > cutoff ||
      ![open, high, low, close].every(Number.isFinite) ||
      low <= 0 ||
      low > Math.min(open, close) ||
      high < Math.max(open, close)
    )
      continue
    candles.set(time, { at: time * 1000, open, high, low, close, volume: numeric(volume) ?? 0 })
  }
  return [...candles.values()].sort((a, b) => a.at - b.at)
}

export function normalizeScan(mint, token, pools, scannedAt) {
  const attributes = token?.data?.attributes
  if (attributes?.address !== mint) return null
  const markets = (Array.isArray(pools?.data) ? pools.data : []).flatMap((pool) => {
    const data = pool?.attributes
    const side =
      pool?.relationships?.base_token?.data?.id === `solana_${mint}`
        ? 'base'
        : pool?.relationships?.quote_token?.data?.id === `solana_${mint}`
          ? 'quote'
          : null
    if (!side || !isSolanaAddress(data?.address)) return []
    const poolTime = Date.parse(data.pool_created_at)
    const tokenIsBase = side === 'base'
    return [
      {
        address: data.address,
        priceUsd: positive(data[`${side}_token_price_usd`]),
        liquidityUsd: positive(data.reserve_in_usd),
        createdAt: Number.isFinite(poolTime) ? poolTime : null,
        buys1h: numeric(data.transactions?.h1?.[tokenIsBase ? 'buys' : 'sells']),
        sells1h: numeric(data.transactions?.h1?.[tokenIsBase ? 'sells' : 'buys']),
      },
    ]
  })
  const pool = markets.find(({ priceUsd, liquidityUsd }) => priceUsd !== null && liquidityUsd !== null) ?? null
  return {
    mint,
    name: text(attributes.name, 60) || 'Unknown token',
    symbol: text(attributes.symbol, 18) || 'SPL',
    scannedAt,
    pool,
    holderCount: numeric(attributes.holders?.count),
    top10Pct: numeric(attributes.holders?.distribution_percentage?.top_10),
    mintAuthority: authority(attributes.mint_authority),
    freezeAuthority: authority(attributes.freeze_authority),
    pumpFun:
      /^pump(?:\.fun| fun)?$/i.test(text(attributes.launchpad_details?.launchpad_name, 48)) ||
      (Array.isArray(attributes.gt_category_ids) && attributes.gt_category_ids.includes('pump-fun')),
  }
}

export function paperExitMark(candles, expiresAtMs) {
  if (!Array.isArray(candles)) return null
  const cutoff = Math.floor(expiresAtMs / 1000)
  let mark = null
  for (const [start, , , , close, volume] of candles.filter(Array.isArray)) {
    if (
      !Number.isInteger(start) ||
      start + 60 > cutoff ||
      cutoff - (start + 60) > 300 ||
      !positive(close) ||
      !positive(volume)
    )
      continue
    if (!mark || start * 1000 + 60_000 > mark.markedAt)
      mark = { priceUsd: Number(close), markedAt: (start + 60) * 1000 }
  }
  return mark
}

export function createCoinGeckoMarket({ key, allowPublicData = false, fetcher = fetch, now = Date.now }) {
  const usePublicData = !key && allowPublicData
  const source = usePublicData ? 'geckoterminal' : 'coingecko'
  const baseUrl = usePublicData
    ? 'https://api.geckoterminal.com/api/v2/networks/solana'
    : 'https://pro-api.coingecko.com/api/v3/onchain/networks/solana'
  async function get(path) {
    if (!key && !usePublicData)
      throw Object.assign(new Error('The scanner backend needs a CoinGecko API key.'), { status: 503 })
    let response
    try {
      response = await fetcher(`${baseUrl}/${path}`, {
        headers: key ? { 'x-cg-pro-api-key': key, Accept: 'application/json' } : { Accept: 'application/json' },
        signal: AbortSignal.timeout(7_500),
      })
    } catch {
      throw Object.assign(new Error('CoinGecko did not respond. Try again.'), { status: 502 })
    }
    if (response.status === 404) return null
    if (response.status === 429)
      throw Object.assign(new Error('The market feed is busy. Try again in a moment.'), { status: 429 })
    if (!response.ok)
      throw Object.assign(new Error('CoinGecko market data is temporarily unavailable.'), { status: 502 })
    return response.json()
  }
  return {
    async overview() {
      return normalizeMarket(await get('trending_pools?include=base_token&page=1'), source, now())
    },
    async chart(mint, pool, range) {
      const [unit, aggregate, limit] = chartRanges[range]
      const query = new URLSearchParams({
        token: mint,
        currency: 'usd',
        aggregate,
        limit,
        include_empty_intervals: 'true',
      })
      const result = await get(`pools/${pool}/ohlcv/${unit}?${query}`)
      return {
        source,
        updatedAt: now(),
        candles: normalizeCandles(
          result,
          mint,
          Math.floor(now() / 1000),
          Number(aggregate) * (unit === 'minute' ? 60 : 3600),
        ),
      }
    },
    async scan(mint) {
      const [token, pools] = await Promise.all([
        get(`tokens/${mint}/info`),
        get(`tokens/${mint}/pools?page=1&sort=h24_volume_usd_liquidity_desc`),
      ])
      const result = normalizeScan(mint, token, pools, now())
      return result ? { ...result, source } : null
    },
    async mark(mint, pool, expiresAt) {
      const query = new URLSearchParams({
        token: mint,
        currency: 'usd',
        limit: '12',
        aggregate: '1',
        before_timestamp: String(Math.floor(expiresAt / 1000) - 1),
      })
      const result = await get(`pools/${pool}/ohlcv/minute?${query}`)
      if (result?.meta?.base?.address !== mint && result?.meta?.quote?.address !== mint) return null
      return paperExitMark(result?.data?.attributes?.ohlcv_list, expiresAt)
    },
  }
}
