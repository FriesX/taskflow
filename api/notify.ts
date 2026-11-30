import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createTransport } from 'nodemailer'
import { sendNotification, setVapidDetails } from 'web-push'
import { getAdminServices } from './_lib/firebaseAdmin.js'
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
  if (process.env.APP_URL?.trim()) return process.env.APP_URL.trim()
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`
  }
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

  const admin = getAdminServices()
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
    const decoded = await admin.auth.verifyIdToken(token)
    callerUid = decoded.uid
  } catch {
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

    const inviteSnap = await admin.db.doc(`projectInvites/${inviteId}`).get()
    if (!inviteSnap.exists) {
      return res.status(404).json({ error: 'Project invitation not found' })
    }
    const invite = inviteSnap.data() as Record<string, unknown>
    if (invite.inviterId !== callerUid || invite.status !== 'pending') {
      return res.status(403).json({ error: 'Not authorized to notify for this invitation' })
    }
    recipientUid = typeof invite.inviteeId === 'string' ? invite.inviteeId : ''
    if (!recipientUid || recipientUid === callerUid) {
      return res.status(400).json({ error: 'Invalid invite recipient' })
    }

    const senderProfileSnap = await admin.db.doc(`profiles/${callerUid}`).get()
    const senderProfile = senderProfileSnap.data() as Record<string, unknown> | undefined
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

    const pairSnap = await admin.db.doc(`friendships/${pairId}`).get()
    if (!pairSnap.exists) {
      return res.status(404).json({ error: 'Friend request not found' })
    }
    const pair = pairSnap.data() as Record<string, unknown>
    if (pair.requesterId !== callerUid || pair.status !== 'pending') {
      return res.status(403).json({ error: 'Not authorized to notify for this friend request' })
    }
    recipientUid = typeof pair.recipientId === 'string' ? pair.recipientId : ''
    if (!recipientUid || recipientUid === callerUid) {
      return res.status(400).json({ error: 'Invalid friend request recipient' })
    }

    const senderProfileSnap = await admin.db.doc(`profiles/${callerUid}`).get()
    const senderProfile = senderProfileSnap.data() as Record<string, unknown> | undefined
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
  const [recipientProfileSnap, recipientUserSnap, pushSubsSnap] = await Promise.all([
    admin.db.doc(`profiles/${recipientUid}`).get(),
    admin.db.doc(`users/${recipientUid}`).get(),
    admin.db.collection(`users/${recipientUid}/pushSubscriptions`).get(),
  ])

  const recipientProfile = recipientProfileSnap.data() as Record<string, unknown> | undefined
  const recipientUser = recipientUserSnap.data() as Record<string, unknown> | undefined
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
      const authUser = await admin.auth.getUser(recipientUid)
      recipientEmail = authUser.email?.trim() ?? ''
    } catch {
      recipientEmail = ''
    }
  }

  let emailSent = false
  let pushSent = 0
  let pushCleaned = 0

  // 1. Send Email via Gmail SMTP (Nodemailer)
  const gmailUser = process.env.GMAIL_USER?.trim().replace(/^["']|["']$/g, '')
  const gmailPass = process.env.GMAIL_APP_PASSWORD?.replace(/^["']|["']$/g, '').replace(/\s+/g, '').trim()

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
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim()
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim()
  const vapidSubject =
    process.env.VAPID_SUBJECT?.trim() || (gmailUser ? `mailto:${gmailUser}` : 'mailto:noreply@taskflow.app')

  if (pushAllowed && vapidPublicKey && vapidPrivateKey && !pushSubsSnap.empty) {
    try {
      setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)
      const payload = JSON.stringify(rendered.push)

      const results = await Promise.allSettled(
        pushSubsSnap.docs.map(async subDoc => {
          const data = subDoc.data() as Partial<StoredPushSub>
          if (!data.endpoint || !data.keys?.p256dh || !data.keys?.auth) {
            await subDoc.ref.delete().catch(() => {})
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
              await subDoc.ref.delete().catch(() => {})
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
    pushSubCount: pushSubsSnap.size,
  })

  return res.status(200).json({
    ok: true,
    emailSent,
    pushSent,
    pushCleaned,
  })
}
