import { prisma } from '@/lib/prisma'
import { JOYFUL_TURN_STATUSES } from '@/lib/portal/request-status'
import { defaultPushEnabled, defaultPushRoles } from '@/lib/notification-defaults'

// Sends a push notification to every registered device belonging to a user
// whose role is allowed for this event, per the Setting keys
// `notif.{eventKey}.push` ("true"/"false") and `notif.{eventKey}.roles`
// (comma-separated, e.g. "admin,user"). Configured from Settings →
// Notifications. Uses Expo's public push API directly — no credentials
// needed, just valid ExponentPushToken values from registered devices.
// Per-event delivery tweaks. `sound` picks a bundled sound file (must exist in
// the app binary — see the expo-notifications plugin config in app.json);
// `threadId` groups related notifications together in iOS Notification Center
// so one kind can't get buried between unrelated ones; `badge` sets the count
// on the app icon.
export type PushOptions = {
  sound?: string
  threadId?: string
  badge?: number
}

// Must match ANDROID_CHANNEL_ID in the mobile app's lib/push.ts.
const ANDROID_CHANNEL_ID = 'alerts_v2'

// Review-queue notifications (phone assistant + website quote form) share a
// sound and a thread: they stack together instead of scattering between
// invoice/service alerts, and the custom chime makes them recognizable
// without looking at the screen.
export const REQUEST_SOUND = 'joyful-alert.wav'
export const REQUEST_THREAD = 'requests'

// Badge shown on the app icon — the count of requests still awaiting review,
// so it clears itself as they get resolved. Covers every inbox queue: caller /
// website requests, staff supply requests and staff time-off requests.
export async function pendingRequestCount(): Promise<number> {
  try {
    const [ai, supplies, absences] = await Promise.all([
      // Only 'pending': once someone has contacted the customer the request
      // moves to 'in_progress' and stops nagging (badge + foreground prompt).
      prisma.aiRequest.count({ where: { status: 'pending' } }),
      prisma.supplyRequest.count({ where: { status: 'pending' } }),
      prisma.staffAbsence.count({ where: { status: 'pending' } }),
    ])
    return ai + supplies + absences + await portalPending()
  } catch {
    return 0
  }
}

// Client Portal requests and change requests waiting on Joyful (the mobile
// app's Portal tab). Kept apart so the portal tables can never break the badge.
async function portalPending(): Promise<number> {
  try {
    const [requests, changes] = await Promise.all([
      prisma.portalRequest.count({ where: { status: { in: JOYFUL_TURN_STATUSES } } }),
      prisma.portalChangeRequest.count({ where: { status: 'pending' } }),
    ])
    return requests + changes
  } catch {
    return 0
  }
}

// Delivers to a concrete list of Expo tokens. Expo caps each request at 100
// messages; batch and collect per-message tickets so tokens Expo reports as
// dead get pruned instead of silently eating every future notification for
// that device. Shared by sendPushToRoles and sendPushToUsers.
async function pushToTokens(
  eventKey: string,
  tokens: string[],
  title: string,
  body: string,
  data?: Record<string, any>,
  options?: PushOptions,
) {
  if (tokens.length === 0) return

  const stale: string[] = []
  for (let i = 0; i < tokens.length; i += 100) {
    const chunk = tokens.slice(i, i + 100)
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(chunk.map(token => ({
        to: token,
        title,
        body,
        data: data || {},
        // iOS plays this when the ringer is on and vibrates in silent mode;
        // without `sound` the notification arrives muted.
        sound: options?.sound || 'default',
        // Android: heads-up delivery through the high-importance channel
        // the app creates on startup (sound + vibration enabled).
        priority: 'high',
        channelId: ANDROID_CHANNEL_ID,
        ...(options?.threadId ? { threadId: options.threadId } : {}),
        ...(options?.badge != null ? { badge: options.badge } : {}),
      }))),
    })
    const json = await res.json().catch(() => null)
    const tickets = json?.data
    if (Array.isArray(tickets)) {
      tickets.forEach((ticket: any, j: number) => {
        if (ticket?.status === 'error' && ticket?.details?.error === 'DeviceNotRegistered') {
          stale.push(chunk[j])
        } else if (ticket?.status === 'error') {
          console.error(`Push ticket error for event "${eventKey}":`, ticket?.message || ticket)
        }
      })
    }
  }
  if (stale.length > 0) {
    await prisma.pushToken.deleteMany({ where: { token: { in: stale } } })
  }
}

export async function sendPushToRoles(
  eventKey: string,
  title: string,
  body: string,
  data?: Record<string, any>,
  options?: PushOptions,
) {
  try {
    const [pushSetting, rolesSetting] = await Promise.all([
      prisma.setting.findUnique({ where: { key: `notif.${eventKey}.push` } }),
      prisma.setting.findUnique({ where: { key: `notif.${eventKey}.roles` } }),
    ])
    // A missing row means the event has never been saved from Settings, not
    // that it's off — fall back to the declared default.
    if (!(pushSetting ? pushSetting.value === 'true' : defaultPushEnabled(eventKey))) return

    const roles = (rolesSetting?.value || defaultPushRoles(eventKey)).split(',').map(r => r.trim()).filter(Boolean)
    if (roles.length === 0) return

    const tokens = await prisma.pushToken.findMany({
      where: { user: { role: { in: roles as any } } },
      select: { token: true },
    })

    await pushToTokens(eventKey, tokens.map(t => t.token), title, body, data, options)
  } catch (err) {
    console.error(`Error sending push for event "${eventKey}":`, err)
  }
}

/**
 * Sends to specific people rather than to whole roles — needed when the
 * recipients depend on the record, e.g. only the staff assigned to one
 * service. Honours two gates:
 *
 *  - the company-wide `notif.{eventKey}.push` Setting (same as sendPushToRoles)
 *  - each person's own NotificationPref row; absence of a row means enabled,
 *    so muting is strictly opt-out and nothing needs backfilling.
 */
export async function sendPushToUsers(
  eventKey: string,
  userIds: string[],
  title: string,
  body: string,
  data?: Record<string, any>,
  options?: PushOptions,
) {
  try {
    if (userIds.length === 0) return

    const pushSetting = await prisma.setting.findUnique({ where: { key: `notif.${eventKey}.push` } })
    // See sendPushToRoles: absent row = never saved from Settings, not off.
    if (!(pushSetting ? pushSetting.value === 'true' : defaultPushEnabled(eventKey))) return

    const muted = await prisma.notificationPref.findMany({
      where: { userId: { in: userIds }, eventKey, enabled: false },
      select: { userId: true },
    })
    const mutedIds = new Set(muted.map(m => m.userId))
    const targets = userIds.filter(id => !mutedIds.has(id))
    if (targets.length === 0) return

    const tokens = await prisma.pushToken.findMany({
      where: { userId: { in: targets } },
      select: { token: true },
    })

    await pushToTokens(eventKey, tokens.map(t => t.token), title, body, data, options)
  } catch (err) {
    console.error(`Error sending push for event "${eventKey}":`, err)
  }
}
