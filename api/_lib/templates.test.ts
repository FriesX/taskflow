import { describe, expect, it } from 'vitest'
import {
  escapeHtml,
  normalizeLang,
  renderNotification,
  sanitizeAppUrl,
  sanitizeHexColor,
} from './templates.js'

describe('notification templates', () => {
  it('normalizes supported languages with English fallback', () => {
    expect(normalizeLang('id')).toBe('id')
    expect(normalizeLang('id-ID')).toBe('id')
    expect(normalizeLang('zh-CN')).toBe('zh')
    expect(normalizeLang('en-US')).toBe('en')
    expect(normalizeLang('fr')).toBe('en')
    expect(normalizeLang(undefined)).toBe('en')
  })

  it('escapes HTML special characters and validates colors and URLs', () => {
    expect(escapeHtml('<script>"alert(\'x\')&"</script>')).toBe(
      '&lt;script&gt;&quot;alert(&#39;x&#39;)&amp;&quot;&lt;/script&gt;',
    )
    expect(sanitizeHexColor('#DC2626')).toBe('#DC2626')
    expect(sanitizeHexColor('red; background:url(x)')).toBe('#1D4ED8')
    expect(sanitizeAppUrl('https://myapp.vercel.app///')).toBe('https://myapp.vercel.app')
    expect(sanitizeAppUrl('javascript:alert(1)')).toBe('https://taskflow.vercel.app')
  })

  it('renders localized project invite email and push payloads safely', () => {
    const res = renderNotification(
      {
        type: 'project_invite',
        senderName: 'Edgar <Admin>',
        projectName: 'HR & Payroll',
        projectColor: '#0F766E',
        inviteId: 'p1_u2',
      },
      'id',
      'https://taskflow-demo.vercel.app/',
    )

    expect(res.subject).toContain('Edgar <Admin>')
    expect(res.subject).toContain('HR & Payroll')
    expect(res.html).toContain('Edgar &lt;Admin&gt;')
    expect(res.html).toContain('HR &amp; Payroll')
    expect(res.html).toContain('https://taskflow-demo.vercel.app/projects')
    expect(res.html).not.toContain('<Admin>')
    expect(res.push).toMatchObject({
      title: 'Undangan proyek baru',
      url: '/projects',
      tag: 'project-invite-p1_u2',
    })
  })

  it('renders localized friend request email and push payloads across en and zh', () => {
    const en = renderNotification(
      { type: 'friend_request', senderName: 'Alice', pairId: 'a_b' },
      'en',
      'https://taskflow-demo.vercel.app',
    )
    expect(en.subject).toContain('Alice sent you a friend request')
    expect(en.text).toContain('https://taskflow-demo.vercel.app/friends')
    expect(en.push.url).toBe('/friends')
    expect(en.push.tag).toBe('friend-request-a_b')

    const zh = renderNotification(
      { type: 'friend_request', senderName: 'Alice', pairId: 'a_b' },
      'zh',
      'https://taskflow-demo.vercel.app',
    )
    expect(zh.subject).toContain('好友请求')
    expect(zh.push.title).toBe('新的好友请求')
  })
})
