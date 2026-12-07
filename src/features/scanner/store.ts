import { createMMKV } from 'react-native-mmkv'
import { emptyState, type ScannerState } from './model'

const storage = createMMKV({ id: 'launchroom-scanner-v1' })
const storageKey = 'scanner'

export function readScanner(): ScannerState {
  try {
    const raw = storage.getString(storageKey)
    if (raw) {
      const state = JSON.parse(raw) as ScannerState
      if (
        Array.isArray(state.scans) &&
        Array.isArray(state.trades) &&
        state.preferences?.amountUsd > 0 &&
        state.preferences?.minutes >= 1
      )
        return state
    }
  } catch {
    /* An unreadable cache can be rebuilt on the next scan. */
  }
  return emptyState
}

export function updateScanner(update: (current: ScannerState) => ScannerState) {
  const next = update(readScanner())
  storage.set(storageKey, JSON.stringify(next))
  return next
}
