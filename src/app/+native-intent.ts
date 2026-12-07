import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing'
import { extractMint } from '@/features/scanner/model'

export function redirectSystemPath({ path }: { path: string }) {
  try {
    if (new URL(path).hostname !== 'expo-sharing') return path
    const text = getSharedPayloads()
      .filter(({ shareType }) => shareType == null || shareType === 'text' || shareType === 'url')
      .map(({ value }) => value ?? '')
      .join('\n')
    clearSharedPayloads()
    const mint = extractMint(text)
    const sharedAt = Date.now()
    return mint ? `/?mint=${mint}&sharedAt=${sharedAt}` : `/?shareError=1&sharedAt=${sharedAt}`
  } catch {
    return path
  }
}
