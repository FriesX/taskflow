import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  hashEndpointId,
  isIosDevice,
  isStandalonePwa,
  resolveNotificationPreferences,
  urlBase64ToUint8Array,
} from './notificationLogic'

describe('notificationLogic', () => {
  it('defaults all notification preferences to enabled when unset', () => {
    expect(resolveNotificationPreferences(undefined)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES)
    expect(resolveNotificationPreferences(null)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES)
    expect(resolveNotificationPreferences({})).toEqual(DEFAULT_NOTIFICATION_PREFERENCES)
  })

  it('respects explicit false opt-outs while keeping unset preferences enabled', () => {
    expect(
      resolveNotificationPreferences({
        emailProjectInvites: false,
        pushFriendRequests: false,
      }),
    ).toEqual({
      emailProjectInvites: false,
      emailFriendRequests: true,
      pushProjectInvites: true,
      pushFriendRequests: false,
    })
  })

  it('decodes URL-safe base64 VAPID keys into Uint8Array', () => {
    // "hello" in base64url is "aGVsbG8"
    const bytes = urlBase64ToUint8Array('aGVsbG8')
    expect(Array.from(bytes)).toEqual([104, 101, 108, 108, 111])
  })

  it('produces deterministic Firestore-safe IDs for push endpoints', async () => {
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc-123_XYZ'
    const id1 = await hashEndpointId(endpoint)
    const id2 = await hashEndpointId(endpoint)
    const id3 = await hashEndpointId(`${endpoint}-other`)
    expect(id1).toBe(id2)
    expect(id1).not.toBe(id3)
    expect(id1).toMatch(/^[a-z0-9_]{16,64}$/)
  })

  it('detects iOS / iPadOS devices and standalone PWA state accurately', () => {
    expect(isIosDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)')).toBe(true)
    expect(isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
    expect(isIosDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe(false)

    expect(isStandalonePwa(true, false)).toBe(true)
    expect(isStandalonePwa(false, true)).toBe(true)
    expect(isStandalonePwa(false, false)).toBe(false)
  })
})
