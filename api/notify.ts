import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createTransport } from 'nodemailer'
import { sendNotification, setVapidDetails } from 'web-push'
import { cleanEnv, getAdminClient } from './_lib/firebaseAdmin.js'
import { normalizeLang, renderNotification, type NotificationEvent } from './_lib/templates.js'

interface NotifyBody {
  type?: unknown
  inviteId?: unknown
  pairId?: unknown
  senderLang?: unknown
}

interface StoredPushSub {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
}

function getBearerToken(req: VercelRequest): string | null {
  const header = req.headers.authorization
  if (typeof header !== 'string') return null
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : null
}

function resolveAppUrl(req: VercelRequest): string {
  const envUrl = cleanEnv(process.env.APP_URL)
  if (envUrl) return envUrl
  const vercelProd = cleanEnv(process.env.VERCEL_PROJECT_PRODUCTION_URL)
  if (vercelProd) return `https://${vercelProd}`
  const host = req.headers['x-forwarded-host'] || req.headers.host
  if (typeof host === 'string' && host.trim()) {
    const proto = typeof req.headers['x-forwarded-proto'] === 'string' ? req.headers['x-forwarded-proto'] : 'https'
    return `${proto}://${host.trim()}`
  }
  return 'https://taskflow.vercel.app'
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const admin = getAdminClient()
  if (!admin) {
    return res.status(503).json({
      ok: false,
      error: 'Notifications backend is not configured (missing Firebase Admin credentials).',
    })
  }

  const token = getBearerToken(req)
  if (!token) {
    return res.status(401).json({ error: 'Missing Authorization bearer token' })
  }

  let callerUid: string
  try {
    const decoded = await admin.verifyIdToken(token)
    callerUid = decoded.uid
  } catch (err) {
    console.error('[TaskFlow Notify] Token verification failed:', err)
    return res.status(401).json({ error: 'Invalid or expired Firebase ID token' })
  }

  let parsedBody: unknown = req.body
  if (typeof parsedBody === 'string') {
    try {
      parsedBody = JSON.parse(parsedBody)
    } catch {
      parsedBody = {}
    }
  }
  const body = (typeof parsedBody === 'object' && parsedBody !== null ? parsedBody : {}) as NotifyBody
  const type = body.type

  let recipientUid = ''
  let event: NotificationEvent

  // Verify the authoritative Firestore document so arbitrary users cannot spoof notifications
  if (type === 'project_invite') {
    const inviteId = typeof body.inviteId === 'string' ? body.inviteId.trim() : ''
    if (!inviteId || inviteId.length > 257) {
      return res.status(400).json({ error: 'Invalid inviteId' })
    }

    const invite = await admin.getDocument(`projectInvites/${inviteId}`)
    if (!invite) {
      return res.status(404).json({ error: 'Project invitation not found' })
    }
    if (invite.inviterId !== callerUid || invite.status !== 'pending') {
      return res.status(403).json({ error: 'Not authorized to notify for this invitation' })
    }
    recipientUid = typeof invite.inviteeId === 'string' ? invite.inviteeId : ''
    if (!recipientUid || recipientUid === callerUid) {
      return res.status(400).json({ error: 'Invalid invite recipient' })
    }

    const senderProfile = await admin.getDocument(`profiles/${callerUid}`)
    const senderName =
      (typeof senderProfile?.displayName === 'string' && senderProfile.displayName.trim()) ||
      (typeof senderProfile?.email === 'string' && senderProfile.email.trim()) ||
      'TaskFlow User'

    event = {
      type: 'project_invite',
      senderName,
      projectName: typeof invite.projectName === 'string' ? invite.projectName : 'Project',
      projectColor: typeof invite.projectColor === 'string' ? invite.projectColor : undefined,
      inviteId,
    }
  } else if (type === 'friend_request') {
    const pairId = typeof body.pairId === 'string' ? body.pairId.trim() : ''
    if (!pairId || pairId.length > 257) {
      return res.status(400).json({ error: 'Invalid pairId' })
    }

    const pair = await admin.getDocument(`friendships/${pairId}`)
    if (!pair) {
      return res.status(404).json({ error: 'Friend request not found' })
    }
    if (pair.requesterId !== callerUid || pair.status !== 'pending') {
      return res.status(403).json({ error: 'Not authorized to notify for this friend request' })
    }
    recipientUid = typeof pair.recipientId === 'string' ? pair.recipientId : ''
    if (!recipientUid || recipientUid === callerUid) {
      return res.status(400).json({ error: 'Invalid friend request recipient' })
    }

    const senderProfile = await admin.getDocument(`profiles/${callerUid}`)
    const senderName =
      (typeof senderProfile?.displayName === 'string' && senderProfile.displayName.trim()) ||
      (typeof senderProfile?.email === 'string' && senderProfile.email.trim()) ||
      'TaskFlow User'

    event = {
      type: 'friend_request',
      senderName,
      pairId,
    }
  } else {
    return res.status(400).json({ error: 'Unsupported notification type' })
  }

  // Load recipient profile, preferences, and push subscriptions
  const [recipientProfile, recipientUser, pushSubs] = await Promise.all([
    admin.getDocument(`profiles/${recipientUid}`),
    admin.getDocument(`users/${recipientUid}`),
    admin.listCollection(`users/${recipientUid}/pushSubscriptions`),
  ])

  const prefs =
    typeof recipientUser?.notificationPreferences === 'object' && recipientUser.notificationPreferences !== null
      ? (recipientUser.notificationPreferences as Record<string, unknown>)
      : {}

  const lang = normalizeLang(recipientUser?.language ?? body.senderLang)
  const rendered = renderNotification(event, lang, resolveAppUrl(req))

  const emailPrefKey = event.type === 'project_invite' ? 'emailProjectInvites' : 'emailFriendRequests'
  const pushPrefKey = event.type === 'project_invite' ? 'pushProjectInvites' : 'pushFriendRequests'

  // Opt-out by default (if unset, send notifications)
  const emailAllowed = prefs[emailPrefKey] !== false
  const pushAllowed = prefs[pushPrefKey] !== false

  let recipientEmail =
    typeof recipientProfile?.email === 'string' ? recipientProfile.email.trim() : ''
  if (!recipientEmail) {
    try {
      recipientEmail = await admin.getUserEmail(recipientUid)
    } catch {
      recipientEmail = ''
    }
  }

  let emailSent = false
  let pushSent = 0
  let pushCleaned = 0

  // 1. Send Email via Gmail SMTP (Nodemailer)
  const gmailUser = cleanEnv(process.env.GMAIL_USER)
  const gmailPass = cleanEnv(process.env.GMAIL_APP_PASSWORD).replace(/\s+/g, '')

  let emailSkipReason: string | null = null
  if (!emailAllowed) emailSkipReason = 'opted_out'
  else if (!recipientEmail) emailSkipReason = 'missing_recipient_email'
  else if (!gmailUser || !gmailPass) emailSkipReason = 'missing_gmail_env'

  if (!emailSkipReason && gmailUser && gmailPass) {
    try {
      const transporter = createTransport({
        service: 'gmail',
        auth: {
          user: gmailUser,
          pass: gmailPass,
        },
      })
      await transporter.sendMail({
        from: `"TaskFlow" <${gmailUser}>`,
        to: recipientEmail,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      })
      emailSent = true
    } catch (err) {
      emailSkipReason = 'smtp_error'
      console.error('[TaskFlow Notify] Email delivery error:', err)
    }
  }

  // 2. Send Web Push (VAPID) to all registered devices of the recipient
  const vapidPublicKey = cleanEnv(process.env.VAPID_PUBLIC_KEY)
  const vapidPrivateKey = cleanEnv(process.env.VAPID_PRIVATE_KEY)
  const vapidSubject =
    cleanEnv(process.env.VAPID_SUBJECT) || (gmailUser ? `mailto:${gmailUser}` : 'mailto:noreply@taskflow.app')

  if (pushAllowed && vapidPublicKey && vapidPrivateKey && pushSubs.length > 0) {
    try {
      setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)
      const payload = JSON.stringify(rendered.push)

      const results = await Promise.allSettled(
        pushSubs.map(async entry => {
          const data = entry.data as Partial<StoredPushSub>
          if (!data.endpoint || !data.keys?.p256dh || !data.keys?.auth) {
            if (entry.path) await admin.deleteDocument(entry.path).catch(() => {})
            return 'cleaned' as const
          }
          try {
            await sendNotification(
              {
                endpoint: data.endpoint,
                keys: {
                  p256dh: data.keys.p256dh,
                  auth: data.keys.auth,
                },
              },
              payload,
              { TTL: 86400 },
            )
            return 'sent' as const
          } catch (err: unknown) {
            const statusCode =
              typeof err === 'object' && err !== null && 'statusCode' in err
                ? Number((err as { statusCode?: unknown }).statusCode)
                : 0
            // 404 Not Found or 410 Gone means the push subscription is no longer valid
            if (statusCode === 404 || statusCode === 410) {
              if (entry.path) await admin.deleteDocument(entry.path).catch(() => {})
              return 'cleaned' as const
            }
            console.error('[TaskFlow Notify] Push delivery error:', err)
            return 'failed' as const
          }
        }),
      )

      for (const r of results) {
        if (r.status === 'fulfilled') {
          if (r.value === 'sent') pushSent++
          if (r.value === 'cleaned') pushCleaned++
        }
      }
    } catch (err) {
      console.error('[TaskFlow Notify] Web Push setup error:', err)
    }
  }

  console.log('[TaskFlow Notify] Result:', {
    type: event.type,
    lang,
    emailSent,
    emailSkipReason,
    pushSent,
    pushCleaned,
    pushSubCount: pushSubs.length,
  })

  return res.status(200).json({
    ok: true,
    emailSent,
    pushSent,
    pushCleaned,
  })
}
