import type { User } from 'firebase/auth'
import { deleteDoc, doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore'
import { db } from '../lib/firebase'
import {
  hashEndpointId,
  isIosDevice,
  isStandalonePwa,
  urlBase64ToUint8Array,
} from '../lib/notificationLogic'
import type { NotificationPreferences, PushSubscriptionRecord, UserSettings } from '../types'

export type PushSetupErrorCode =
  | 'unsupported'
  | 'ios_install_required'
  | 'missing_vapid'
  | 'permission_denied'
  | 'subscribe_failed'

export class PushSetupError extends Error {
  code: PushSetupErrorCode
  constructor(code: PushSetupErrorCode) {
    super(code)
    this.code = code
  }
}

export function getVapidPublicKey(): string {
  return (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim()
}

export function isIosBrowserNotStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const ios = isIosDevice(navigator.userAgent, navigator.maxTouchPoints || 0)
  if (!ios) return false
  const standaloneMedia =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
  const navStandalone = (navigator as Navigator & { standalone?: boolean }).standalone
  return !isStandalonePwa(standaloneMedia, navStandalone)
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export function subscribeUserSettings(uid: string, cb: (settings: UserSettings | null) => void) {
  return onSnapshot(
    doc(db, 'users', uid),
    snap => cb(snap.exists() ? (snap.data() as UserSettings) : null),
    () => cb(null),
  )
}

export async function syncUserLanguage(uid: string, language: string): Promise<void> {
  const clean = language.trim().slice(0, 16)
  if (!clean) return
  await setDoc(doc(db, 'users', uid), { language: clean }, { merge: true })
}

export async function updateNotificationPreferences(
  uid: string,
  preferences: NotificationPreferences,
): Promise<void> {
  await setDoc(doc(db, 'users', uid), { notificationPreferences: preferences }, { merge: true })
}

async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  return navigator.serviceWorker.ready
}

export async function getCurrentDevicePushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    if (!reg) return null
    return await reg.pushManager.getSubscription()
  } catch {
    return null
  }
}

/**
 * Requests notification permission, subscribes this browser to Web Push (VAPID),
 * and stores the subscription under `users/{uid}/pushSubscriptions/{subId}`.
 */
export async function enableDevicePush(uid: string): Promise<PushSubscriptionRecord> {
  if (isIosBrowserNotStandalone()) {
    throw new PushSetupError('ios_install_required')
  }
  if (!isWebPushSupported()) {
    throw new PushSetupError('unsupported')
  }

  const vapidPublicKey = getVapidPublicKey()
  if (!vapidPublicKey) {
    throw new PushSetupError('missing_vapid')
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new PushSetupError('permission_denied')
  }

  let sub: PushSubscription
  try {
    const reg = await registerPushServiceWorker()
    const existing = await reg.pushManager.getSubscription()
    sub =
      existing ||
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      }))
  } catch {
    throw new PushSetupError('subscribe_failed')
  }

  const json = sub.toJSON()
  const p256dh = json.keys?.p256dh || ''
  const auth = json.keys?.auth || ''
  if (!sub.endpoint || !p256dh || !auth) {
    throw new PushSetupError('subscribe_failed')
  }

  const subId = await hashEndpointId(sub.endpoint)
  const subRef = doc(db, 'users', uid, 'pushSubscriptions', subId)
  const now = Date.now()
  let createdAt = now
  try {
    const existingDoc = await getDoc(subRef)
    if (existingDoc.exists()) {
      const existingData = existingDoc.data() as Partial<PushSubscriptionRecord>
      if (typeof existingData.createdAt === 'number') {
        createdAt = existingData.createdAt
      }
    }
  } catch {
    // Fall back to fresh createdAt
  }

  const record: PushSubscriptionRecord = {
    id: subId,
    endpoint: sub.endpoint,
    keys: { p256dh, auth },
    userAgent: (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 256),
    createdAt,
    updatedAt: now,
  }

  await setDoc(subRef, record)
  return record
}

/** Unsubscribes this browser from Web Push and removes the Firestore subscription document. */
export async function disableDevicePush(uid: string): Promise<void> {
  const sub = await getCurrentDevicePushSubscription()
  if (!sub) return
  const subId = await hashEndpointId(sub.endpoint)
  try {
    await sub.unsubscribe()
  } catch {
    // Continue cleaning up Firestore record
  }
  await deleteDoc(doc(db, 'users', uid, 'pushSubscriptions', subId)).catch(() => {})
}

export type NotifyRequestPayload =
  | { type: 'project_invite'; inviteId: string; senderLang?: string }
  | { type: 'friend_request'; pairId: string; senderLang?: string }

/**
 * Best-effort trigger for the Vercel `/api/notify` serverless endpoint.
 * Never throws so core Firestore invites/friend requests remain resilient offline or in local dev.
 */
export async function triggerServerNotification(
  user: User | null,
  payload: NotifyRequestPayload,
): Promise<void> {
  if (!user) return
  try {
    const token = await user.getIdToken()
    const res = await fetch('/api/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      console.warn('[TaskFlow] Notification endpoint returned status', res.status)
    }
  } catch (err) {
    console.warn('[TaskFlow] Notification dispatch skipped:', err)
  }
}
