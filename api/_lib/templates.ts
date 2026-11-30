export type NotificationLang = 'en' | 'id' | 'zh'

export type NotificationEvent =
  | {
      type: 'project_invite'
      senderName: string
      projectName: string
      projectColor?: string
      inviteId: string
    }
  | {
      type: 'friend_request'
      senderName: string
      pairId: string
    }

export interface RenderedNotification {
  subject: string
  text: string
  html: string
  push: {
    title: string
    body: string
    url: string
    tag: string
    icon: string
    badge: string
  }
}

export function normalizeLang(raw?: unknown): NotificationLang {
  if (typeof raw !== 'string') return 'en'
  const lower = raw.trim().toLowerCase()
  if (lower.startsWith('id')) return 'id'
  if (lower.startsWith('zh')) return 'zh'
  return 'en'
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function sanitizeHexColor(color?: string): string {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
    return color.trim()
  }
  return '#1D4ED8'
}

export function sanitizeAppUrl(raw?: string): string {
  const fallback = 'https://taskflow.vercel.app'
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (/^https?:\/\/[^/\s]+/i.test(trimmed)) return trimmed
  return fallback
}

interface CopyBundle {
  preheader: string
  badge: string
  headline: string
  bodyLine: string
  ctaLabel: string
  footer: string
  subject: string
  pushTitle: string
  pushBody: string
  path: string
  tag: string
}

function getCopy(event: NotificationEvent, lang: NotificationLang): CopyBundle {
  const sender = event.senderName.trim() || 'Someone'

  if (event.type === 'project_invite') {
    const project = event.projectName.trim() || 'Untitled Project'
    const tag = `project-invite-${event.inviteId}`
    const path = '/projects'

    if (lang === 'id') {
      return {
        subject: `${sender} mengundang Anda ke proyek "${project}" di TaskFlow`,
        preheader: `${sender} mengundang Anda untuk berkolaborasi di ${project}.`,
        badge: 'Undangan Proyek',
        headline: `Anda diundang ke ${project}`,
        bodyLine: `${sender} mengundang Anda untuk bergabung dan berkolaborasi dalam proyek "${project}" di TaskFlow.`,
        ctaLabel: 'Lihat Undangan',
        footer: 'Anda menerima email ini karena memiliki akun TaskFlow. Anda dapat mengubah preferensi notifikasi kapan saja di Pengaturan.',
        pushTitle: 'Undangan proyek baru',
        pushBody: `${sender} mengundang Anda ke "${project}"`,
        path,
        tag,
      }
    }

    if (lang === 'zh') {
      return {
        subject: `${sender} 邀请您加入 TaskFlow 项目“${project}”`,
        preheader: `${sender} 邀请您协作处理项目“${project}”。`,
        badge: '项目邀请',
        headline: `您受邀加入“${project}”`,
        bodyLine: `${sender} 邀请您在 TaskFlow 中加入并协作处理项目“${project}”。`,
        ctaLabel: '查看邀请',
        footer: '您收到此邮件是因为您拥有 TaskFlow 账户。您可随时在“设置”中调整通知偏好。',
        pushTitle: '新的项目邀请',
        pushBody: `${sender} 邀请您加入“${project}”`,
        path,
        tag,
      }
    }

    return {
      subject: `${sender} invited you to "${project}" on TaskFlow`,
      preheader: `${sender} invited you to collaborate on ${project}.`,
      badge: 'Project Invitation',
      headline: `You're invited to ${project}`,
      bodyLine: `${sender} invited you to join and collaborate on the project "${project}" in TaskFlow.`,
      ctaLabel: 'Review invitation',
      footer: 'You received this email because you have a TaskFlow account. You can manage notification preferences anytime in Settings.',
      pushTitle: 'New project invitation',
      pushBody: `${sender} invited you to join "${project}"`,
      path,
      tag,
    }
  }

  // friend_request
  const tag = `friend-request-${event.pairId}`
  const path = '/friends'

  if (lang === 'id') {
    return {
      subject: `${sender} mengirim permintaan pertemanan di TaskFlow`,
      preheader: `${sender} ingin terhubung dengan Anda di TaskFlow.`,
      badge: 'Permintaan Pertemanan',
      headline: `${sender} ingin berteman dengan Anda`,
      bodyLine: `${sender} mengirim permintaan pertemanan agar dapat berkolaborasi bersama Anda di proyek TaskFlow.`,
      ctaLabel: 'Lihat Permintaan',
      footer: 'Anda menerima email ini karena memiliki akun TaskFlow. Anda dapat mengubah preferensi notifikasi kapan saja di Pengaturan.',
      pushTitle: 'Permintaan pertemanan baru',
      pushBody: `${sender} ingin berteman dengan Anda di TaskFlow`,
      path,
      tag,
    }
  }

  if (lang === 'zh') {
    return {
      subject: `${sender} 在 TaskFlow 向您发送了好友请求`,
      preheader: `${sender} 想在 TaskFlow 与您成为好友。`,
      badge: '好友请求',
      headline: `${sender} 想添加您为好友`,
      bodyLine: `${sender} 向您发送了好友请求，以便在 TaskFlow 中共同协作项目任务。`,
      ctaLabel: '查看请求',
      footer: '您收到此邮件是因为您拥有 TaskFlow 账户。您可随时在“设置”中调整通知偏好。',
      pushTitle: '新的好友请求',
      pushBody: `${sender} 想在 TaskFlow 与您成为好友`,
      path,
      tag,
    }
  }

  return {
    subject: `${sender} sent you a friend request on TaskFlow`,
    preheader: `${sender} wants to connect with you on TaskFlow.`,
    badge: 'Friend Request',
    headline: `${sender} wants to connect`,
    bodyLine: `${sender} sent you a friend request so you can collaborate together on shared TaskFlow projects.`,
    ctaLabel: 'View request',
    footer: 'You received this email because you have a TaskFlow account. You can manage notification preferences anytime in Settings.',
    pushTitle: 'New friend request',
    pushBody: `${sender} wants to connect with you on TaskFlow`,
    path,
    tag,
  }
}

