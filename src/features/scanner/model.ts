export type MarketScan = {
  mint: string
  name: string
  symbol: string
  scannedAt: number
  source?: 'coingecko' | 'geckoterminal'
  holderCount: number | null
  top10Pct: number | null
  mintAuthority: 'yes' | 'no' | 'unknown'
  freezeAuthority: 'yes' | 'no' | 'unknown'
  pumpFun: boolean
  pool: {
    address: string
    priceUsd: number
    liquidityUsd: number
    createdAt: number | null
    buys1h: number | null
    sells1h: number | null
  } | null
  walletReceipt?: { address: string; cluster: string; message: string; signature: string }
}

export type Preferences = { autoPaper: boolean; amountUsd: number; minutes: number; notifications: boolean }
export type PaperMark = { priceUsd: number; markedAt: number }
export type PaperTrade = {
  id: string
  mint: string
  pool: string
  symbol: string
  amountUsd: number
  entry: number
  openedAt: number
  expiresAt: number
  mark?: PaperMark
  review?: { rating: number; note: string }
}

export type PracticeAction = 'scan' | 'paper' | 'review'
export type WatchToken = { mint: string; symbol: string; name: string; savedAt: number }
export type Profile = {
  name: string
  points: number
  days: Record<string, PracticeAction[]>
  watchlist: WatchToken[]
}
export type ScannerState = { scans: MarketScan[]; trades: PaperTrade[]; preferences: Preferences; profile?: Profile }
export type ChartRange = '1h' | '24h' | '7d'
export type Candle = { at: number; open: number; high: number; low: number; close: number; volume: number }
export type PriceChart = { source: string; updatedAt: number; candles: Candle[] }
export type MarketMover = {
  mint: string
  symbol: string
  name: string
  pool: string
  priceUsd: number
  liquidity: number
  change: number
}
export type MarketOverview = { source: string; updatedAt: number; movers: MarketMover[] }

export const emptyState: ScannerState = {
  scans: [],
  trades: [],
  preferences: { autoPaper: true, amountUsd: 100, minutes: 15, notifications: false },
}

export const practiceGoals = [
  { id: 'scan', label: 'Scan one token', points: 20 },
  { id: 'paper', label: 'Open a paper trade', points: 30 },
  { id: 'review', label: 'Review a closed position', points: 50 },
] as const

export function dayKey(at: number) {
  const date = new Date(at)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((v) => String(v).padStart(2, '0')).join('-')
}

function addActivity(profile: Profile, action: PracticeAction, at: number): Profile {
  const key = dayKey(at)
  const actions = profile.days[key] ?? []
  if (actions.includes(action)) return profile
  const points = practiceGoals.find((goal) => goal.id === action)?.points ?? 0
  const days = { ...profile.days, [key]: [...actions, action] }
  const retained = Object.keys(days).sort().slice(-730)
  return {
    ...profile,
    points: profile.points + points,
    days: Object.fromEntries(retained.map((day) => [day, days[day]])),
  }
}

export function getProfile(state: ScannerState): Profile {
  if (state.profile) return state.profile
  let profile: Profile = { name: 'Explorer', points: 0, days: {}, watchlist: [] }
  for (const scan of state.scans) profile = addActivity(profile, 'scan', scan.scannedAt)
  for (const trade of state.trades) profile = addActivity(profile, 'paper', trade.openedAt)
  return profile
}

export function practiceProgress(profile: Profile, now: number) {
  const cursor = new Date(now)
  const today = profile.days[dayKey(now)] ?? []
  if (!today.length) cursor.setDate(cursor.getDate() - 1)
  let streak = 0
  while (profile.days[dayKey(cursor.getTime())]?.length) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  const level = Math.floor(profile.points / 100) + 1
  const title = level >= 10 ? 'Market Analyst' : level >= 5 ? 'Data Scout' : level >= 2 ? 'Pool Scout' : 'Explorer'
  return { today, streak, level, title, remaining: 100 - (profile.points % 100) }
}

export function toggleWatch(state: ScannerState, token: WatchToken) {
  const profile = getProfile(state)
  const watchlist = profile.watchlist.some(({ mint }) => mint === token.mint)
    ? profile.watchlist.filter(({ mint }) => mint !== token.mint)
    : [token, ...profile.watchlist].slice(0, 30)
  return { ...state, profile: { ...profile, watchlist } }
}

export function reviewTrade(state: ScannerState, id: string, rating: number, note: string, now: number) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return state
  const trade = state.trades.find((item) => item.id === id)
  if (!trade?.mark) return state
  return {
    ...state,
    profile: trade.review ? getProfile(state) : addActivity(getProfile(state), 'review', now),
    trades: state.trades.map((item) =>
      item.id === id ? { ...item, review: { rating, note: note.trim().slice(0, 240) } } : item,
    ),
  }
}

export function paperStats(trades: PaperTrade[]) {
  const settled = trades
    .flatMap((trade) => {
      const pnl = paperProfit(trade)
      return pnl === null ? [] : [{ pnl, at: trade.expiresAt }]
    })
    .sort((a, b) => a.at - b.at)
  let total = 0
  const curve = [
    { at: settled[0]?.at ?? 0, value: 0 },
    ...settled.map(({ pnl, at }) => ({ at, value: (total += pnl) })),
  ]
  const wins = settled.filter(({ pnl }) => pnl > 0).length
  return {
    total,
    settled: settled.length,
    open: trades.length - settled.length,
    winRate: settled.length ? wins / settled.length : null,
    curve,
  }
}

