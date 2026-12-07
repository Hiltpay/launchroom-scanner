import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { useLocalSearchParams, useRouter } from 'expo-router'
import * as Notifications from 'expo-notifications'
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { executeWalletSignMessage } from '@/features/wallet/util/execute-wallet-sign-message'
import { fetchPaperMark, fetchScan } from '@/features/scanner/api'
import {
  extractMint,
  getProfile,
  paperProfit,
  poolDepth,
  recordScan,
  reviewTrade,
  settlePaper,
  toggleWatch,
  tradeLinks,
  type MarketScan,
  type PaperTrade,
  type Preferences,
} from '@/features/scanner/model'
import {
  allowPaperNotifications,
  cancelPaperTestReminder,
  resetPaperReminders,
  schedulePaperReminder,
  schedulePaperTestReminder,
} from '@/features/scanner/notifications'
import { readScanner, updateScanner } from '@/features/scanner/store'
import {
  Control,
  Glow,
  MarketScreen,
  PaperSummary,
  ProductNav,
  ProfileScreen,
  TokenChart,
  TradeReview,
  palette,
  type ProductTab,
} from '@/features/scanner/product'

const sampleMint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const colors = {
  bg: palette.background,
  card: palette.glass,
  border: palette.stroke,
  ink: palette.text,
  muted: palette.muted,
  green: palette.lime,
  dark: palette.deep,
  warning: palette.pink,
}
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumSignificantDigits: 6 })
const unknown = 'Unknown'
const durations = [1, 5, 15, 60, 240]

function age(timestamp: number | null, now: number) {
  if (!timestamp) return unknown
  const hours = (now - timestamp) / 3_600_000
  return hours >= 48
    ? `${number.format(hours / 24)} days`
    : hours >= 1
      ? `${number.format(hours)} hours`
      : `${Math.max(0, Math.floor(hours * 60))} min`
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

function Action({
  children,
  onPress,
  primary = false,
  disabled = false,
}: {
  children: ReactNode
  onPress: () => void
  primary?: boolean
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [style.button, primary && style.primary, (pressed || disabled) && style.dimmed]}
    >
      <Text style={[style.buttonText, primary && style.primaryText]}>{children}</Text>
    </Pressable>
  )
}

function Metric({ label, value, warning = false }: { label: string; value: string; warning?: boolean }) {
  return (
    <View style={style.metric}>
      <Text style={style.muted}>{label}</Text>
      <Text style={[style.metricValue, warning && style.warning]}>{value}</Text>
    </View>
  )
}

