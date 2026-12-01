import { test, expect, type Page } from '@playwright/test'
import type { ConsentDocument, ConsentHistory } from '../../src/domain/parent'

async function consentServer(page: Page, plan: 'FREE' | 'PREMIUM') {
  const documents: ConsentDocument[] = [
    { documentId: 'terms', kind: 'TERMS', title: '이용약관', version: '2', required: true, content: '합성 이용약관' },
    { documentId: 'privacy', kind: 'PRIVACY', title: '개인정보 동의', version: '2', required: true, content: '합성 개인정보 동의서' },
    { documentId: 'guardian', kind: 'GUARDIAN', title: '법정대리인 동의', version: '2', required: true, content: '합성 법정대리인 동의서' },
    { documentId: 'community', kind: 'COMMUNITY', title: '커뮤니티 동의', version: '1', required: false, content: '합성 선택 동의서' },
  ]
  let serial = 0
  let failSave = false
  const rows: ConsentHistory[] = documents.filter(d => d.kind !== 'COMMUNITY').map(document => ({
    consentId: `initial-${document.documentId}`, subjectUserId: 'parent', studentId: document.kind === 'GUARDIAN' ? 'child' : null,
    document, agreed: true, status: 'AGREED', agreedAt: '2026-11-29T00:00:00Z', withdrawnAt: null,
  }))
  // An older document must never expose a withdrawal action alongside the current one.
  rows.push({ ...rows[0], consentId: 'old-terms', document: { ...documents[0], documentId: 'terms-v1', version: '1' }, agreedAt: '2026-11-01T00:00:00Z' })
  const calls: { method: string; path: string; status: number }[] = []
  const latest = (id: string) => rows.find(row => row.document.documentId === id)
  const agreed = (id: string) => latest(id)?.status === 'AGREED' && latest(id)?.agreed
  const ready = () => agreed('terms') && agreed('privacy')
  const session = () => ({ userId: 'parent', role: 'PARENT', permissions: [], authMethod: 'PASSWORD', loginId: `synthetic-${plan}`, nextAction: ready() ? 'READY' : 'CONSENT_REQUIRED', startPath: ready() ? '/parent/journal' : '/parent/onboarding' })
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname.replace('/api/v1', ''), method = request.method()
    const json = (body: unknown, status = 200) => { calls.push({method,path,status}); return route.fulfill({status,json:body}) }
    if (path === '/auth/refresh') return json({ accessToken: 'synthetic-parent', expiresIn: 900, ...session() })
    if (path === '/me') return json(session())
    if (path === '/consent-documents') return json({ items: documents })
    if (path === '/me/consents' && method === 'GET') {
      // Keep the old history visible long enough to catch actions using stale consent IDs.
      await new Promise(resolve => setTimeout(resolve, 250))
      return json({ items: rows, page: 0, size: rows.length, totalElements: rows.length })
    }
    if (path === '/me/consents' && method === 'POST') {
      if (failSave) { failSave = false; return json({status:503,code:'CONSENT_SAVE_FAILED',title:'동의를 저장하지 못했습니다.'},503) }
      const body = request.postDataJSON() as { childId?: string; consents: {documentId: string; agreed: boolean}[] }
      const saved = body.consents.map(choice => {
        if (agreed(choice.documentId) && choice.agreed) return latest(choice.documentId)!
        const entry: ConsentHistory = { consentId: `saved-${++serial}`, subjectUserId:'parent', studentId:body.childId ?? null,
          document:documents.find(d => d.documentId === choice.documentId)!, agreed:choice.agreed, status:choice.agreed ? 'AGREED' : 'WITHDRAWN',
          agreedAt:`2026-12-01T00:00:${String(serial).padStart(2,'0')}Z`, withdrawnAt:null }
        rows.unshift(entry)
        return entry
      })
      return json({ items: saved })
    }
    if (/^\/me\/consents\/[^/]+\/withdrawal$/.test(path)) {
      const entry = rows.find(row => row.consentId === path.split('/')[3])
      if (!entry || latest(entry.document.documentId) !== entry || !documents.some(d => d.documentId === entry.document.documentId))
        return json({ status:409,code:'CONSENT_NOT_CURRENT',title:'현재 동의가 아닙니다.' },409)
      entry.status = 'WITHDRAWN'; entry.withdrawnAt = '2026-12-01T00:10:00Z'
      return json(entry)
    }
    if (path === '/children') return ready() ? json({items:[{id:'child',nickname:'테스트 자녀',grade:5,birthYear:2015,guardianConsentRequired:!agreed('guardian')}]}) : json({status:403,code:'CONSENT_REQUIRED',title:'필수 동의가 필요합니다.'},403)
    if (path.endsWith('/entitlement')) return json({childId:'child',product:{code:plan,name:plan},status:plan === 'FREE' ? 'FREE' : 'ACTIVE',conversationEnabled:plan === 'PREMIUM',narrativeEnabled:plan === 'PREMIUM'})
    if (path === '/notifications') return json({items:[],page:0,size:20,hasNext:false})
    if (path === '/notifications/stream') return route.abort()
    return json({items:[]})
  })
  return { calls, agreed, failNextSave: () => { failSave = true }, replaceGuardian: () => {
    const entry = latest('guardian')!
    entry.status = 'WITHDRAWN'
    rows.unshift({ ...entry, consentId: `external-${++serial}`, status: 'AGREED', withdrawnAt: null })
  } }
}

