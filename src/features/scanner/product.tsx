import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import Svg, { Defs, LinearGradient, RadialGradient, Line, Path, Rect, Stop } from 'react-native-svg'
import { fetchChart, fetchMarket } from './api'
import {
  getProfile,
  marketMood,
  paperStats,
  practiceGoals,
  practiceProgress,
  type Candle,
  type ChartRange,
  type PaperTrade,
  type ScannerState,
  type WatchToken,
} from './model'

export const palette = {
  background: '#0b0b16',
  glass: '#161527',
  stroke: '#333052',
  text: '#faf8ff',
  muted: '#aea9c8',
  purple: '#bc9bff',
  lime: '#c6f985',
  pink: '#ff9cb8',
  gold: '#ffd79a',
  violet: '#332350',
  deep: '#1b102d',
}
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumSignificantDigits: 5 })
const money = (v: number) => (v < 0 ? '−' : '+') + usd.format(Math.abs(v))
const pct = (v: number) => (v > 0 ? '+' : '') + v.toFixed(1) + '%'

export type ProductTab = 'market' | 'scan' | 'paper' | 'profile'
const navItems = [
  ['market', 'Market', 'pulse-outline'],
  ['scan', 'Scan', 'scan-outline'],
  ['paper', 'Paper', 'layers-outline'],
  ['profile', 'Profile', 'person-outline'],
] as const
type Icon = keyof typeof Ionicons.glyphMap

export function Glow() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="520" viewBox="0 0 420 520" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="screen-violet" cx="90%" cy="8%" rx="76%" ry="66%">
            <Stop offset="0" stopColor="#54267e" stopOpacity=".72" />
            <Stop offset="1" stopColor="#241343" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="screen-blue" cx="5%" cy="55%" rx="75%" ry="55%">
            <Stop offset="0" stopColor="#233465" stopOpacity=".42" />
            <Stop offset="1" stopColor="#15142a" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="420" height="520" fill="url(#screen-violet)" />
        <Rect x="0" y="0" width="420" height="520" fill="url(#screen-blue)" />
      </Svg>
    </View>
  )
}

export function Glass({ children, featured = false }: { children: ReactNode; featured?: boolean }) {
  return (
    <View style={[s.glass, featured && s.featured]}>
      {featured && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
            <Defs>
              <LinearGradient id="glass-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0" stopColor="#553589" stopOpacity=".62" />
                <Stop offset=".58" stopColor="#261b49" stopOpacity=".82" />
                <Stop offset="1" stopColor="#18152c" stopOpacity=".90" />
              </LinearGradient>
            </Defs>
            <Rect width="100" height="100" fill="url(#glass-gradient)" />
          </Svg>
        </View>
      )}
      {children}
    </View>
  )
}

export function Control({
  text,
  icon,
  onPress,
  selected,
}: {
  text: string
  icon?: Icon
  onPress: () => void
  selected?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => [s.control, selected && s.controlOn, pressed && s.pressed]}
    >
      {icon && <Ionicons name={icon} size={17} color={selected ? palette.deep : palette.purple} />}
      <Text style={[s.controlText, selected && s.controlTextOn]}>{text}</Text>
    </Pressable>
  )
}

