import '../global.css'

import { Stack } from 'expo-router/stack'
import { AppProviders } from '@/features/core/data-access/app-providers'

export default function Layout() {
  return (
    <AppProviders>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="wallet" />
        <Stack.Screen name="settings" />
      </Stack>
    </AppProviders>
  )
}
