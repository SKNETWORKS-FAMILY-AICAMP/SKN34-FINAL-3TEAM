import { test, expect, type Page } from '@playwright/test'
import type { ConsentDocument, ConsentHistory } from '../../src/domain/parent'
import { parentTourSeenState } from '../support/parentTour.ts'

async function consentServer(page: Page, plan: 'FREE' | 'PREMIUM') {
  const seen = parentTourSeenState('http://127.0.0.1:5279', `synthetic-${plan}`)
  await page.addInitScript(entries => entries.forEach(({ name, value }) => localStorage.setItem(name, value)), seen.origins[0].localStorage)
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
      const body = request.postDataJSON() as { childId?: string; consents: {documentId: string; version: string; agreed: boolean}[] }
      if (body.consents.some(choice => !documents.some(doc => doc.documentId === choice.documentId && doc.version === choice.version)))
        return json({status:409,code:'CONSENT_DOCUMENT_CHANGED',title:'동의 문서가 변경되었습니다.'},409)
      if (!body.childId && ['terms','privacy'].some(id => !body.consents.some(choice => choice.documentId === id && choice.agreed)))
        return json({status:400,code:'CONSENT_REQUIRED',title:'계정 필수 동의를 모두 확인해 주세요.'},400)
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
    if (path === '/children') return ready() ? json({items:[{id:'child',nickname:'테스트 자녀',grade:5,birthYear:2015,guardianConsentRequired:!agreed(documents.find(doc=>doc.kind==='GUARDIAN')!.documentId)}]}) : json({status:403,code:'CONSENT_REQUIRED',title:'필수 동의가 필요합니다.'},403)
    if (path.endsWith('/entitlement')) return json({childId:'child',product:{code:plan,name:plan},status:plan === 'FREE' ? 'FREE' : 'ACTIVE',conversationEnabled:plan === 'PREMIUM',narrativeEnabled:plan === 'PREMIUM'})
    if (path === '/notifications') return json({items:[],page:0,size:20,hasNext:false})
    if (path === '/notifications/stream') return route.abort()
    return json({items:[]})
  })
  return { calls, agreed, failNextSave: () => { failSave = true }, replaceGuardian: () => {
    const entry = latest('guardian')!
    entry.status = 'WITHDRAWN'
    rows.unshift({ ...entry, consentId: `external-${++serial}`, status: 'AGREED', withdrawnAt: null })
  }, changeGuardianDocument: () => {
    documents[2] = { ...documents[2], documentId: 'guardian-v3', version: '3', content: '개정된 합성 법정대리인 동의서' }
  } }
}

const settings = '/parent/settings?childId=child&section=sharing&from=2026-11-25&to=2026-12-01'
async function withdraw(page: Page, title: string) {
  await page.getByRole('button', {name:`${title} 철회`,exact:true}).click()
  await page.getByRole('dialog',{name:'동의를 철회할까요?'}).getByRole('button',{name:'동의 철회하기',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'동의를 철회할까요?'})).toHaveCount(0)
}
async function openAgreement(page: Page, title: string) {
  await page.getByRole('button',{name:`${title} 재동의`,exact:true}).click()
  const dialog = page.getByRole('dialog',{name:'동의 내용 확인',exact:true})
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button',{name:'동의하고 저장',exact:true})).toBeDisabled()
  return dialog
}
async function agreeInDialog(page: Page) {
  const dialog = page.getByRole('dialog',{name:'동의 내용 확인',exact:true})
  for (const checkbox of await dialog.getByRole('checkbox').all()) await checkbox.check()
  await dialog.getByRole('button',{name:'동의하고 저장',exact:true}).click()
  await expect(dialog).toHaveCount(0)
}