export function ProductNav({ tab, select }: { tab: ProductTab; select: (tab: ProductTab) => void }) {
  return (
    <View style={s.nav}>
      {navItems.map(([name, label, icon]) => (
        <Pressable
          key={name}
          accessibilityRole="tab"
          accessibilityState={{ selected: name === tab }}
          onPress={() => select(name)}
          style={({ pressed }) => [s.navItem, name === tab && s.navOn, pressed && s.pressed]}
        >
          <Ionicons name={icon} size={21} color={name === tab ? palette.lime : palette.muted} />
          <Text style={[s.navText, name === tab && s.navTextOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
}

type GraphPoint = { at: number; value: number }
function Graph({ values, candles }: { values: GraphPoint[]; candles?: Candle[] }) {
  const width = 336
  const height = 116
  const left = 5
  const right = width - 5
  const top = 7
  const bottom = height - 13
  const bounds = candles?.flatMap(({ high, low }) => [high, low]) ?? values.map(({ value }) => value)
  const high = Math.max(...bounds)
  const low = Math.min(...bounds)
  const spread = high - low || Math.max(1e-12, Math.abs(high) / 100)
  const x = (index: number) => left + (index * (right - left)) / Math.max(1, values.length - 1)
  const y = (value: number) => bottom - ((value - low) / spread) * (bottom - top)
  const line = values.map(({ value }, i) => (i ? 'L' : 'M') + x(i).toFixed(2) + ' ' + y(value).toFixed(2)).join(' ')
  const rising = values[values.length - 1].value >= values[0].value
  const tint = rising ? palette.lime : palette.pink
  const candleWidth = Math.max(2, Math.min(7, ((right - left) / values.length) * 0.6))
  return (
    <Svg width="100%" height={height} viewBox="0 0 336 116" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="chart-fill" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor={tint} stopOpacity=".34" />
          <Stop offset="1" stopColor={tint} stopOpacity=".0" />
        </LinearGradient>
      </Defs>
      {[top, (top + bottom) / 2, bottom].map((row) => (
        <Line
          key={row}
          x1={left}
          x2={right}
          y1={row}
          y2={row}
          stroke="#564e73"
          strokeOpacity=".65"
          strokeDasharray="3 6"
        />
      ))}
      {candles ? (
        candles.map((candle, i) => {
          const color = candle.close >= candle.open ? palette.lime : palette.pink
          return <ViewCandle key={candle.at} candle={candle} x={x(i)} y={y} color={color} width={candleWidth} />
        })
      ) : (
        <>
          <Path
            d={line + ' L ' + x(values.length - 1) + ' ' + bottom + ' L ' + left + ' ' + bottom + ' Z'}
            fill="url(#chart-fill)"
          />
          <Path d={line} fill="none" stroke={tint} strokeWidth="2.8" strokeLinejoin="round" strokeLinecap="round" />
        </>
      )}
    </Svg>
  )
}

function ViewCandle({
  candle,
  x,
  y,
  color,
  width,
}: {
  candle: Candle
  x: number
  y: (value: number) => number
  color: string
  width: number
}) {
  return (
    <>
      <Line x1={x} x2={x} y1={y(candle.high)} y2={y(candle.low)} stroke={color} strokeWidth="1.3" />
      <Rect
        x={x - width / 2}
        y={y(Math.max(candle.open, candle.close))}
        width={width}
        height={Math.max(2, Math.abs(y(candle.open) - y(candle.close)))}
        rx="1"
        fill={color}
      />
    </>
  )
}

export function TokenChart({ mint, pool, symbol }: { mint: string; pool: string; symbol: string }) {
  const [range, setRange] = useState<ChartRange>('24h')
  const [candlesMode, setCandlesMode] = useState(false)
  const result = useQuery({
    queryKey: ['scanner-chart', mint, pool, range],
    queryFn: () => fetchChart(mint, pool, range),
    staleTime: 90_000,
    retry: false,
  })
  const candles = result.data?.candles ?? []
  const points = candles.map(({ at, close }) => ({ at, value: close }))
  const change = points.length > 1 ? (points[points.length - 1].value / points[0].value - 1) * 100 : null
  const formatDate = (at: number) =>
    range === '7d'
      ? new Date(at).toLocaleDateString([], { weekday: 'short' })
      : new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return (
    <Glass>
      <View style={s.between}>
        <Text style={s.heading}>{symbol} price chart</Text>
        <Control
          text={candlesMode ? 'Line' : 'Candles'}
          icon={candlesMode ? 'trending-up' : 'stats-chart-outline'}
          onPress={() => setCandlesMode(!candlesMode)}
        />
      </View>
      <View style={s.wrap}>
        {(['1h', '24h', '7d'] as const).map((item) => (
          <Control key={item} text={item.toUpperCase()} selected={range === item} onPress={() => setRange(item)} />
        ))}
      </View>
      {points.length > 1 ? (
        <>
          <View style={s.between}>
            <Text style={s.value}>{price.format(points[points.length - 1].value)}</Text>
            {change !== null && (
              <Text style={[s.change, { color: change < 0 ? palette.pink : palette.lime }]}>{pct(change)}</Text>
            )}
          </View>
          <Graph values={points} candles={candlesMode ? candles : undefined} />
          <View style={s.between}>
            <Text style={s.muted}>{formatDate(points[0].at)}</Text>
            <Text style={s.muted}>{formatDate(points[points.length - 1].at)}</Text>
          </View>
          <Text style={s.muted}>
            Completed candles · Updated{' '}
            {new Date(result.data!.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </Text>
        </>
      ) : result.isPending ? (
        <ActivityIndicator color={palette.purple} accessibilityLabel="Loading price chart" />
      ) : (
        <View style={s.wrap}>
          <Text style={s.muted}>
            {result.isError
              ? 'Price chart temporarily unavailable.'
              : 'This pool has too few completed candles in this window.'}
          </Text>
          {result.isError && <Control text="Retry" onPress={() => void result.refetch()} />}
        </View>
      )}
    </Glass>
  )
}

export function MarketScreen({
  state,
  now,
  openScan,
  scanToken,
}: {
  state: ScannerState
  now: number
  openScan: () => void
  scanToken: (mint: string) => void
}) {
  const market = useQuery({ queryKey: ['scanner-market'], queryFn: fetchMarket, staleTime: 90_000, retry: false })
  const moves = market.data?.movers ?? []
  const mood = marketMood(moves)
  const profile = getProfile(state)
  const progress = practiceProgress(profile, now)
  const bias = mood.label === 'Bullish' ? palette.lime : mood.label === 'Bearish' ? palette.pink : palette.gold
  return (
    <>
      <View style={s.heroTitle}>
        <Text style={s.overline}>SOLANA MARKET</Text>
        <Text style={s.title}>Market pulse</Text>
      </View>
      <Glass featured>
        <View style={s.between}>
          <Text style={s.overline}>24H TRENDING POOL BREADTH</Text>
          <Ionicons name="pulse" size={24} color={palette.purple} />
        </View>
        <Text style={[s.marketValue, { color: bias }]}>
          {market.isPending ? 'Loading market…' : market.isError ? 'Feed unavailable' : mood.label}
        </Text>
        {!!mood.total && (
          <>
            <View style={s.breadth}>
              {[
                [mood.up, palette.lime],
                [mood.flat, '#9685ba'],
                [mood.down, palette.pink],
              ].map(([size, color]) =>
                size ? (
                  <View key={String(color)} style={{ flex: Number(size), backgroundColor: String(color) }} />
                ) : null,
              )}
            </View>
            <View style={s.between}>
              <Text style={[s.muted, { color: palette.lime }]}>{mood.up} rising</Text>
              <Text style={s.muted}>{mood.flat} flat</Text>
              <Text style={[s.muted, { color: palette.pink }]}>{mood.down} falling</Text>
            </View>
            <Text style={s.muted}>
              {mood.total} trending tokens · Median {pct(mood.median ?? 0)} · Updated{' '}
              {new Date(market.data!.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </>
        )}
        <Text style={s.muted}>Bullish or bearish when 60% of the sample moves beyond ±0.5% in one direction.</Text>
        {market.isError && <Control text="Refresh market" icon="refresh" onPress={() => void market.refetch()} />}
      </Glass>
      <View style={s.between}>
        <Control text="Scan a token" icon="scan-outline" selected onPress={openScan} />
        <Control text="Refresh" icon="refresh" onPress={() => void market.refetch()} />
      </View>
      <Glass>
        <View style={s.between}>
          <Text style={s.heading}>Daily practice</Text>
          <Text style={s.change}>{profile.points} XP</Text>
        </View>
        <Text style={s.muted}>
          {progress.today.length} of {practiceGoals.length} complete · {progress.streak}-day streak
        </Text>
        {practiceGoals.map((goal) => (
          <View key={goal.id} style={s.between}>
            <View style={s.inline}>
              <Ionicons
                name={progress.today.includes(goal.id) ? 'checkmark-circle' : 'ellipse-outline'}
                size={19}
                color={progress.today.includes(goal.id) ? palette.lime : palette.muted}
              />
              <Text style={s.label}>{goal.label}</Text>
            </View>
            <Text style={s.muted}>+{goal.points} XP</Text>
          </View>
        ))}
      </Glass>
      {moves.length > 0 && (
        <Glass>
          <View style={s.between}>
            <Text style={s.heading}>Trending on Solana</Text>
            <Text style={s.muted}>24H</Text>
          </View>
          {moves.slice(0, 8).map((item) => (
            <Pressable
              key={item.mint}
              accessibilityRole="button"
              accessibilityLabel={'Scan ' + item.symbol}
              onPress={() => scanToken(item.mint)}
              style={({ pressed }) => [s.listItem, pressed && s.pressed]}
            >
              <View style={s.inline}>
                <View style={s.token}>
                  <Text style={s.tokenText}>{item.symbol.slice(0, 2).toUpperCase()}</Text>
                </View>
                <View style={s.rowName}>
                  <Text style={s.label} numberOfLines={1}>
                    {item.symbol}
                  </Text>
                  <Text style={s.muted} numberOfLines={1}>
                    {item.name}
                  </Text>
                </View>
              </View>
              <View style={s.right}>
                <Text style={s.label}>{price.format(item.priceUsd)}</Text>
                <Text style={{ color: item.change < 0 ? palette.pink : palette.lime }}>{pct(item.change)}</Text>
              </View>
            </Pressable>
          ))}
          <Text style={s.muted}>
            {market.data?.source === 'geckoterminal' ? 'GeckoTerminal by CoinGecko' : 'CoinGecko API'}
          </Text>
        </Glass>
      )}
    </>
  )
}

export function PaperSummary({ trades }: { trades: PaperTrade[] }) {
  const stats = paperStats(trades)
  return (
    <Glass featured>
      <Text style={s.overline}>SIMULATED PERFORMANCE</Text>
      <Text style={[s.marketValue, { color: stats.total < 0 ? palette.pink : palette.lime }]}>
        {stats.settled ? money(stats.total) : '—'}
      </Text>
      <Text style={s.muted}>P&L across the paper trades saved on this device</Text>
      {stats.settled > 0 && <Graph values={stats.curve} />}
      <View style={s.between}>
        <Text style={s.label}>{stats.open} open</Text>
        <Text style={s.label}>{stats.settled} settled</Text>
        <Text style={s.label}>{stats.winRate == null ? '—' : (stats.winRate * 100).toFixed(0) + '%'} win rate</Text>
      </View>
    </Glass>
  )
}

export function TradeReview({ trade, save }: { trade: PaperTrade; save: (rating: number, note: string) => void }) {
  const [rating, setRating] = useState(trade.review?.rating ?? 0)
  const [note, setNote] = useState(trade.review?.note ?? '')
  return (
    <View style={s.review}>
      <Text style={s.label}>Review your decision</Text>
      <View style={s.wrap}>
        {[1, 2, 3, 4, 5].map((star) => (
          <Pressable
            key={star}
            accessibilityRole="button"
            accessibilityLabel={star + ' out of 5'}
            accessibilityState={{ selected: rating === star }}
            onPress={() => setRating(star)}
            style={s.star}
          >
            <Ionicons name={star <= rating ? 'star' : 'star-outline'} size={24} color={palette.gold} />
          </Pressable>
        ))}
      </View>
      <TextInput
        style={s.entry}
        accessibilityLabel="Paper review note"
        placeholder="What would you repeat or change?"
        placeholderTextColor={palette.muted}
        maxLength={240}
        multiline
        value={note}
        onChangeText={setNote}
      />
      {!!rating && <Control text="Save review" icon="checkmark" onPress={() => save(rating, note)} />}
    </View>
  )
}

export function ProfileScreen({
  state,
  now,
  saveName,
  openWallet,
  settings,
  openToken,
  removeToken,
}: {
  state: ScannerState
  now: number
  saveName: (name: string) => void
  openWallet: () => void
  settings: () => void
  openToken: (token: WatchToken) => void
  removeToken: (token: WatchToken) => void
}) {
  const profile = getProfile(state)
  const [name, setName] = useState(profile.name)
  const [edit, setEdit] = useState(false)
  const progress = practiceProgress(profile, now)
  const reviews = state.trades.filter((trade) => trade.review).length
  const milestones = [
    { label: 'First scan', icon: 'scan-outline', done: state.scans.length > 0 },
    { label: 'First review', icon: 'star-outline', done: reviews > 0 },
    {
      label: 'Three-day streak',
      icon: 'flame-outline',
      done: Object.keys(profile.days).some(
        (day) => practiceProgress(profile, new Date(day + 'T12:00:00').getTime()).streak >= 3,
      ),
    },
  ] as const
  return (
    <>
      <View style={s.heroTitle}>
        <Text style={s.overline}>YOUR WORKSPACE</Text>
        <Text style={s.title}>Profile</Text>
      </View>
      <Glass featured>
        <View style={s.between}>
          <View style={s.inline}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{profile.name.slice(0, 2).toUpperCase()}</Text>
            </View>
            <View style={s.rowName}>
              <Text style={s.heading} numberOfLines={1}>
                {profile.name}
              </Text>
              <Text style={s.muted}>
                {progress.title} · Level {progress.level}
              </Text>
            </View>
          </View>
          <Control
            text={edit ? 'Cancel' : 'Edit'}
            icon="create-outline"
            onPress={() => {
              setName(profile.name)
              setEdit(!edit)
            }}
          />
        </View>
        {edit && (
          <View style={s.wrap}>
            <TextInput
              accessibilityLabel="Profile display name"
              style={[s.entry, s.nameEntry]}
              value={name}
              onChangeText={setName}
              maxLength={28}
              placeholder="Display name"
              placeholderTextColor={palette.muted}
            />
            <Control
              text="Save"
              selected
              onPress={() => {
                if (name.trim()) {
                  saveName(name.trim())
                  setEdit(false)
                }
              }}
            />
          </View>
        )}
        <View style={s.progress}>
          <View style={{ backgroundColor: palette.lime, width: (profile.points % 100) + '%' }} />
        </View>
        <View style={s.between}>
          <Text style={s.label}>{profile.points} XP</Text>
          <Text style={s.muted}>{progress.remaining} XP to next level</Text>
        </View>
      </Glass>
      <Glass>
        <View style={s.between}>
          <Text style={s.heading}>Milestones</Text>
          <Text style={s.muted}>
            {milestones.filter(({ done }) => done).length} / {milestones.length}
          </Text>
        </View>
        {milestones.map(({ label, icon, done }) => (
          <View key={label} style={s.between}>
            <View style={s.inline}>
              <Ionicons name={icon} size={21} color={done ? palette.lime : palette.purple} />
              <Text style={s.label}>{label}</Text>
            </View>
            <Text style={s.muted}>{done ? 'Unlocked' : 'Locked'}</Text>
          </View>
        ))}
        <Text style={s.muted}>Earn XP for scanning, practising and reviewing. Paper gains carry no extra XP.</Text>
      </Glass>
      <Glass>
        <Text style={s.heading}>Watchlist</Text>
        {!profile.watchlist.length && <Text style={s.muted}>Save a token from its scan to follow it here.</Text>}
        {profile.watchlist.map((token) => (
          <View key={token.mint} style={s.between}>
            <Pressable accessibilityRole="button" onPress={() => openToken(token)} style={s.rowName}>
              <Text style={s.label}>{token.symbol}</Text>
              <Text style={s.muted}>{token.name}</Text>
            </Pressable>
            <Control text="Remove" onPress={() => removeToken(token)} />
          </View>
        ))}
      </Glass>
      <Glass>
        <Text style={s.heading}>Account</Text>
        <Text style={s.muted}>Your profile, watchlist and reviews are saved on this device.</Text>
        <View style={s.wrap}>
          <Control text="Wallet" icon="wallet-outline" onPress={openWallet} />
          <Control text="Settings" icon="settings-outline" onPress={settings} />
        </View>
      </Glass>
    </>
  )
}

const s = StyleSheet.create({
  glass: {
    backgroundColor: '#19172be8',
    padding: 17,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: palette.stroke,
    overflow: 'hidden',
    gap: 13,
  },
  featured: { borderColor: '#6c548c', backgroundColor: '#2d1f4b' },
  heroTitle: { gap: 3, paddingTop: 8 },
  overline: { fontSize: 10, fontWeight: '800', letterSpacing: 1.9, color: '#d4baf9' },
  title: { color: palette.text, fontWeight: '900', fontSize: 42, letterSpacing: -2.2 },
  heading: { fontSize: 20, fontWeight: '800', color: palette.text, flexShrink: 1, letterSpacing: -0.45 },
  marketValue: { fontSize: 34, fontWeight: '900', letterSpacing: -1.3 },
  value: { fontSize: 23, fontWeight: '800', color: palette.text },
  change: { color: palette.lime, fontSize: 14, fontWeight: '800' },
  label: { color: palette.text, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  muted: { color: palette.muted, fontSize: 12, lineHeight: 18, flexShrink: 1 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 11, flexShrink: 1 },
  right: { alignItems: 'flex-end' },
  rowName: { flexShrink: 1, minWidth: 34 },
  control: {
    minHeight: 43,
    borderRadius: 14,
    backgroundColor: '#241d3a',
    borderColor: '#483968',
    borderWidth: 1,
    paddingHorizontal: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
  },
  controlOn: { backgroundColor: palette.lime, borderColor: '#daffa9' },
  controlText: { fontWeight: '800', color: palette.text, fontSize: 13 },
  controlTextOn: { color: palette.deep },
  pressed: { opacity: 0.68 },
  nav: {
    marginHorizontal: 12,
    marginBottom: 5,
    backgroundColor: '#1b172eea',
    borderColor: '#40365e',
    borderWidth: 1,
    borderRadius: 22,
    padding: 5,
    flexDirection: 'row',
  },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 50, borderRadius: 16 },
  navOn: { backgroundColor: '#383052' },
  navText: { color: palette.muted, fontSize: 10, fontWeight: '800' },
  navTextOn: { color: palette.lime },
  breadth: { flexDirection: 'row', gap: 3, height: 9, overflow: 'hidden', borderRadius: 8 },
  listItem: {
    borderTopColor: '#40365f',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 9,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  token: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: palette.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tokenText: { color: palette.purple, fontWeight: '900', fontSize: 12 },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: '#674695',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: palette.text, fontSize: 21, fontWeight: '900' },
  progress: { height: 7, borderRadius: 9, overflow: 'hidden', flexDirection: 'row', backgroundColor: '#4a395f' },
  entry: {
    color: palette.text,
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: '#463b65',
    backgroundColor: '#191527',
    minHeight: 43,
  },
  nameEntry: { flex: 1 },
  review: { gap: 6, paddingTop: 8 },
  star: { minWidth: 36, minHeight: 38, alignItems: 'center', justifyContent: 'center' },
})
