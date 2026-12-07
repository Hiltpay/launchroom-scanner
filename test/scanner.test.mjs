import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { normalizeCandles } from '../server/market.mjs'
import { getProfile, marketMood, practiceProgress, reviewTrade } from '../src/features/scanner/model.ts'
import { createScannerServer } from '../server/index.mjs'
import { createCoinGeckoMarket, isSolanaAddress, normalizeScan, paperExitMark } from '../server/market.mjs'
import {
  emptyState,
  extractMint,
  paperProfit,
  recordScan,
  settlePaper,
  tradeLinks,
} from '../src/features/scanner/model.ts'

const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const other = 'So11111111111111111111111111111111111111112'
const pool = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const start = 1_770_000_050_000

test('daily XP rewards practice and review once per day even if the trade loses', () => {
  const scan = normalizeScan(mint, base, pools, start)
  const first = recordScan(emptyState, scan, start)
  assert.equal(getProfile(first.state).points, 50)
  const repeat = recordScan(first.state, scan, start + 1)
  assert.equal(getProfile(repeat.state).points, 50)
  const trade = settlePaper(first.opened, { priceUsd: 0.1, markedAt: first.opened.expiresAt })
  const finished = { ...repeat.state, trades: [trade] }
  const reviewed = reviewTrade(finished, trade.id, 4, '  Wait for liquidity  ', trade.expiresAt)
  assert.equal(getProfile(reviewed).points, 100)
  assert.equal(practiceProgress(getProfile(reviewed), trade.expiresAt).level, 2)
  assert.equal(reviewed.trades[0].review.note, 'Wait for liquidity')
  const edited = reviewTrade(reviewed, trade.id, 5, 'new note', trade.expiresAt + 86_400_000)
  assert.equal(getProfile(edited).points, 100)
})

test('market breadth needs five tokens and candles must be closed for the requested mint', () => {
  assert.equal(marketMood([4, 6, 8, 10].map((change) => ({ change }))).label, 'Insufficient data')
  assert.equal(marketMood([3, 4, 5, -1, 0].map((change) => ({ change }))).label, 'Bullish')
  assert.equal(marketMood([-6, -7, -8, 1, 0.5].map((change) => ({ change }))).label, 'Bearish')
  const chart = {
    meta: { base: { address: mint } },
    data: {
      attributes: {
        ohlcv_list: [
          [500, 1, 3, 1, 2, 0],
          [600, 2, 3, 1, 3, 1],
        ],
      },
    },
  }
  assert.deepEqual(normalizeCandles(chart, mint, 630, 60), [
    { at: 500000, open: 1, high: 3, low: 1, close: 2, volume: 0 },
  ])
  assert.deepEqual(normalizeCandles(chart, other, 630, 60), [])
})
const base = {
  data: {
    attributes: {
      address: mint,
      name: 'Bonk',
      symbol: 'BONK',
      holders: { count: 40, distribution_percentage: { top_10: '15' } },
      mint_authority: 'no',
      gt_category_ids: ['pump-fun'],
    },
  },
}
const pools = {
  data: [
    {
      attributes: {
        address: pool,
        quote_token_price_usd: '0.2',
        base_token_price_usd: '50',
        reserve_in_usd: '350000',
        pool_created_at: '2025-01-01T00:00:00Z',
        transactions: { h1: { buys: 10, sells: 4 } },
      },
      relationships: {
        base_token: { data: { id: `solana_${other}` } },
        quote_token: { data: { id: `solana_${mint}` } },
      },
    },
  ],
}

test('accepts shared mints and token links but rejects unrelated hosts and ambiguous text', () => {
  assert.equal(extractMint(`BONK from my watch list\nhttps://pump.fun/coin/${mint}`), mint)
  assert.equal(extractMint(mint), mint)
  assert.equal(extractMint(`https://pump.fun.example/coin/${mint}`), null)
  assert.equal(extractMint(`${mint} ${other}`), null)
  assert.equal(isSolanaAddress(mint), true)
  assert.equal(isSolanaAddress('1'.repeat(33)), false)
})

