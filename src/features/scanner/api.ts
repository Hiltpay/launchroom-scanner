import type { ChartRange, MarketOverview, MarketScan, PaperMark, PaperTrade, PriceChart } from './model'

const base = (process.env.EXPO_PUBLIC_SCANNER_API_URL || 'http://10.0.2.2:4365').replace(/\/+$/, '')

async function request<T>(path: string, params: Record<string, string>): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    const response = await fetch(`${base}${path}?${new URLSearchParams(params)}`, { signal: controller.signal })
    const body = await response.json()
    if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'The scanner is unavailable.')
    return body as T
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.message === 'Network request failed')) {
      throw new Error('Could not reach the scanner backend. Check your connection.')
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function fetchScan(mint: string) {
  return request<MarketScan>('/api/scan', { mint })
}

export function fetchMarket() {
  return request<MarketOverview>('/api/market', {})
}

export function fetchChart(mint: string, pool: string, range: ChartRange) {
  return request<PriceChart>('/api/chart', { mint, pool, range })
}

export async function fetchPaperMark(trade: PaperTrade) {
  const { mark } = await request<{ mark: PaperMark | null }>('/api/paper-mark', {
    mint: trade.mint,
    pool: trade.pool,
    expiresAt: String(trade.expiresAt),
  })
  return mark
}
