import { Suspense } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import type { Role } from '../../domain/classroom.ts'
import { useSession } from '../auth/sessionContext.ts'
import { roleStart } from '../../domain/navigation.ts'
import { parentLoginRequired } from '../../data/apiClient.ts'
import { useNotificationStream } from '../../data/notifications.ts'

export function RoleLayout({ role }: { role: Role }) {
  const { session, ready, loginPath } = useSession(),
    location = useLocation()
  // 동의·자녀 등록 전 학부모는 연결하지 않는다(동의 필요 응답이 온보딩 이동을 다시 일으키지 않도록).
  useNotificationStream(ready && session?.role === role && role !== 'STUDENT' && (session.nextAction ?? 'READY') === 'READY' ? role : null)
  if (!ready) return <p role="status">로그인 상태를 확인하고 있습니다.</p>
  // 관리자 주소는 학부모 로그인이 아니라 관리자 로그인으로 보낸다(#1199 A5)
  if (!session) return <Navigate to={role === 'ADMIN' ? '/admin/login' : parentLoginRequired() ? '/login' : role === 'STUDENT' ? '/student/login' : loginPath} replace state={{ from: location.pathname + location.search }} />
  if (role === 'ADMIN' && session.role === 'PARENT') return <Navigate to="/admin/login" replace />
  const transferInbox = location.pathname === '/parent/transfers'
  const accountSettings = location.pathname === '/parent/settings' && ['account', 'sharing'].includes(new URLSearchParams(location.search).get('section') ?? '')
  if (session.role === 'PARENT' && session.nextAction && session.nextAction !== 'READY' && !transferInbox && !accountSettings && location.pathname !== session.startPath && !['/parent/account','/parent/help','/parent/support','/parent/billing'].includes(location.pathname))
    return <Navigate to={session.startPath ?? '/parent/onboarding'} replace />
  if (session.role !== role) return <Navigate to={roleStart(session.role)} replace />
  return (
    <div data-role-layout={role.toLowerCase()}>
      <Suspense fallback={<PageLoading />}>
        <Outlet />
      </Suspense>
    </div>
  )
}
/** 지연 로딩하는 화면 코드를 받는 동안 표시한다. */
export function PageLoading() {
  return <p role="status">화면을 불러오고 있습니다.</p>
}
export function LoginGate() {
  const { session, ready, loginPath } = useSession()
  const location = useLocation()
  if (!ready) return <p role="status">로그인 상태를 확인하고 있습니다.</p>
  // Explicit guardian entry wins over the previous student route while state updates settle.
  if (!session && location.pathname === '/login' && parentLoginRequired()) return <Outlet />
  if (!session && loginPath === '/student/login' && location.pathname !== loginPath) return <Navigate to={loginPath} replace />
  // 학부모로 로그인한 탭에서도 관리자 로그인 주소는 관리자 로그인 화면을 보여 준다(#1199 A5)
  if (session?.role === 'PARENT' && location.pathname === '/admin/login') return <Outlet />
  return session ? <Navigate to={session.startPath ?? roleStart(session.role)} replace /> : <Outlet />
}