export function marketMood(movers: MarketMover[]) {
  const changes = movers
    .map(({ change }) => change)
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  const total = changes.length
  const up = changes.filter((value) => value > 0.5).length
  const down = changes.filter((value) => value < -0.5).length
  const median = total ? (changes[Math.floor((total - 1) / 2)] + changes[Math.floor(total / 2)]) / 2 : null
  const label =
    total < 5 ? 'Insufficient data' : up / total >= 0.6 ? 'Bullish' : down / total >= 0.6 ? 'Bearish' : 'Mixed'
  return { label, up, down, flat: total - up - down, median, total }
}

export function poolDepth(scan: MarketScan) {
  const liquidity = scan.pool?.liquidityUsd
  return liquidity === undefined ? 'Unknown' : liquidity >= 100_000 ? 'Deep' : liquidity >= 25_000 ? 'Moderate' : 'Thin'
}

const candidate = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

function mintFromAddressOrLink(value: string) {
  if (candidate.test(value)) return value
  try {
    const url = new URL(value)
    const parts = url.pathname.split('/').filter(Boolean)
    if (url.protocol === 'launchroom:' && url.hostname === 'scan') {
      const mint = url.searchParams.get('mint')
      return mint && candidate.test(mint) ? mint : null
    }
    if (url.protocol !== 'https:' || url.username || url.password) return null
    if (url.hostname === 'pump.fun' && parts[0] === 'coin' && candidate.test(parts[1] ?? '')) return parts[1]
    if (url.hostname === 'jup.ag' && parts[0] === 'tokens' && candidate.test(parts[1] ?? '')) return parts[1]
    if (url.hostname === 'solscan.io' && parts[0] === 'token' && candidate.test(parts[1] ?? '')) return parts[1]
    if (url.hostname === 'explorer.solana.com' && parts[0] === 'address' && candidate.test(parts[1] ?? ''))
      return parts[1]
  } catch {
    /* The entry is neither a mint nor a supported URL. */
  }
  return null
}

export function extractMint(input: string) {
  const value = input.trim().slice(0, 2048)
  const matches = new Set(
    value
      .split(/\s+/)
      .map((part) => mintFromAddressOrLink(part.replace(/^[([<]+|[),.>\]]+$/g, '')))
      .filter(Boolean),
  )
  return matches.size === 1 ? [...matches][0] : null
}

export function recordScan(
  state: ScannerState,
  scan: MarketScan,
  now: number,
): { state: ScannerState; opened?: PaperTrade } {
  const scans = [scan, ...state.scans.filter((entry) => entry.mint !== scan.mint)].slice(0, 50)
  const result = { ...state, scans, profile: addActivity(getProfile(state), 'scan', now) }
  const { preferences, trades } = state
  if (!preferences.autoPaper || !scan.pool || !Number.isFinite(scan.pool.priceUsd) || scan.pool.priceUsd <= 0)
    return { state: result }
  const unresolved = trades.filter((trade) => !trade.mark && trade.expiresAt >= now)
  if (unresolved.length >= 20 || unresolved.some((trade) => trade.mint === scan.mint)) return { state: result }
  const opened: PaperTrade = {
    id: `${scan.mint}:${now}`,
    mint: scan.mint,
    pool: scan.pool.address,
    symbol: scan.symbol,
    amountUsd: preferences.amountUsd,
    entry: scan.pool.priceUsd,
    openedAt: now,
    expiresAt: now + preferences.minutes * 60_000,
  }
  return {
    opened,
    state: { ...result, profile: addActivity(result.profile, 'paper', now), trades: [opened, ...trades].slice(0, 60) },
  }
}

export function settlePaper(trade: PaperTrade, mark: PaperMark): PaperTrade {
  if (
    trade.mark ||
    !Number.isFinite(mark.priceUsd) ||
    mark.priceUsd <= 0 ||
    !Number.isFinite(mark.markedAt) ||
    mark.markedAt > trade.expiresAt ||
    trade.expiresAt - mark.markedAt > 300_000 ||
    mark.markedAt < trade.openedAt
  )
    return trade
  return { ...trade, mark }
}

export function paperProfit(trade: PaperTrade) {
  if (!trade.mark) return null
  return trade.amountUsd * (trade.mark.priceUsd / trade.entry - 1)
}

export function tradeLinks(scan: MarketScan) {
  if (!candidate.test(scan.mint)) return []
  const sol = 'So11111111111111111111111111111111111111112'
  const buy = { label: 'Buy on Jupiter', url: `https://jup.ag/swap/${sol}-${scan.mint}` }
  const sell = { label: 'Sell on Jupiter', url: `https://jup.ag/swap/${scan.mint}-${sol}` }
  return scan.pumpFun
    ? [buy, sell, { label: 'Open on pump.fun', url: `https://pump.fun/coin/${scan.mint}` }]
    : [buy, sell]
}
