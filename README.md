# LaunchRoom Scanner

LaunchRoom Scanner is a native Android app for the Solana Seeker. Follow a sample of trending Solana pools, scan a mint, chart the selected pool, and practise with timed paper positions. This app starts from Solana Mobile's official Expo Kit Wallet template.

**[Download LaunchRoom Scanner v0.2.0 for Seeker (signed ARM64 APK)](https://launchroom.net/scanner-mobile/downloads/a62c8b98fd4345edbd8f53de360cdf2b/launchroom-scanner-v0.2.0.apk)**

APK SHA-256: `538776489e6d7746865e36798d21e66f009a12d56d6ace618186c547be24f7ec`

## Screenshots

These screens show the companion browser preview with its labelled example dataset. The APK runs the native Android interface.

<img src="docs/screenshots/market-browser.png" alt="Browser preview of Market Pulse in example mode" width="275"> <img src="docs/screenshots/paper-browser.png" alt="Browser preview of the paper journal in example mode" width="275">

## Built for Long Tail

This repository contains the standalone native app built during the December 2026 Long Tail hackathon. The new work includes Android QR scanning and sharing, Market Pulse, pool charting, paper-position reminders, the practice journal and progression, and Mobile Wallet Adapter scan receipts. It is a separate build from the existing LaunchRoom Telegram scanner.

## Market and practice

- Market Pulse uses up to 12 unique base tokens from the trending-pools feed. It needs at least five tokens. Bullish and bearish mean at least 60% of that sample moved more than 0.5% in the same direction over 24 hours. Moves within ±0.5% count as flat.
- A token scan includes a pool-depth rating based on reported liquidity. Thin is below $25,000, moderate is $25,000 to below $100,000, and deep is $100,000 or more. The rating covers liquidity only.
- Pool charts show completed intervals and support a close-price line or candles for 1 hour, 24 hours, and 7 days.
- The paper journal tracks settled P&L, an equity curve, trade status, and personal reviews. Rate a closed decision from one to five stars and add a note.
- An on-device profile keeps a display name, watchlist, XP, daily goals, a streak, and milestones. The first scan, opened paper trade and saved trade review each day can earn XP. P&L never affects XP.

## Scan and paper trade

1. Paste a Solana mint or supported token link, scan a QR code, or share a token link to LaunchRoom Scanner from another app.
2. Review the token price, selected pool liquidity, trading activity, and available authority and holder data. Scans can be saved on the phone and shared as text.
3. Set a paper amount and duration. With automatic paper trades enabled, each eligible scan opens a simulated position. A second scan of the same mint leaves an active position intact.
4. Enable paper reminders to get a local notification when the window ends. On Android 12 or later, use **Allow exact reminders** before opening a paper position if you want to test timing at the deadline. Android can delay reminders when exact timing is off. Open the app to settle the trade against the same pool. The app uses the last completed one-minute candle with trades at or before the deadline, provided it closed within five minutes of the deadline. The result remains unavailable if there is no qualifying candle. Paper returns exclude fees and slippage.

## How Solana Mobile is used

The Android app uses the official Solana Mobile Expo Kit Wallet template and Mobile Wallet Adapter. Open **Scan → Try BONK**, choose **Connect Solana wallet**, and approve the connection in a compatible Android wallet. Then choose **Sign scan receipt** and approve the plain-text message. LaunchRoom saves the signed receipt on the device. This message-signing flow needs no funds or on-chain transaction.

Android supports scanning a mint QR code, receiving token links from the share sheet, and delivering local paper-trade notifications. The native app uses Solana mainnet market data. Jupiter buy and sell links open the selected pair in Jupiter. Eligible pump.fun tokens link to their coin page.

To check Android notification delivery on a Seeker, enable paper reminders, choose **Allow exact reminders**, and tap **Send test reminder**. Return to the home screen and wait one minute. Tapping the notification opens Paper trades. This check uses the same Android notification channel as a paper trade and can run without market data.

## How CoinGecko API is used

A Node backend fetches Solana token information, trending pools and top pools through CoinGecko's Onchain API, then queries pool OHLCV for charts and paper exits. Profile and practice information stay on the device. The CoinGecko API key belongs on the backend. The Android bundle only needs the backend URL.

The hosted preview API uses GeckoTerminal, CoinGecko's public on-chain data feed. A self-hosted instance can use CoinGecko Pro with a server-side key.

- [CoinGecko on-chain token data](https://docs.coingecko.com/reference/token-info-contract-address)
- [CoinGecko trending pools](https://docs.coingecko.com/reference/trending-pools-network)
- [CoinGecko top pools for a token](https://docs.coingecko.com/reference/top-pools-contract-address)
- [CoinGecko pool OHLCV](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)

## Run locally

Use Node.js 22.18 or later, npm, and an Android development environment for Expo SDK 58.

```sh
npm ci
```

Copy `.env.example` to `.env.local`. Set `COINGECKO_API_KEY` for CoinGecko Pro. Set `SCANNER_PUBLIC_DATA=true` to use the public GeckoTerminal API for local testing. Public mode can return fewer token attributes and is subject to separate rate limits. The Android emulator uses `http://10.0.2.2:4365` for the backend by default.

Run the backend and development build in two terminals.

```sh
npm run serve:scanner
npm run android
```

For a USB-connected Android phone, run `adb reverse tcp:4365 tcp:4365` and set `EXPO_PUBLIC_SCANNER_API_URL=http://127.0.0.1:4365` before building. Install an MWA-compatible wallet to test connecting and signing. For a distributable build, deploy the backend over HTTPS, set `EXPO_PUBLIC_SCANNER_API_URL` to that address, generate the native project with `npm run android:build`, and build a release APK with your Android signing configuration.

The repository includes a manual **Android preview** workflow. It checks the HTTPS backend, builds an ARM64 test-signed APK, and makes the file available as a workflow artifact. Use a project-owned release key for long-lived distribution.

```sh
npm run typecheck
npm run lint:check
npm test
```
