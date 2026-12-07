import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'
import type { PaperTrade } from './model'

const channelId = 'paper-trades'
const testReminderId = 'paper-trade-test'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
})

export async function allowPaperNotifications() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channelId, {
      name: 'Paper trade reminders',
      importance: AndroidImportance.DEFAULT,
    })
  }
  const existing = await Notifications.getPermissionsAsync()
  return existing.granted || (await Notifications.requestPermissionsAsync()).granted
}

async function scheduleReminder(
  expiresAt: number,
  content: Notifications.NotificationContentInput,
  identifier?: string,
) {
  if (expiresAt <= Date.now() || !(await Notifications.getPermissionsAsync()).granted) return false
  await Notifications.scheduleNotificationAsync({
    identifier,
    content,
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(expiresAt), channelId },
  })
  return true
}

export function schedulePaperReminder(trade: PaperTrade) {
  return scheduleReminder(trade.expiresAt, {
    title: `${trade.symbol} paper window ended`,
    body: 'Open LaunchRoom to see the simulated result.',
    data: { type: 'paper-trade', id: trade.id },
  })
}

export async function schedulePaperTestReminder() {
  await Notifications.cancelScheduledNotificationAsync(testReminderId)
  return scheduleReminder(
    Date.now() + 60_000,
    {
      title: 'LaunchRoom paper reminder test',
      body: 'Open LaunchRoom to return to your paper trades.',
      data: { type: testReminderId },
    },
    testReminderId,
  )
}

export function cancelPaperTestReminder() {
  return Notifications.cancelScheduledNotificationAsync(testReminderId)
}

export async function resetPaperReminders(trades: PaperTrade[]) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync()
  await Promise.all(
    scheduled
      .filter(({ content }) => content.data?.type === 'paper-trade')
      .map(({ identifier }) => Notifications.cancelScheduledNotificationAsync(identifier)),
  )
  for (const trade of trades) {
    if (!trade.mark) await schedulePaperReminder(trade)
  }
}
