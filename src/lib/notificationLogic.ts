import type { NotificationPreferences } from '../types'

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  emailProjectInvites: true,
  emailFriendRequests: true,
  pushProjectInvites: true,
  pushFriendRequests: true,
}

export function resolveNotificationPreferences(
  raw?: Partial<NotificationPreferences> | null,
): NotificationPreferences {
  return {
    emailProjectInvites: raw?.emailProjectInvites !== false,
    emailFriendRequests: raw?.emailFriendRequests !== false,
    pushProjectInvites: raw?.pushProjectInvites !== false,
    pushFriendRequests: raw?.pushFriendRequests !== false,
  }
}

/** Converts a URL-safe base64 VAPID public key into a Uint8Array for PushManager.subscribe(). */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replaceAll('-', '+').replaceAll('_', '/')
  const raw = atob(base64)
  const buffer = new ArrayBuffer(raw.length)
  const output = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i)
  }
  return output
}

/** Deterministic Firestore-safe document ID (32 lowercase hex chars) from a push endpoint URL. */
export async function hashEndpointId(endpoint: string): Promise<string> {
  const normalized = endpoint.trim()
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(normalized)
    const digest = await crypto.subtle.digest('SHA-256', data)
    const bytes = new Uint8Array(digest)
    return Array.from(bytes.slice(0, 16))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('')
  }
  // Fallback deterministic hash for non-WebCrypto environments
  let h1 = 0x811c9dc5
  let h2 = 0x1000193
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0
  }
  return `sub_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

export function isIosDevice(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true
  // iPadOS 13+ reports Macintosh with touch points
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return true
  return false
}

export function isStandalonePwa(displayModeMatches: boolean, navigatorStandalone?: boolean): boolean {
  return Boolean(displayModeMatches || navigatorStandalone)
}