test('uses the scanned side of the pool and an honest unknown for missing authority', () => {
  const scan = normalizeScan(mint, base, pools, start)
  assert.equal(scan.pool.priceUsd, 0.2)
  assert.equal(scan.pool.sells1h, 10)
  assert.equal(scan.freezeAuthority, 'unknown')
  assert.equal(scan.top10Pct, 15)
  assert.equal(tradeLinks(scan).length, 3)
  assert.match(tradeLinks(scan)[0].url, new RegExp(`${other}-${mint}$`))
  assert.equal(normalizeScan(other, base, pools, start), null)
})

test('automates one paper position per open mint and records the result without funds', () => {
  const scan = normalizeScan(mint, base, pools, start)
  const prefs = { ...emptyState.preferences, amountUsd: 50, minutes: 5 }
  const { state, opened } = recordScan({ ...emptyState, preferences: prefs }, scan, start)
  assert.equal(opened.expiresAt, start + 300_000)
  assert.equal(recordScan(state, scan, start + 1).opened, undefined)
  assert.equal(
    recordScan({ ...state, preferences: { ...prefs, autoPaper: false } }, scan, start + 400_000).opened,
    undefined,
  )
  assert.equal(recordScan(state, { ...scan, pool: null }, start + 400_000).opened, undefined)
  assert.equal(settlePaper(opened, { priceUsd: 1, markedAt: opened.expiresAt + 1 }), opened)
  const closed = settlePaper(opened, { priceUsd: 0.3, markedAt: opened.expiresAt - 1 })
  assert.ok(Math.abs(paperProfit(closed) - 25) < 0.001)
  assert.equal(settlePaper(closed, { priceUsd: 1, markedAt: opened.expiresAt }), closed)
})

test('uses only completed candles with trades before the end of the paper window', () => {
  const candle = (time, close, volume = 10) => [time, close, close, close, close, volume]
  const end = 1_770_000_190_000
  assert.deepEqual(
    paperExitMark([candle(1_770_000_180, 0.5), candle(1_770_000_120, 0.25), candle(1_770_000_060, 0.3)], end),
    { priceUsd: 0.25, markedAt: 1_770_000_180_000 },
  )
  assert.equal(paperExitMark([candle(1_770_000_120, 0.25, 0), candle(1_769_999_000, 0.25)], end), null)
})

test('CoinGecko proxy reads only Solana and requires a matching pool mint', async () => {
  const requests = []
  const source = createCoinGeckoMarket({
    key: 'fixture',
    now: () => start,
    fetcher: async (url, init) => {
      requests.push({ url: new URL(url), header: init.headers['x-cg-pro-api-key'] })
      if (url.includes('/ohlcv/')) return { ok: true, json: async () => ({ meta: { base: { address: other } } }) }
      return { ok: true, json: async () => (url.includes('/info') ? base : pools) }
    },
  })
  const server = createScannerServer(source).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const host = `http://127.0.0.1:${server.address().port}`
    assert.equal((await fetch(`${host}/api/scan?mint=malformed`)).status, 400)
    const response = await fetch(`${host}/api/scan?mint=${mint}`)
    assert.equal(response.status, 200)
    assert.equal((await response.json()).pool.address, pool)
    assert.equal((await fetch(`${host}/api/scan?mint=${mint}`)).status, 200)
    const before = Date.now() - 60_000
    const result = await fetch(`${host}/api/paper-mark?mint=${mint}&pool=${pool}&expiresAt=${before}`)
    assert.deepEqual(await result.json(), { mark: null })
    assert.equal(requests.length, 3)
    assert.ok(
      requests.every(
        ({ url, header }) =>
          url.host === 'pro-api.coingecko.com' && url.pathname.includes('/networks/solana/') && header === 'fixture',
      ),
    )
    assert.equal(requests.at(-1).url.searchParams.get('token'), mint)
    assert.equal((await fetch(`${host}/api/scan?mint=${mint}`, { method: 'POST' })).status, 405)
  } finally {
    server.close()
  }
})