for (const plan of ['FREE','PREMIUM'] as const) {
  test(`${plan}: account withdrawal and re-consent preserve settings and still restrict protected pages`, async ({page}) => {
    const server = await consentServer(page, plan)
    await page.goto(settings)
    for (const title of ['이용약관','개인정보 동의','이용약관']) {
      await withdraw(page,title)
      await expect(page).toHaveURL(new RegExp(settings.replaceAll('?', '\\?')))
      await page.reload()
      const card = page.getByRole('article').filter({has:page.getByRole('heading',{name:`${title} v2`,exact:true})}).first()
      await expect(card.locator('.consent-entry-actions').getByRole('button',{name:`${title} 재동의`,exact:true})).toBeEnabled()
      const dialog = await openAgreement(page,title)
      await expect(dialog.getByRole('checkbox')).toHaveCount(1)
      await agreeInDialog(page)
      await expect(page.getByRole('button',{name:`${title} 철회`,exact:true})).toBeEnabled()
      expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(settings)
    }
    expect(server.calls.filter(c => c.status >= 400)).toEqual([])
    await withdraw(page,'이용약관')
    await page.goto('/parent/journal?childId=child')
    await expect(page).toHaveURL(/\/parent\/onboarding$/)
    await page.goto(settings)
    await expect(page.getByRole('button',{name:'이용약관 재동의',exact:true})).toBeVisible()
    expect(server.agreed('terms')).toBe(false)
  })

  test(`${plan}: guardian and optional consent can be withdrawn again after re-consent`, async ({page}) => {
    const server = await consentServer(page, plan)
    await page.goto(settings)
    for (let i=0;i<2;i++) {
      await withdraw(page,'법정대리인 동의')
      await openAgreement(page,'법정대리인 동의')
      await agreeInDialog(page)
      await expect(page.getByRole('button',{name:'법정대리인 동의 철회',exact:true})).toBeEnabled()
      expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(settings)
      await page.getByRole('button',{name:i === 0 ? '커뮤니티 이용에 동의' : '커뮤니티 이용 재동의',exact:true}).click()
      await agreeInDialog(page)
      await page.getByRole('button',{name:'커뮤니티 동의 철회',exact:true}).click()
      await expect(page.getByRole('button',{name:'커뮤니티 이용 재동의',exact:true})).toBeEnabled()
    }
    expect(server.agreed('guardian')).toBe(true)
    expect(server.agreed('community')).toBe(false)
    expect(server.calls.filter(c=>c.status>=400)).toEqual([])
  })

  test(`${plan}: failed re-consent keeps the form and can be retried on a narrow screen`, async ({page}, info) => {
    await page.setViewportSize({width:390,height:844})
    const server = await consentServer(page, plan)
    await page.goto(settings)
    await withdraw(page,'법정대리인 동의')
    const dialog = await openAgreement(page,'법정대리인 동의')
    await dialog.getByRole('checkbox').check()
    expect(await dialog.evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true)
    if (plan === 'FREE') await page.screenshot({path:info.outputPath('reconsent-dialog-narrow.png')})
    server.failNextSave()
    await dialog.getByRole('button',{name:'동의하고 저장'}).click()
    await expect(dialog.getByRole('alert').filter({hasText:'동의를 저장하지 못했습니다.'})).toBeVisible()
    await expect(dialog.getByRole('checkbox')).toBeChecked()
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(settings)
    await dialog.getByRole('button',{name:'동의하고 저장'}).click()
    await expect(dialog).toHaveCount(0)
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
    await expect(page.getByRole('button',{name:'법정대리인 동의 재동의',exact:true})).toBeVisible()
    expect(server.calls.filter(c=>c.status>=400).map(c=>c.status)).toEqual([409])
    expect(server.agreed('guardian')).toBe(false)
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(settings)
  })

  test(`${plan}: cancel and Escape leave consent withdrawn and reset the checkbox`, async ({page}, info) => {
    const server = await consentServer(page,plan)
    await page.goto(settings)
    await withdraw(page,'법정대리인 동의')
    const trigger = page.getByRole('button',{name:'법정대리인 동의 재동의',exact:true})
    if (plan === 'FREE') await page.screenshot({path:info.outputPath('reconsent-card.png')})
    const dialog = await openAgreement(page,'법정대리인 동의')
    await expect(dialog.getByText('합성 법정대리인 동의서',{exact:true})).toBeVisible()
    if (plan === 'FREE') await page.screenshot({path:info.outputPath('reconsent-dialog.png')})
    await dialog.getByRole('checkbox').check()
    await dialog.getByRole('button',{name:'취소',exact:true}).click()
    await expect(trigger).toBeFocused()
    await openAgreement(page,'법정대리인 동의')
    await expect(dialog.getByRole('checkbox')).not.toBeChecked()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(server.calls.filter(call=>call.method === 'POST' && call.path === '/me/consents')).toEqual([])
    expect(server.agreed('guardian')).toBe(false)
  })

  test(`${plan}: withdrawing both account consents requires checking both in the dialog`, async ({page}) => {
    const server = await consentServer(page,plan)
    await page.goto(settings)
    await withdraw(page,'이용약관')
    await withdraw(page,'개인정보 동의')
    await page.reload()
    const dialog = await openAgreement(page,'개인정보 동의')
    await expect(dialog.getByRole('checkbox')).toHaveCount(2)
    await dialog.getByRole('checkbox').first().check()
    await expect(dialog.getByRole('button',{name:'동의하고 저장'})).toBeDisabled()
    expect(server.agreed('terms')).toBe(false)
    expect(server.agreed('privacy')).toBe(false)
    await agreeInDialog(page)
    await expect(page.getByRole('button',{name:'이용약관 철회',exact:true})).toBeEnabled()
    await expect(page.getByRole('button',{name:'개인정보 동의 철회',exact:true})).toBeEnabled()
    expect(server.calls.filter(call=>call.status>=400)).toEqual([])
  })

  test(`${plan}: a changed document requires reopening and checking the latest version`, async ({page}) => {
    const server = await consentServer(page,plan)
    await page.goto(settings)
    await withdraw(page,'법정대리인 동의')
    const dialog = await openAgreement(page,'법정대리인 동의')
    server.changeGuardianDocument()
    await agreeInDialog(page)
    await expect(page.getByRole('status').filter({hasText:'동의 문서가 변경되었습니다.'})).toBeVisible()
    await openAgreement(page,'법정대리인 동의')
    await expect(dialog.getByText('개정된 합성 법정대리인 동의서',{exact:true})).toBeVisible()
    await expect(dialog.getByRole('checkbox')).not.toBeChecked()
    await agreeInDialog(page)
    await expect(page.getByRole('button',{name:'법정대리인 동의 철회',exact:true})).toBeEnabled()
    expect(server.calls.filter(call=>call.status>=400).map(call=>call.status)).toEqual([409])
  })
}