export default function ScannerScreen() {
  const [state, setState] = useState(readScanner)
  const [tab, setTab] = useState<ProductTab>('market')
  const [paperFilter, setPaperFilter] = useState<'All' | 'Open' | 'Settled'>('All')
  const [paperSettings, setPaperSettings] = useState(false)
  const [reviewId, setReviewId] = useState<string>()
  const [scanFilter, setScanFilter] = useState('')
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const router = useRouter()
  const [input, setInput] = useState('')
  const [amount, setAmount] = useState(() => String(readScanner().preferences.amountUsd))
  const [scan, setScan] = useState<MarketScan>()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [signing, setSigning] = useState(false)
  const [camera, setCamera] = useState(false)
  const [permission, requestCamera] = useCameraPermissions()
  const [now, setNow] = useState(Date.now)
  const activeScan = useRef(false)
  const seeingQr = useRef(false)
  const marking = useRef(false)
  const nextMarkCheck = useRef(new Map<string, number>())
  const {
    mint: incomingMint,
    sharedAt,
    shareError,
  } = useLocalSearchParams<{ mint?: string; sharedAt?: string; shareError?: string }>()
  const usedIntent = useRef<string | undefined>(undefined)
  const wallet = useMobileWallet()
  const { cluster } = useAppCluster()
  const walletAddress = wallet.account ? String(wallet.account.address) : undefined

  const refreshPaper = useCallback(async () => {
    if (marking.current) return
    const clock = Date.now()
    setNow(clock)
    const due = readScanner()
      .trades.filter(
        (trade) =>
          !trade.mark &&
          trade.expiresAt <= clock &&
          clock - trade.expiresAt < 30 * 86_400_000 &&
          (nextMarkCheck.current.get(trade.id) ?? 0) <= clock,
      )
      .slice(0, 4)
    if (!due.length) return
    marking.current = true
    try {
      const marks = await Promise.all(
        due.map(async (trade) => {
          nextMarkCheck.current.set(trade.id, clock + 120_000)
          try {
            return [trade.id, await fetchPaperMark(trade)] as const
          } catch {
            return [trade.id, null] as const
          }
        }),
      )
      const byTrade = new Map(marks)
      const next = updateScanner((current) => ({
        ...current,
        trades: current.trades.map((trade) => {
          const mark = byTrade.get(trade.id)
          if (!mark) return trade
          nextMarkCheck.current.delete(trade.id)
          return settlePaper(trade, mark)
        }),
      }))
      setState(next)
    } finally {
      marking.current = false
    }
  }, [])

  useEffect(() => {
    void refreshPaper()
    const interval = setInterval(() => void refreshPaper(), 15_000)
    const foreground = AppState.addEventListener('change', (value) => {
      if (value === 'active') void refreshPaper()
    })
    const showPaper = (response: Notifications.NotificationResponse | null) => {
      const type = response?.notification.request.content.data?.type
      if (type === 'paper-trade' || type === 'paper-trade-test') {
        setTab('paper')
        scroll.current?.scrollTo({ y: 0, animated: false })
        Notifications.clearLastNotificationResponse()
      }
    }
    const reminder = Notifications.addNotificationResponseReceivedListener(showPaper)
    void Notifications.getLastNotificationResponseAsync()
      .then(showPaper)
      .catch(() => undefined)
    return () => {
      clearInterval(interval)
      foreground.remove()
      reminder.remove()
    }
  }, [refreshPaper])

  const runScan = useCallback(async (value: string) => {
    if (activeScan.current) return
    const mint = extractMint(value)
    if (!mint) {
      setStatus('Paste one Solana mint, or a supported token link.')
      return
    }
    activeScan.current = true
    setBusy(true)
    setStatus('')
    setInput(mint)
    setScan(undefined)
    try {
      const result = await fetchScan(mint)
      if (result.mint !== mint) throw new Error('The scanner returned a different mint.')
      let opened: PaperTrade | undefined
      const next = updateScanner((current) => {
        const recorded = recordScan(current, result, Date.now())
        opened = recorded.opened
        return recorded.state
      })
      setState(next)
      setScan(result)
      if (opened) {
        const trade: PaperTrade = opened
        const announcement = `Paper trade opened at ${usd.format(trade.amountUsd)}.`
        setStatus(announcement)
        if (next.preferences.notifications) {
          try {
            if (!(await schedulePaperReminder(trade))) setStatus(`${announcement} Android reminders are off.`)
          } catch {
            setStatus(`${announcement} The reminder could not be scheduled.`)
          }
        }
      } else if (next.preferences.autoPaper && !result.pool) {
        setStatus('Paper trade skipped. CoinGecko has no pool with a usable price and liquidity.')
      }
    } catch (error) {
      setStatus(message(error))
    } finally {
      activeScan.current = false
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if ((!incomingMint && !shareError) || usedIntent.current === sharedAt) return
    const handle = setTimeout(() => {
      usedIntent.current = sharedAt
      setTab('scan')
      if (incomingMint) void runScan(incomingMint)
      else setStatus('The shared text needs one Solana mint or a supported token link.')
    }, 0)
    return () => clearTimeout(handle)
  }, [incomingMint, runScan, shareError, sharedAt])

  function changePreferences(update: Partial<Preferences>) {
    setState(updateScanner((current) => ({ ...current, preferences: { ...current.preferences, ...update } })))
  }

  async function openCamera() {
    try {
      const allowed = permission?.granted || (await requestCamera()).granted
      if (!allowed) {
        setStatus('Camera access is off. You can still paste a mint or token link.')
        return
      }
      seeingQr.current = false
      setCamera(true)
    } catch (error) {
      setStatus(message(error))
    }
  }

  async function signScan() {
    if (!scan || !walletAddress || signing) return
    const snapshot = scan
    setSigning(true)
    try {
      const payload = [
        'LaunchRoom scan receipt',
        'This message does not authorize a trade.',
        `Wallet: ${walletAddress}`,
        `Network: ${cluster.id}`,
        `Solana mint: ${snapshot.mint}`,
        `Scanned: ${new Date(snapshot.scannedAt).toISOString()}`,
        `CoinGecko pool: ${snapshot.pool?.address ?? 'Unavailable'}`,
        `Reference USD: ${snapshot.pool?.priceUsd ?? 'Unavailable'}`,
      ].join('\n')
      const signature = await executeWalletSignMessage({ text: payload, signMessages: wallet.signMessages })
      const withReceipt = {
        ...snapshot,
        walletReceipt: { address: walletAddress, cluster: cluster.id, message: payload, signature },
      }
      const next = updateScanner((current) => ({
        ...current,
        scans: current.scans.map((item) =>
          item.mint === snapshot.mint && item.scannedAt === snapshot.scannedAt ? withReceipt : item,
        ),
      }))
      setState(next)
      setScan((current) =>
        current?.mint === snapshot.mint && current.scannedAt === snapshot.scannedAt ? withReceipt : current,
      )
      setStatus('Scan receipt signed and saved on this device.')
    } catch (error) {
      setStatus(message(error))
    } finally {
      setSigning(false)
    }
  }

  async function shareScan(snapshot: MarketScan) {
    const pool = snapshot.pool
    const attribution =
      snapshot.source === 'geckoterminal' ? 'Data by GeckoTerminal (CoinGecko)' : 'Data by CoinGecko API'
    await Share.share({
      message: [
        `LaunchRoom scan · ${snapshot.name} (${snapshot.symbol})`,
        snapshot.mint,
        pool
          ? `Reference: ${price.format(pool.priceUsd)} · Pool liquidity: ${usd.format(pool.liquidityUsd)}`
          : 'No priced pool found',
        `Scanned ${new Date(snapshot.scannedAt).toISOString()}`,
        attribution,
      ].join('\n'),
    })
  }

  function openLink(url: string) {
    void Linking.openURL(url).catch((error) => setStatus(message(error)))
  }

  function selectTab(next: ProductTab) {
    setTab(next)
    setStatus('')
    if (next !== 'scan') setCamera(false)
    scroll.current?.scrollTo({ y: 0, animated: false })
  }

  function openScan(mint: string) {
    selectTab('scan')
    void runScan(mint)
  }

  const pool = scan?.pool
  const profile = getProfile(state)
  const watch = scan && profile.watchlist.some(({ mint }) => mint === scan.mint)
  const filteredScans = state.scans.filter((item) =>
    [item.symbol, item.name, item.mint].some((field) => field.toLowerCase().includes(scanFilter.trim().toLowerCase())),
  )
  const visibleTrades = state.trades.filter(
    ({ mark }) => paperFilter === 'All' || (paperFilter === 'Settled' ? !!mark : !mark),
  )
  return (
    <SafeAreaView style={style.screen} edges={['top', 'bottom']}>
      <Glow />
      <View style={style.brand}>
        <Image
          source={require('../../assets/images/launchroom.png')}
          style={style.brandIcon}
          accessibilityIgnoresInvertColors
        />
        <Text style={style.brandText}>LaunchRoom</Text>
        <Pressable
          style={style.wallet}
          accessibilityRole="button"
          accessibilityLabel="Open wallet"
          onPress={() => router.push('/wallet')}
        >
          <Ionicons name="wallet-outline" color={palette.purple} size={20} />
        </Pressable>
      </View>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={style.content}>
        {status ? (
          <Text accessibilityLiveRegion="polite" style={style.status}>
            {status}
          </Text>
        ) : null}
        {tab === 'market' && (
          <MarketScreen state={state} now={now} openScan={() => selectTab('scan')} scanToken={openScan} />
        )}
        {tab === 'profile' && (
          <ProfileScreen
            state={state}
            now={now}
            saveName={(name) =>
              setState(updateScanner((current) => ({ ...current, profile: { ...getProfile(current), name } })))
            }
            openWallet={() => router.push('/wallet')}
            settings={() => router.push('/settings')}
            openToken={({ mint }) => openScan(mint)}
            removeToken={(token) => setState(updateScanner((current) => toggleWatch(current, token)))}
          />
        )}
        {tab === 'scan' && (
          <>
            <Text style={style.eyebrow}>TOKEN INTELLIGENCE</Text>
            <Text style={style.title}>Scan a token</Text>
            <TextInput
              value={input}
              onChangeText={setInput}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Solana token mint or link"
              onSubmitEditing={() => void runScan(input)}
              style={style.input}
              placeholder="Solana mint or token link"
              placeholderTextColor={colors.muted}
            />
            <View style={style.row}>
              <Action primary disabled={busy || signing} onPress={() => void runScan(input)}>
                {busy ? 'Scanning…' : 'Scan token'}
              </Action>
              <Action disabled={busy || signing} onPress={() => void openCamera()}>
                {camera ? 'QR camera open' : 'Scan QR'}
              </Action>
              {!scan && (
                <Action disabled={busy} onPress={() => void runScan(sampleMint)}>
                  Try BONK
                </Action>
              )}
            </View>
            {camera && (
              <View style={style.card}>
                <CameraView
                  style={style.camera}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={({ data }) => {
                    if (seeingQr.current) return
                    seeingQr.current = true
                    setCamera(false)
                    void runScan(data)
                  }}
                />
                <Action onPress={() => setCamera(false)}>Close camera</Action>
              </View>
            )}
            {busy && <ActivityIndicator color={colors.green} accessibilityLabel="Loading CoinGecko data" />}
            {scan && (
              <>
                <View style={style.card}>
                  <View style={style.row}>
                    <Text style={style.symbol} numberOfLines={1}>
                      {scan.symbol}
                    </Text>
                    <Text style={style.muted}>{scan.name}</Text>
                    <Control
                      text={watch ? 'Saved' : 'Watch'}
                      icon={watch ? 'bookmark' : 'bookmark-outline'}
                      selected={!!watch}
                      onPress={() =>
                        setState(
                          updateScanner((current) =>
                            toggleWatch(current, {
                              mint: scan.mint,
                              name: scan.name,
                              symbol: scan.symbol,
                              savedAt: Date.now(),
                            }),
                          ),
                        )
                      }
                    />
                  </View>
                  <Text style={style.address} selectable>
                    {scan.mint}
                  </Text>
                  <View style={style.metrics}>
                    <Metric label="Reference price" value={pool ? price.format(pool.priceUsd) : unknown} />
                    <Metric label="Pool liquidity" value={pool ? usd.format(pool.liquidityUsd) : unknown} />
                    <Metric label="Pool depth" value={poolDepth(scan)} warning={poolDepth(scan) === 'Thin'} />
                    <Metric label="Pool age" value={age(pool?.createdAt ?? null, scan.scannedAt)} />
                    <Metric
                      label="Pool sells · 1h"
                      value={pool?.sells1h != null ? number.format(pool.sells1h) : unknown}
                    />
                    <Metric
                      label="Top 10 holders"
                      value={scan.top10Pct == null ? unknown : `${number.format(scan.top10Pct)}%`}
                    />
                    <Metric
                      label="Holder count"
                      value={scan.holderCount == null ? unknown : number.format(scan.holderCount)}
                    />
                    <Metric
                      label="Mint authority"
                      value={
                        scan.mintAuthority === 'yes' ? 'Enabled' : scan.mintAuthority === 'no' ? 'Revoked' : unknown
                      }
                      warning={scan.mintAuthority !== 'no'}
                    />
                    <Metric
                      label="Freeze authority"
                      value={
                        scan.freezeAuthority === 'yes' ? 'Enabled' : scan.freezeAuthority === 'no' ? 'Revoked' : unknown
                      }
                      warning={scan.freezeAuthority !== 'no'}
                    />
                  </View>
                  <Text style={style.muted}>
                    Pool depth rates liquidity only. Deep starts at $100k, moderate at $25k.
                  </Text>
                  <Text
                    style={style.source}
                    onPress={() =>
                      openLink(
                        scan.source === 'geckoterminal'
                          ? 'https://www.geckoterminal.com/'
                          : 'https://www.coingecko.com/en/api',
                      )
                    }
                  >
                    {scan.source === 'geckoterminal' ? 'Data by GeckoTerminal (CoinGecko)' : 'Data by CoinGecko API'}
                  </Text>
                  <View style={style.row}>
                    <Action onPress={() => void shareScan(scan).catch((error) => setStatus(message(error)))}>
                      Share scan
                    </Action>
                    {walletAddress ? (
                      <Action disabled={signing || busy} onPress={() => void signScan()}>
                        {signing ? 'Waiting for wallet…' : scan.walletReceipt ? 'Sign again' : 'Sign scan receipt'}
                      </Action>
                    ) : (
                      <Action onPress={() => void wallet.connect().catch((error) => setStatus(message(error)))}>
                        Connect Solana wallet
                      </Action>
                    )}
                  </View>
                  {scan.walletReceipt && (
                    <Text style={style.muted}>Wallet-signed receipt saved · {scan.walletReceipt.cluster}</Text>
                  )}
                  <View style={style.row}>
                    {pool &&
                      tradeLinks(scan).map((link) => (
                        <Action key={link.label} onPress={() => openLink(link.url)}>
                          {link.label}
                        </Action>
                      ))}
                  </View>
                  {pool && (
                    <Text style={style.muted}>The selected provider shows its live quote and wallet approval.</Text>
                  )}
                </View>
                {pool && (
                  <TokenChart
                    key={scan.mint + pool.address}
                    mint={scan.mint}
                    pool={pool.address}
                    symbol={scan.symbol}
                  />
                )}
              </>
            )}
            {state.scans.length > 0 && (
              <View style={style.card}>
                <Text style={style.section}>Scan history</Text>
                <TextInput
                  style={style.input}
                  value={scanFilter}
                  onChangeText={setScanFilter}
                  placeholder="Filter scans"
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Filter scan history"
                />
                {filteredScans.length === 0 && <Text style={style.muted}>No matching scans.</Text>}
                {filteredScans.map((item) => (
                  <Pressable
                    key={item.mint}
                    accessibilityRole="button"
                    onPress={() => {
                      setScan(item)
                      setInput(item.mint)
                      setStatus('')
                      scroll.current?.scrollTo({ y: 0, animated: true })
                    }}
                    style={style.history}
                  >
                    <Text style={style.buttonText}>
                      {item.symbol} · {item.name}
                    </Text>
                    <Text style={style.muted}>{new Date(item.scannedAt).toLocaleString()}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </>
        )}
        {tab === 'paper' && (
          <>
            <Text style={style.eyebrow}>PRACTICE PORTFOLIO</Text>
            <Text style={style.title}>Paper trades</Text>
            <PaperSummary trades={state.trades} />
            <Control
              text={paperSettings ? 'Hide trade settings' : 'Trade settings'}
              icon="options-outline"
              onPress={() => setPaperSettings(!paperSettings)}
            />
            {paperSettings && (
              <View style={style.card}>
                <View style={style.setting}>
                  <Text style={style.buttonText}>Start a paper trade on scan</Text>
                  <Switch
                    accessibilityLabel="Start a paper trade on scan"
                    value={state.preferences.autoPaper}
                    onValueChange={(value) => changePreferences({ autoPaper: value })}
                  />
                </View>
                <Text style={style.muted}>Simulated order size in USD</Text>
                <View style={style.row}>
                  <TextInput
                    keyboardType="decimal-pad"
                    accessibilityLabel="Simulated order size in USD"
                    value={amount}
                    onChangeText={setAmount}
                    style={[style.input, style.amount]}
                  />
                  <Action
                    onPress={() => {
                      const parsed = Number(amount)
                      if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || parsed < 1 || parsed > 100_000) {
                        setStatus('Use an amount from $1 to $100,000.')
                        return
                      }
                      changePreferences({ amountUsd: parsed })
                      setStatus(`Paper order size saved at ${usd.format(parsed)}.`)
                    }}
                  >
                    Save size
                  </Action>
                </View>
                <Text style={style.muted}>Paper window</Text>
                <View style={style.row}>
                  {durations.map((minutes) => (
                    <Action
                      key={minutes}
                      primary={state.preferences.minutes === minutes}
                      onPress={() => changePreferences({ minutes })}
                    >
                      {minutes >= 60 ? `${minutes / 60} hr` : `${minutes} min`}
                    </Action>
                  ))}
                </View>
                <View style={style.setting}>
                  <Text style={style.buttonText}>Remind me when the window ends</Text>
                  <Switch
                    accessibilityLabel="Paper trade reminders"
                    value={state.preferences.notifications}
                    onValueChange={(value) => {
                      void (async () => {
                        const allowed = value && (await allowPaperNotifications())
                        changePreferences({ notifications: allowed })
                        await resetPaperReminders(allowed ? readScanner().trades : [])
                        if (!allowed) await cancelPaperTestReminder()
                        if (value && !allowed) setStatus('Android notification permission is off.')
                      })().catch((error) => setStatus(message(error)))
                    }}
                  />
                </View>
                {state.preferences.notifications && Platform.OS === 'android' && Platform.Version >= 31 && (
                  <>
                    <Action
                      onPress={() => {
                        void Notifications.requestExactAlarmPermissionsAsync()
                          .then(async ({ granted }) => {
                            if (granted) await resetPaperReminders(readScanner().trades)
                            setStatus(
                              granted
                                ? 'Exact paper reminders are enabled.'
                                : 'Android may deliver paper reminders after the window ends.',
                            )
                          })
                          .catch((error) => setStatus(message(error)))
                      }}
                    >
                      Allow exact reminders
                    </Action>
                    <Text style={style.muted}>Android may delay reminders unless you allow exact timing.</Text>
                  </>
                )}
                {state.preferences.notifications && (
                  <Action
                    onPress={() => {
                      void schedulePaperTestReminder()
                        .then((scheduled) =>
                          setStatus(
                            scheduled
                              ? 'Test reminder scheduled for one minute from now.'
                              : 'Android notification permission is off.',
                          ),
                        )
                        .catch((error) => setStatus(message(error)))
                    }}
                  >
                    Send test reminder
                  </Action>
                )}
              </View>
            )}
            <Text style={style.muted}>
              Paper results use the original pool’s last completed one-minute candle at the end of the window. Fees and
              slippage are excluded.
            </Text>
            <Text style={style.section}>Trade history</Text>
            <View style={style.row}>
              {(['All', 'Open', 'Settled'] as const).map((filter) => (
                <Control
                  key={filter}
                  text={filter}
                  selected={paperFilter === filter}
                  onPress={() => setPaperFilter(filter)}
                />
              ))}
            </View>
            {visibleTrades.length === 0 && (
              <Text style={style.muted}>
                {state.trades.length === 0
                  ? 'Scan a priced token to start your first paper trade.'
                  : 'No trades match this filter.'}
              </Text>
            )}
            {visibleTrades.map((trade) => {
              const pnl = paperProfit(trade)
              const remaining = trade.expiresAt - now
              return (
                <View key={trade.id} style={style.card}>
                  <View style={style.setting}>
                    <Text style={style.section}>{trade.symbol}</Text>
                    <Text style={[style.metricValue, pnl != null && pnl < 0 && style.warning]}>
                      {pnl == null
                        ? remaining > 0
                          ? `${Math.ceil(remaining / 60_000)} min left`
                          : 'Awaiting exit price'
                        : `${pnl >= 0 ? '+' : ''}${usd.format(pnl)}`}
                    </Text>
                  </View>
                  <Text style={style.muted}>
                    {usd.format(trade.amountUsd)} simulated · Entry {price.format(trade.entry)}
                  </Text>
                  <Text style={style.muted}>{new Date(trade.openedAt).toLocaleString()}</Text>
                  {trade.mark && (
                    <Text style={style.muted}>
                      Exit {price.format(trade.mark.priceUsd)} · {new Date(trade.mark.markedAt).toLocaleTimeString()}
                    </Text>
                  )}
                  {trade.mark && (
                    <Control
                      text={reviewId === trade.id ? 'Close review' : trade.review ? 'Edit review' : 'Rate trade'}
                      icon="star-outline"
                      onPress={() => setReviewId(reviewId === trade.id ? undefined : trade.id)}
                    />
                  )}
                  {reviewId === trade.id && (
                    <TradeReview
                      key={trade.id}
                      trade={trade}
                      save={(rating, note) => {
                        setState(updateScanner((current) => reviewTrade(current, trade.id, rating, note, Date.now())))
                        setReviewId(undefined)
                        setStatus('Practice review saved.')
                      }}
                    />
                  )}
                  {trade.review && reviewId !== trade.id && (
                    <Text style={style.muted}>
                      {trade.review.rating}/5 · {trade.review.note || 'Reviewed'}
                    </Text>
                  )}
                </View>
              )
            })}
          </>
        )}
      </ScrollView>
      <ProductNav tab={tab} select={selectTab} />
    </SafeAreaView>
  )
}

const style = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 17, paddingTop: 10, paddingBottom: 22, gap: 13 },
  brand: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8, gap: 9, alignItems: 'center' },
  brandIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: '#2f2446' },
  brandText: { color: colors.ink, fontWeight: '900', fontSize: 21, flex: 1, letterSpacing: -0.5 },
  wallet: {
    minWidth: 43,
    minHeight: 41,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: '#231a38',
    borderRadius: 14,
  },
  eyebrow: { color: palette.purple, fontWeight: '800', letterSpacing: 1.6, fontSize: 11 },
  title: { color: colors.ink, fontSize: 40, fontWeight: '900', letterSpacing: -1.8 },
  input: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    minHeight: 50,
    backgroundColor: colors.card,
    color: colors.ink,
    fontSize: 16,
  },
  amount: { minWidth: 104, flexGrow: 1 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  button: {
    minHeight: 45,
    justifyContent: 'center',
    paddingHorizontal: 13,
    borderRadius: 13,
    backgroundColor: '#201a34',
    borderColor: colors.border,
    borderWidth: 1,
  },
  buttonText: { color: colors.ink, fontSize: 14, fontWeight: '700' },
  primary: { backgroundColor: colors.green, borderColor: colors.green },
  primaryText: { color: colors.dark },
  dimmed: { opacity: 0.6 },
  camera: { height: 270, borderRadius: 10, overflow: 'hidden' },
  card: {
    backgroundColor: '#19172be8',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 23,
    padding: 14,
    gap: 12,
  },
  section: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  symbol: { color: colors.ink, fontSize: 24, fontWeight: '800', flexShrink: 1 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18, flexShrink: 1 },
  address: { color: colors.muted, fontSize: 12, fontFamily: 'monospace' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { width: '47%', paddingVertical: 8, gap: 2, flexGrow: 1 },
  metricValue: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  warning: { color: colors.warning },
  source: { color: colors.green, textDecorationLine: 'underline', fontSize: 13 },
  setting: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  history: { gap: 2, paddingVertical: 7 },
  status: { color: colors.ink, backgroundColor: colors.card, padding: 12, borderRadius: 9, lineHeight: 20 },
})
