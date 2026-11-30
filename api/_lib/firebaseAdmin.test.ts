import { createPrivateKey, generateKeyPairSync, sign as cryptoSign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  cleanEnv,
  decodeFirestoreFields,
  normalizePemPrivateKey,
  verifyFirebaseIdToken,
} from './firebaseAdmin.js'

function buildSignedJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKeyPem: string,
): string {
  const h = Buffer.from(JSON.stringify(header)).toString('base64url')
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = cryptoSign('RSA-SHA256', Buffer.from(`${h}.${p}`, 'utf8'), privateKeyPem).toString('base64url')
  return `${h}.${p}.${sig}`
}

describe('firebaseAdmin REST & JWT helpers', () => {
  it('strips accidental surrounding quotes, trailing commas, and whitespace from env vars', () => {
    expect(cleanEnv('  "taskflow-28960",  ')).toBe('taskflow-28960')
    expect(cleanEnv("'abc'")).toBe('abc')
    expect(cleanEnv(undefined)).toBe('')
  })

  it('normalizes mangled PEM private keys (single-line spaces, escaped \\n, JSON snippet, bare base64) for OpenSSL 3', () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })

    const variants = [
      // 1. Single-line space-flattened PEM (Vercel single-line input paste)
      privateKey.replace(/\n/g, ' '),
      // 2. Literal \n and double \\n with JSON quotes and trailing comma
      `"private_key": "${privateKey.replace(/\n/g, '\\\\n')}",`,
      // 3. Bare base64 body without BEGIN/END headers
      privateKey
        .replace(/-----BEGIN PRIVATE KEY-----/, '')
        .replace(/-----END PRIVATE KEY-----/, '')
        .replace(/\s+/g, ''),
      // 4. Full service-account JSON pasted into FIREBASE_PRIVATE_KEY
      JSON.stringify({ project_id: 'p', private_key: privateKey }),
    ]

    for (const v of variants) {
      const normalized = normalizePemPrivateKey(v)
      const keyObj = createPrivateKey({ key: normalized, format: 'pem' })
      const sig = cryptoSign('RSA-SHA256', Buffer.from('test-payload'), keyObj)
      expect(sig.length).toBeGreaterThan(100)
    }
  })

  it('decodes nested Firestore REST document fields cleanly', () => {
    const decoded = decodeFirestoreFields({
      name: { stringValue: 'HR App' },
      count: { integerValue: '3' },
      active: { booleanValue: true },
      deletedAt: { nullValue: null },
      memberIds: { arrayValue: { values: [{ stringValue: 'u1' }, { stringValue: 'u2' }] } },
      notificationPreferences: {
        mapValue: {
          fields: {
            emailProjectInvites: { booleanValue: false },
            pushProjectInvites: { booleanValue: true },
          },
        },
      },
    })

    expect(decoded).toEqual({
      name: 'HR App',
      count: 3,
      active: true,
      deletedAt: null,
      memberIds: ['u1', 'u2'],
      notificationPreferences: {
        emailProjectInvites: false,
        pushProjectInvites: true,
      },
    })
  })

  it('verifies a valid RS256 Firebase ID token and rejects tampered/expired/wrong-aud tokens', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })
    const certs = { 'kid-1': publicKey }
    const now = 1_800_000_000

    const validToken = buildSignedJwt(
      { alg: 'RS256', kid: 'kid-1' },
      {
        aud: 'taskflow-28960',
        iss: 'https://securetoken.google.com/taskflow-28960',
        sub: 'user-123',
        email: 'alice@example.com',
        iat: now - 60,
        auth_time: now - 60,
        exp: now + 3600,
      },
      privateKey,
    )

    const verified = await verifyFirebaseIdToken(validToken, 'taskflow-28960', {
      certsOverride: certs,
      nowSecOverride: now,
    })
    expect(verified).toEqual({ uid: 'user-123', email: 'alice@example.com' })

    // Expired token
    const expiredToken = buildSignedJwt(
      { alg: 'RS256', kid: 'kid-1' },
      {
        aud: 'taskflow-28960',
        iss: 'https://securetoken.google.com/taskflow-28960',
        sub: 'user-123',
        iat: now - 7200,
        exp: now - 10,
      },
      privateKey,
    )
    await expect(
      verifyFirebaseIdToken(expiredToken, 'taskflow-28960', {
        certsOverride: certs,
        nowSecOverride: now,
      }),
    ).rejects.toThrow('JWT expired')

    // Wrong project audience
    await expect(
      verifyFirebaseIdToken(validToken, 'other-project', {
        certsOverride: certs,
        nowSecOverride: now,
      }),
    ).rejects.toThrow('Invalid JWT audience')

    // Tampered payload
    const parts = validToken.split('.')
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        aud: 'taskflow-28960',
        iss: 'https://securetoken.google.com/taskflow-28960',
        sub: 'hacker-999',
        iat: now - 60,
        exp: now + 3600,
      }),
    ).toString('base64url')
    await expect(
      verifyFirebaseIdToken(`${parts[0]}.${tamperedPayload}.${parts[2]}`, 'taskflow-28960', {
        certsOverride: certs,
        nowSecOverride: now,
      }),
    ).rejects.toThrow('Invalid JWT signature')
  })
})
