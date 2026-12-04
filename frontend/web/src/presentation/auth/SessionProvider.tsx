import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { Session, DemoScenario } from '../../domain/classroom.ts'
import { restoreSession } from '../../data/classroom/useClassroom.ts'
import { queryClient } from '../../data/queryClient.ts'
import { ApiError, watchStudentActivity, watchAuthChange, waitForPendingRefresh, hasAccessToken, parentLoginRequired, prepareLoginEntry } from '../../data/apiClient.ts'
import { adultLoginPath, landingLoginEntry } from '../../domain/navigation.ts'
import { AuthContext } from './sessionContext.ts'

/** 관리자 화면에서 로그아웃·세션 정리되면 학부모가 아닌 관리자 로그인으로 보낸다(#1205). */
const adminArea = (path: string) => path === '/admin' || path.startsWith('/admin/')

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const currentSession = useRef(session)
  useEffect(() => { currentSession.current = session }, [session])
  const [ready, setReady] = useState(false)
  const [loginPath, setLoginPath] = useState<'/login' | '/student/login'>('/login')
  const [selected, setSelected] = useState('')
  const [restoreError, setRestoreError] = useState('')
  const [expired, setExpired] = useState(false)
  const [scenario, setScenario] = useState<DemoScenario>('normal')
  const [retry, setRetry] = useState(0)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  // 세션이 먼저 비워지고 주소 이동은 나중에 끝나므로, 관리자 주소에 있는 동안은 관리자 로그인을 로그인 경로로 쓴다.
  const effectiveLoginPath = loginPath === '/login' && adminArea(pathname) ? '/admin/login' : loginPath

  useEffect(() => {
    const stopStudentActivity = watchStudentActivity()
    let revision = 0
    let active = true
    const clear = () => { currentSession.current = null; setSession(null); setSelected(''); queryClient.clear(); setRestoreError('') }
    const parentEntry = () => {
      setLoginPath('/login'); revision++; clear(); setReady(true); setExpired(false)
      const target = adultLoginPath(window.location.pathname)
      if (window.location.pathname !== target) navigate(target, { replace: true })
    }
    const studentEntry = () => {
      setLoginPath('/student/login')
      revision++
      clear()
      setReady(true)
      setExpired(false)
      const { pathname, search } = window.location
      // QR로 연 /student/login?code=…는 그대로 둔다. 초기 인증 확인에서 코드를 지우면 등록할 수 없다.
      if (pathname !== '/student/login') navigate('/student/login', {
        replace: true,
        state: pathname.startsWith('/student/') && pathname !== '/student/login' ? { from: pathname + search } : undefined,
      })
    }
    const expire = () => { setLoginPath('/login'); revision++; clear(); setReady(true); setExpired(true) }
    const restore = async (fresh: boolean, background = false) => {
      const entry = !fresh && landingLoginEntry(window.location.pathname, window.location.search)
      if (entry) {
        // 다른 역할의 이전 세션으로 되돌아가지 않고, 선택한 기존 로그인·가입 폼을 연다 (#724).
        prepareLoginEntry(entry)
        revision++; clear(); setLoginPath(entry === '/student/login' ? '/student/login' : '/login')
        setReady(true); setExpired(false)
        const params = new URLSearchParams(window.location.search)
        params.delete('entry')
        const search = params.toString()
        navigate(`${entry}${search ? `?${search}` : ''}${window.location.hash}`, { replace: true })
        return
      }
      if (parentLoginRequired() && window.location.pathname !== '/oauth/complete' && !window.location.pathname.startsWith('/student/')) {
        parentEntry(); return
      }
      if (!fresh && window.location.pathname.startsWith('/student/') && !hasAccessToken()) { studentEntry(); return }
      const current = ++revision
      if (!background) setReady(false)
      try {
        if (fresh) await waitForPendingRefresh()
        const next = await restoreSession(fresh)
        if (active && current === revision) { currentSession.current = next; setSession(next); setLoginPath(next.role === 'STUDENT' ? '/student/login' : '/login'); setExpired(false) }
      } catch (error) {
        if (!active || current !== revision) return
        if (error instanceof ApiError && error.problem.status === 401) {
          clear()
          if (window.location.pathname.startsWith('/student/') && window.location.pathname !== '/student/login')
            navigate('/student/login', { replace: true })
        } else {
          // core-service가 꺼져 있으면 Vite 프록시가 502를 준다. 로그인 상태 실패와 구분해 원인을 알린다.
          const down = error instanceof TypeError || (error instanceof ApiError && [502, 503, 504].includes(error.problem.status))
          setRestoreError(down ? 'SERVER_DOWN' : '로그인 상태를 확인하지 못했습니다. 잠시 후 새로고침해 주세요.')
        }
      } finally { if (active && current === revision) setReady(true) }
    }
    const changed = () => { setLoginPath('/login'); clear(); void restore(true) }
    let checkingConsent = false
    const consentRequired = () => {
      if (checkingConsent || currentSession.current?.nextAction === 'CONSENT_REQUIRED') return
      checkingConsent = true
      // 동의 오류는 로그아웃이 아니다. 허용된 문의·결제 화면과 입력 상태를 유지한다.
      void restore(true, true).finally(() => { checkingConsent = false })
    }
    const stop = watchAuthChange((mode) => {
      if (mode === 'STUDENT') studentEntry()
      else if (mode === 'LOGOUT') {
        setLoginPath('/login'); revision++; clear(); setReady(true); setExpired(false)
        // 다른 탭의 로그아웃이어도 관리자 탭은 관리자 로그인으로 간다.
        navigate(adminArea(window.location.pathname) ? '/admin/login' : '/login', { replace: true })
      } else changed()
    })
    window.addEventListener('sagomungchi:session-expired', expire)
    window.addEventListener('sagomungchi:student-auth-required', studentEntry)
    window.addEventListener('sagomungchi:parent-login-required', parentEntry)
    window.addEventListener('sagomungchi:session-changed', changed)
    window.addEventListener('sagomungchi:consent-required', consentRequired)
    void restore(false)
    return () => {
      active = false
      stop()
      stopStudentActivity()
      window.removeEventListener('sagomungchi:session-expired', expire)
      window.removeEventListener('sagomungchi:student-auth-required', studentEntry)
      window.removeEventListener('sagomungchi:parent-login-required', parentEntry)
      window.removeEventListener('sagomungchi:session-changed', changed)
      window.removeEventListener('sagomungchi:consent-required', consentRequired)
    }
  }, [navigate, retry])
  return <AuthContext.Provider value={{ session, setSession, ready, loginPath: effectiveLoginPath, selected, setSelected, expired, setExpired, scenario, setScenario }}>
    {restoreError ? (
      <main style={{ maxWidth: 560, margin: '15vh auto', padding: '0 20px', fontFamily: 'system-ui, sans-serif', lineHeight: 1.6 }}>
        {restoreError === 'SERVER_DOWN' ? (
          <>
            <p role="alert"><strong>서버(core-service)에 연결하지 못했습니다.</strong> 로그인 상태를 확인할 수 없어 화면을 열지 않았습니다.</p>
            {import.meta.env.DEV && (
              <p>
                로컬 개발: 저장소 루트에서 <code>docker compose up --build</code>로 백엔드를 띄운 뒤 새로고침하거나,
                백엔드 없이 화면만 보려면 <code>VITE_API_MOCK=true</code>로 <code>npm run dev</code>를 실행해 주세요.
              </p>
            )}
          </>
        ) : (
          <p role="alert">{restoreError}</p>
        )}
        <button onClick={() => { setRestoreError(''); setReady(false); setRetry(value => value + 1) }}>로그인 상태 다시 확인</button>
      </main>
    ) : children}
  </AuthContext.Provider>
}