export function renderNotification(
  event: NotificationEvent,
  lang: NotificationLang,
  appUrlRaw?: string,
): RenderedNotification {
  const appUrl = sanitizeAppUrl(appUrlRaw)
  const copy = getCopy(event, lang)
  const actionUrl = `${appUrl}${copy.path}`
  const accentColor = event.type === 'project_invite' ? sanitizeHexColor(event.projectColor) : '#1D4ED8'

  const safePreheader = escapeHtml(copy.preheader)
  const safeBadge = escapeHtml(copy.badge)
  const safeHeadline = escapeHtml(copy.headline)
  const safeBody = escapeHtml(copy.bodyLine)
  const safeCta = escapeHtml(copy.ctaLabel)
  const safeFooter = escapeHtml(copy.footer)
  const safeActionUrl = escapeHtml(actionUrl)

  const html = `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(copy.subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#FAF9F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;color:#17171A;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${safePreheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF9F6;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFFFF;border:1px solid #E5E2D9;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:24px 28px 18px;border-bottom:1px solid #E5E2D9;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="width:28px;height:28px;border-radius:8px;background-color:#1D4ED8;text-align:center;vertical-align:middle;color:#FAF9F6;font-weight:700;font-size:15px;">&#10003;</td>
                    <td style="padding-left:10px;font-size:16px;font-weight:700;letter-spacing:-0.02em;color:#17171A;">TaskFlow</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <div style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#EFF6FF;color:${accentColor};font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">
                  ${safeBadge}
                </div>
                <h1 style="margin:14px 0 12px;font-size:21px;line-height:1.3;font-weight:700;letter-spacing:-0.02em;color:#17171A;">
                  ${safeHeadline}
                </h1>
                <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#54524C;">
                  ${safeBody}
                </p>
                <a href="${safeActionUrl}" style="display:inline-block;padding:12px 22px;border-radius:10px;background-color:#1D4ED8;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none;">
                  ${safeCta}
                </a>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;background-color:#FAF9F6;border-top:1px solid #E5E2D9;font-size:12px;line-height:1.5;color:#827D73;">
                ${safeFooter}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  const text = `${copy.headline}\n\n${copy.bodyLine}\n\n${copy.ctaLabel}: ${actionUrl}\n\n${copy.footer}`

  return {
    subject: copy.subject,
    text,
    html,
    push: {
      title: copy.pushTitle,
      body: copy.pushBody,
      url: copy.path,
      tag: copy.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
    },
  }
}