const settings = '/parent/settings?childId=child&section=sharing&from=2026-11-25&to=2026-12-01'
async function withdraw(page: Page, title: string) {
  await page.getByRole('button', {name:`${title} 철회`,exact:true}).click()
  await page.getByRole('dialog',{name:'동의를 철회할까요?'}).getByRole('button',{name:'동의 철회하기',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'동의를 철회할까요?'})).toHaveCount(0)
}

for (const plan of ['FREE','PREMIUM'] as const) {
  test(`${plan}: account withdrawal and re-consent preserve settings and still restrict protected pages`, async ({page}) => {
    const server = await consentServer(page, plan)
    await page.goto(settings)
    for (const title of ['이용약관','개인정보 동의','이용약관']) {
      await withdraw(page,title)
      await expect(page).toHaveURL(new RegExp(settings.replaceAll('?', '\\?')))
      const form = page.getByRole('form',{name:'보호자 계정 재동의'})
      await expect(form).toBeVisible()
      for (const checkbox of await form.getByRole('checkbox').all()) await checkbox.check()
      await form.getByRole('button',{name:'계정 동의 저장',exact:true}).click()
      await expect(form).toHaveCount(0)
      await expect(page.getByRole('button',{name:`${title} 철회`,exact:true})).toBeEnabled()
      expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(settings)
    }
    expect(server.calls.filter(c => c.status >= 400)).toEqual([])
    await withdraw(page,'이용약관')
    await page.goto('/parent/journal?childId=child')
    await expect(page).toHaveURL(/\/parent\/onboarding$/)
    await page.goto(settings)
    await expect(page.getByRole('form',{name:'보호자 계정 재동의'})).toBeVisible()
    expect(server.agreed('terms')).toBe(false)
  })

  test(`${plan}: guardian and optional consent can be withdrawn again after re-consent`, async ({page}) => {
    const server = await consentServer(page, plan)
    await page.goto(settings)
    for (let i=0;i<2;i++) {
      await withdraw(page,'법정대리인 동의')
      const form = page.locator('#guardian-consent')
      await expect(form).toBeVisible()
      await form.getByRole('checkbox').check()
      await form.getByRole('button',{name:'법정대리인 동의 저장'}).click()
      await expect(form).toHaveCount(0)
      await expect(page.getByRole('button',{name:'법정대리인 동의 철회',exact:true})).toBeEnabled()
      expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(settings)
      await page.getByRole('button',{name:'커뮤니티 이용에 동의',exact:true}).click()
      await page.getByRole('button',{name:'커뮤니티 동의 철회',exact:true}).click()
      await expect(page.getByRole('button',{name:'커뮤니티 이용에 동의',exact:true})).toBeEnabled()
    }
    expect(server.agreed('guardian')).toBe(true)
    expect(server.agreed('community')).toBe(false)
    expect(server.calls.filter(c=>c.status>=400)).toEqual([])
  })

  test(`${plan}: failed re-consent keeps the form and can be retried on a narrow screen`, async ({page}) => {
    await page.setViewportSize({width:390,height:844})
    const server = await consentServer(page, plan)
    await page.goto(settings)
    await withdraw(page,'법정대리인 동의')
    const form = page.locator('#guardian-consent')
    await form.getByRole('checkbox').check()
    server.failNextSave()
    await form.getByRole('button',{name:'법정대리인 동의 저장'}).click()
    await expect(page.getByRole('alert').filter({hasText:'동의를 저장하지 못했습니다.'})).toBeVisible()
    await expect(form.getByRole('checkbox')).toBeChecked()
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(settings)
    await form.getByRole('button',{name:'법정대리인 동의 저장'}).click()
    await expect(form).toHaveCount(0)
    await expect(page.getByRole('button',{name:'법정대리인 동의 철회',exact:true})).toBeEnabled()
    expect(server.agreed('guardian')).toBe(true)
  })

  test(`${plan}: a consent replaced in another tab refreshes the withdrawal target`, async ({page}) => {
    const server = await consentServer(page, plan)
    await page.goto(settings)
    await page.getByRole('button',{name:'법정대리인 동의 철회',exact:true}).click()
    server.replaceGuardian()
    const dialog = page.getByRole('dialog',{name:'동의를 철회할까요?'})
    await dialog.getByRole('button',{name:'동의 철회하기',exact:true}).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('status').filter({hasText:'동의 상태가 변경되어'})).toBeVisible()
    await withdraw(page,'법정대리인 동의')
    await expect(page.locator('#guardian-consent')).toBeVisible()
    expect(server.calls.filter(c=>c.status>=400).map(c=>c.status)).toEqual([409])
    expect(server.agreed('guardian')).toBe(false)
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(settings)
  })
}
