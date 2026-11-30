import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app'
import { getAuth, type Auth } from 'firebase-admin/auth'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'

function cleanEnv(val?: string): string {
  if (!val) return ''
  return val.trim().replace(/^["']|["']$/g, '').trim()
}

function parseServiceAccount(): ServiceAccount | null {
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
          projectId,
          clientEmail,
          privateKey: privateKey.replace(/\\n/g, '\n'),
        }
      }
    } catch (err) {
      console.error('[TaskFlow Notify] Invalid FIREBASE_SERVICE_ACCOUNT_JSON:', err)
    }
  }

  const projectId = cleanEnv(process.env.FIREBASE_PROJECT_ID)
  const clientEmail = cleanEnv(process.env.FIREBASE_CLIENT_EMAIL)
  const privateKey = cleanEnv(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n')

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey }
  }
  return null
}

let cachedApp: App | null = null

export function getAdminServices(): { auth: Auth; db: Firestore } | null {
  if (!cachedApp) {
    const existing = getApps()[0]
    if (existing) {
      cachedApp = existing
    } else {
      const sa = parseServiceAccount()
      if (!sa) return null
      cachedApp = initializeApp({ credential: cert(sa) })
    }
  }

  return {
    auth: getAuth(cachedApp),
    db: getFirestore(cachedApp),
  }
}
