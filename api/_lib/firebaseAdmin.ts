import {
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'node:crypto'

export interface ServiceAccountConfig {
  projectId: string
  clientEmail: string
  privateKey: string
}

export interface VerifiedToken {
  uid: string
  email?: string
}

export interface FirestoreDocEntry {
  id: string
  path: string
  data: Record<string, unknown>
}

interface CertCache {
  certs: Record<string, string>
  expiresAt: number
}

interface TokenCache {
  accessToken: string
  expiresAt: number
  cacheKey: string
}

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'

let certCache: CertCache | null = null
let tokenCache: TokenCache | null = null

export function cleanEnv(val?: string): string {
  if (!val) return ''
  return val
    .trim()
    .replace(/,+$/, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
}

/**
 * Reconstructs a canonical RFC 7468 64-char-wrapped PEM string from any pasted representation
 * (single-line spaces, escaped `\n` / `\\n`, JSON key/quotes/comma wrappers, or bare base64).
 */
export function normalizePemPrivateKey(rawInput: string): string {
  let raw = rawInput.trim()
  if (!raw) return ''

  // In case the entire service-account JSON was pasted into FIREBASE_PRIVATE_KEY
  if (raw.startsWith('{') && raw.includes('private_key')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (typeof parsed.private_key === 'string') {
        raw = parsed.private_key
      }
    } catch {
      // Continue with string cleanup below
    }
  }

  // Strip optional `"private_key":` prefix, trailing commas, and surrounding quotes
  raw = raw
    .replace(/^["']?private_key["']?\s*:\s*/i, '')
    .replace(/,+$/, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\r/g, '')
    .replace(/\\n/g, '\n')

  const isRsaHeader = /BEGIN\s+RSA\s+PRIVATE\s+KEY/i.test(raw)
  const label = isRsaHeader ? 'RSA PRIVATE KEY' : 'PRIVATE KEY'

  const body = raw
    .replace(/-----BEGIN [A-Z0-9 ]+-----/gi, '')
    .replace(/-----END [A-Z0-9 ]+-----/gi, '')
    .replace(/[^A-Za-z0-9+/=]/g, '')

  if (!body) return ''

  const lines: string[] = []
  for (let i = 0; i < body.length; i += 64) {
    lines.push(body.slice(i, i + 64))
  }

  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`
}

export function parseServiceAccount(): ServiceAccountConfig | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>
      const projectId =
        (typeof parsed.project_id === 'string' && parsed.project_id) ||
        (typeof parsed.projectId === 'string' && parsed.projectId) ||
        ''
      const clientEmail =
        (typeof parsed.client_email === 'string' && parsed.client_email) ||
        (typeof parsed.clientEmail === 'string' && parsed.clientEmail) ||
        ''
      const privateKey =
        (typeof parsed.private_key === 'string' && parsed.private_key) ||
        (typeof parsed.privateKey === 'string' && parsed.privateKey) ||
        ''
      if (projectId && clientEmail && privateKey) {
        return {
          projectId: cleanEnv(projectId),
          clientEmail: cleanEnv(clientEmail),
          privateKey: normalizePemPrivateKey(privateKey),
        }
      }
    } catch (err) {
      console.error('[TaskFlow Notify] Invalid FIREBASE_SERVICE_ACCOUNT_JSON:', err)
    }
  }

  const projectId = cleanEnv(process.env.FIREBASE_PROJECT_ID)
  const clientEmail = cleanEnv(process.env.FIREBASE_CLIENT_EMAIL)
  const privateKey = normalizePemPrivateKey(process.env.FIREBASE_PRIVATE_KEY || '')

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey }
  }
  return null
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

function decodeJwtPart<T>(part: string): T {
  const raw = Buffer.from(part, 'base64url').toString('utf8')
  return JSON.parse(raw) as T
}

async function fetchFirebaseCerts(): Promise<Record<string, string>> {
  const now = Date.now()
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs
  }

  const res = await fetch(FIREBASE_CERTS_URL)
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certs (${res.status})`)
  }
  const certs = (await res.json()) as Record<string, string>
  const cc = res.headers.get('cache-control') || ''
  const maxAgeMatch = cc.match(/max-age=(\d+)/i)
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000
  certCache = {
    certs,
    expiresAt: now + Math.max(60_000, ttlMs - 60_000),
  }
  return certs
}

/**
 * Verifies a Firebase Auth ID token using RS256 public certificates and standard Firebase claim checks.
 * Accepts optional `certsOverride` and `nowSecOverride` for deterministic unit testing.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string,
  options?: { certsOverride?: Record<string, string>; nowSecOverride?: number },
): Promise<VerifiedToken> {
  const parts = idToken.split('.')
  if (parts.length !== 3) {
    throw new Error('Malformed JWT')
  }
  const [headerB64, payloadB64, signatureB64] = parts
  const header = decodeJwtPart<{ alg?: unknown; kid?: unknown }>(headerB64)
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Invalid JWT header')
  }

  const certs = options?.certsOverride ?? (await fetchFirebaseCerts())
  const certPem = certs[header.kid]
  if (!certPem) {
    throw new Error('Unknown JWT signing key')
  }

  const publicKey = createPublicKey(certPem)
  const validSig = cryptoVerify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    publicKey,
    Buffer.from(signatureB64, 'base64url'),
  )
  if (!validSig) {
    throw new Error('Invalid JWT signature')
  }

  const payload = decodeJwtPart<Record<string, unknown>>(payloadB64)
  const nowSec = options?.nowSecOverride ?? Math.floor(Date.now() / 1000)

  if (payload.aud !== projectId) {
    throw new Error('Invalid JWT audience')
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid JWT issuer')
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new Error('Invalid JWT subject')
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('JWT expired')
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid JWT issued-at time')
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Invalid JWT auth_time')
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
  }
}

async function getGoogleAccessToken(sa: ServiceAccountConfig): Promise<string> {
  const now = Date.now()
  const cacheKey = `${sa.projectId}:${sa.clientEmail}`
  if (tokenCache && tokenCache.cacheKey === cacheKey && tokenCache.expiresAt > now) {
    return tokenCache.accessToken
  }

  const nowSec = Math.floor(now / 1000)
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claimB64 = base64UrlEncode(
    JSON.stringify({
      iss: sa.clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
      aud: GOOGLE_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  )
  const signingInput = `${headerB64}.${claimB64}`
  let keyObj
  try {
    keyObj = createPrivateKey({ key: sa.privateKey, format: 'pem' })
  } catch (err) {
    console.error(
      `[TaskFlow Notify] Failed to parse FIREBASE_PRIVATE_KEY (normalized PEM length: ${sa.privateKey.length}). Check that the full private_key from Firebase Service Account JSON was pasted without truncation.`,
    )
    throw err
  }
  const signatureB64 = cryptoSign(
    'RSA-SHA256',
    Buffer.from(signingInput, 'utf8'),
    keyObj,
  ).toString('base64url')

  const assertion = `${signingInput}.${signatureB64}`
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  })

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Failed to mint Google access token (${res.status}): ${errText}`)
  }

  const json = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!json.access_token) {
    throw new Error('Google OAuth token response missing access_token')
  }

  const ttlMs = (typeof json.expires_in === 'number' ? json.expires_in : 3600) * 1000
  tokenCache = {
    accessToken: json.access_token,
    expiresAt: now + Math.max(60_000, ttlMs - 120_000),
    cacheKey,
  }
  return json.access_token
}

export function decodeFirestoreValue(value: Record<string, unknown>): unknown {
  if ('stringValue' in value) return String(value.stringValue)
  if ('booleanValue' in value) return Boolean(value.booleanValue)
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return Number(value.doubleValue)
  if ('nullValue' in value) return null
  if ('timestampValue' in value) return String(value.timestampValue)
  if ('mapValue' in value) {
    const map = value.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined
    return decodeFirestoreFields(map?.fields)
  }
  if ('arrayValue' in value) {
    const arr = value.arrayValue as { values?: Record<string, unknown>[] } | undefined
    return Array.isArray(arr?.values) ? arr.values.map(v => decodeFirestoreValue(v)) : []
  }
  return undefined
}

export function decodeFirestoreFields(
  fields?: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!fields) return out
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v)
  }
  return out
}

function encodeDocPath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map(seg => encodeURIComponent(seg))
    .join('/')
}

export interface FirebaseAdminRestClient {
  verifyIdToken: (idToken: string) => Promise<VerifiedToken>
  getDocument: (docPath: string) => Promise<Record<string, unknown> | null>
  listCollection: (colPath: string) => Promise<FirestoreDocEntry[]>
  deleteDocument: (docPath: string) => Promise<void>
  getUserEmail: (uid: string) => Promise<string>
}

export function getAdminClient(): FirebaseAdminRestClient | null {
  const sa = parseServiceAccount()
  if (!sa) return null

  const baseDocsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(sa.projectId)}/databases/(default)/documents`

  return {
    verifyIdToken: idToken => verifyFirebaseIdToken(idToken, sa.projectId),

    async getDocument(docPath: string) {
      const token = await getGoogleAccessToken(sa)
      const res = await fetch(`${baseDocsUrl}/${encodeDocPath(docPath)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.status === 404) return null
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new Error(`Firestore GET ${docPath} failed (${res.status}): ${text}`)
      }
      const json = (await res.json()) as { fields?: Record<string, Record<string, unknown>> }
      return decodeFirestoreFields(json.fields)
    },

    async listCollection(colPath: string) {
      const token = await getGoogleAccessToken(sa)
      const res = await fetch(`${baseDocsUrl}/${encodeDocPath(colPath)}?pageSize=100`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.status === 404) return []
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new Error(`Firestore LIST ${colPath} failed (${res.status}): ${text}`)
      }
      const json = (await res.json()) as {
        documents?: { name: string; fields?: Record<string, Record<string, unknown>> }[]
      }
      if (!Array.isArray(json.documents)) return []
      return json.documents.map(d => {
        const parts = d.name.split('/documents/')
        const relPath = parts[1] || ''
        const segments = relPath.split('/')
        return {
          id: segments[segments.length - 1] || '',
          path: relPath,
          data: decodeFirestoreFields(d.fields),
        }
      })
    },

    async deleteDocument(docPath: string) {
      const token = await getGoogleAccessToken(sa)
      const res = await fetch(`${baseDocsUrl}/${encodeDocPath(docPath)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok && res.status !== 404) {
        const text = await res.text().catch(() => '')
        throw new Error(`Firestore DELETE ${docPath} failed (${res.status}): ${text}`)
      }
    },

    async getUserEmail(uid: string) {
      const token = await getGoogleAccessToken(sa)
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(sa.projectId)}/accounts:lookup`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ localId: [uid] }),
        },
      )
      if (!res.ok) return ''
      const json = (await res.json()) as { users?: { email?: string }[] }
      return json.users?.[0]?.email?.trim() || ''
    },
  }
}
