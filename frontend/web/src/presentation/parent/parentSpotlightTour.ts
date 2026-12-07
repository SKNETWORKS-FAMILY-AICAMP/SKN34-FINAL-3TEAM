export type ParentTourSectionId = 'journal' | 'report' | 'settings' | 'devices' | 'billing' | 'chat' | 'help' | 'support' | 'support-results' | 'notices' | 'notifications'

export type ParentSpotlightStep = {
  id: string
  section: ParentTourSectionId
  title: string
  body: string
  target: string
  menuPath?: string
  route?: string
}

export const spotlightSections: { id: ParentTourSectionId; title: string; route?: string }[] = [
  { id: 'journal', title: '학습 현황', route: '/parent/journal' },
  { id: 'report', title: '리포트', route: '/parent/report' },
  { id: 'settings', title: '계정·자녀 설정', route: '/parent/settings' },
  { id: 'devices', title: '기기·PIN', route: '/parent/devices' },
  { id: 'billing', title: '이용권·결제', route: '/parent/billing' },
  { id: 'chat', title: '기록에 물어보기', route: '/parent/report?view=chat' },
  { id: 'help', title: '이용 도움말', route: '/parent/help' },
  { id: 'support', title: '문의·오류 신고', route: '/parent/support' },
  { id: 'support-results', title: '신고·문의 처리 결과', route: '/parent/support/results' },
  { id: 'notices', title: '공지·점검', route: '/parent/notices' },
  { id: 'notifications', title: '알림', route: '/parent/notifications' },
]

const target = (name: string) => `[data-parent-tour="${name}"]`

/** Keep the same order for every account, including pages with no records. */
export const spotlightSteps: ParentSpotlightStep[] = [
  {
    id: 'header-child', section: 'journal', title: '자녀 선택',
    body: '해당 메뉴에서 자녀를 선택할 수 있습니다.',
    target: '.parent-header-child-picker select[aria-label="현재 자녀 선택"]',
  },
  {
    id: 'header-notifications', section: 'journal', title: '알림',
    body: '해당 아이콘을 누르면 알림을 확인할 수 있습니다.',
    target: '.ws-header .notification-trigger[aria-label="알림 열기"]',
  },
  {
    id: 'journal-period', section: 'journal', title: '조회 기간',
    body: '시작일과 종료일을 바꾸면 해당 기간의 학습 현황을 확인할 수 있습니다.',
    route: '/parent/journal', target: target('dashboard-period'),
  },
  {
    id: 'journal-weekly-report', section: 'journal', title: '최근 주간 리포트',
    body: '최근 완성된 주간 리포트를 엽니다. 리포트가 없을 때도 예시 보기로 구성을 확인할 수 있습니다.',
    route: '/parent/journal', target: target('dashboard-weekly-report'),
  },
  {
    id: 'journal-summary', section: 'journal', title: '이번 기간의 학습',
    body: '선택한 기간에 답변한 활동 수와 생각 활동별 기록 수를 확인합니다.',
    route: '/parent/journal', target: target('dashboard-summary'),
  },
  {
    id: 'journal-process', section: 'journal', title: '학습 과정',
    body: '활동 완료와 참여, 생각을 덧붙인 기록을 수치로 확인합니다.',
    route: '/parent/journal', target: target('dashboard-process'),
  },
  {
    id: 'journal-thinking', section: 'journal', title: '다섯 가지 생각 활동',
    body: '생각 활동별 기록을 살펴봅니다. 기록 보기 버튼을 누르면 해당 활동의 문제와 답변을 확인합니다.',
    route: '/parent/journal', target: target('dashboard-thinking'),
  },
  {
    id: 'journal-details', section: 'journal', title: '생각 활동 전체 보기·참여 기록',
    body: '생각 활동 전체 보기에서 활동 목록을, 참여 기록에서 학습 참여 내역을 확인합니다.',
    route: '/parent/journal', target: target('dashboard-details'),
  },
  {
    id: 'report-switch', section: 'report', title: '리포트·기록에 물어보기',
    body: '리포트를 보거나 기록에 물어보기 화면으로 전환합니다. 기록 질문 기능은 이용권에 따라 제공됩니다.',
    route: '/parent/report', target: target('insights-switch'),
  },
  {
    id: 'report-example', section: 'report', title: '주간 리포트 예시 보기',
    body: '실제 자녀 기록과 구분된 예시 리포트를 열어 구성과 항목을 확인합니다.',
    route: '/parent/report', target: target('reports-example'),
  },
  {
    id: 'report-period', section: 'report', title: '주간·일일 리포트',
    body: '주간·일일을 고르고, 준비된 리포트 중 확인할 날짜를 선택합니다.',
    route: '/parent/report', target: target('reports-period'),
  },
  {
    id: 'report-actions', section: 'report', title: '리포트 전체 보기·질문·다운로드',
    body: '전체 보기에서 문제·답변과 상세 기록을 확인하고, 다운로드로 파일을 저장합니다. 이 리포트로 질문하기는 현재 리포트를 연결한 질문 화면을 엽니다.',
    route: '/parent/report', target: target('reports-actions'),
  },
  {
    id: 'report-books', section: 'report', title: '추억 그림책',
    body: '기념 액자에 담긴 그림과 자녀의 답을 그림책으로 만듭니다. 발급 조건을 확인하고 준비된 그림책을 내려받을 수 있습니다.',
    route: '/parent/report', target: target('reports-books'),
  },
  {
    id: 'settings-heading', section: 'settings', title: '계정·자녀 설정',
    body: '프로필, 공개·동의, 계정 관리 탭에서 필요한 설정을 선택합니다.',
    route: '/parent/settings', target: target('settings-heading'),
  },
  {
    id: 'settings-profile', section: 'settings', title: '프로필',
    body: '가족 프로필을 확인하고 자녀를 선택하거나 등록합니다.',
    route: '/parent/settings', target: target('settings-profile'),
  },
  {
    id: 'settings-sharing', section: 'settings', title: '공개·동의',
    body: '학습 기록 공개와 항목별 동의 상태를 확인합니다. 해당 항목에서 동의 철회와 재동의를 진행합니다.',
    route: '/parent/settings', target: target('settings-sharing'),
  },
  {
    id: 'settings-account', section: 'settings', title: '계정 관리',
    body: '로그인 아이디와 자녀 이관을 확인하고, 연결 해제·삭제·탈퇴를 관리합니다.',
    route: '/parent/settings', target: target('settings-account'),
  },
  {
    id: 'devices-heading', section: 'devices', title: '기기 및 PIN',
    body: '자녀 로그인과 보호자 화면 전환에 사용할 번호, 연결된 기기를 관리합니다.',
    route: '/parent/devices', target: target('devices-heading'),
  },
  {
    id: 'devices-pin', section: 'devices', title: '자녀 PIN',
    body: '자녀별 PIN 관리에서 학생 로그인에 사용할 번호를 정하거나 변경합니다.',
    route: '/parent/devices', target: target('devices-pin'),
  },
  {
    id: 'devices-guardian', section: 'devices', title: '보호자 비밀번호',
    body: '학생 화면에서 보호자 화면으로 돌아올 때 사용할 비밀번호를 설정합니다.',
    route: '/parent/devices', target: target('devices-guardian'),
  },
  {
    id: 'devices-learning', section: 'devices', title: '학습 기기',
    body: '연결된 기기와 각 기기에 등록된 자녀를 확인합니다. 기기 관리에서 등록을 해제할 수 있습니다.',
    route: '/parent/devices', target: target('devices-learning'),
  },
  {
    id: 'devices-connect', section: 'devices', title: '기기 연결',
    body: '학습할 자녀를 선택해 등록 코드를 만듭니다. 자녀가 사용할 기기에서 QR이나 코드로 연결합니다.',
    route: '/parent/devices', target: target('devices-connect'),
  },
  {
    id: 'billing-heading', section: 'billing', title: '이용권·결제',
    body: '선택한 자녀의 이용권과 결제 내역을 확인합니다.',
    route: '/parent/billing', target: target('billing-heading'),
  },
  {
    id: 'billing-change-plan', section: 'billing', title: '이용권 변경',
    body: '무료와 프리미엄의 혜택과 가격을 비교하고 변경할 이용권을 선택합니다.',
    route: '/parent/billing', target: target('billing-change-plan'),
  },
  {
    id: 'billing-current-plan', section: 'billing', title: '현재 이용권',
    body: '선택한 자녀가 사용 중인 이용권과 포함된 혜택을 확인합니다.',
    route: '/parent/billing', target: target('billing-current-plan'),
  },
  {
    id: 'billing-history', section: 'billing', title: '결제·취소·환불 내역',
    body: '거래별 결제 상태와 취소·환불 진행 내역을 확인합니다.',
    route: '/parent/billing', target: target('billing-history'),
  },
  {
    id: 'chat-period', section: 'chat', title: '질문할 기록의 기간',
    body: '질문할 학습 기록의 기간을 확인합니다. 리포트에서 연결한 대화는 해당 리포트의 기록을 사용합니다.',
    target: '.parent-chat-header .chat-period-control',
  },
  {
    id: 'chat-history', section: 'chat', title: '대화와 연결한 기록',
    body: '이전 대화를 선택하거나 새로운 대화를 시작합니다. 필요 없는 대화는 휴지통으로 지울 수 있습니다. 리포트에서 들어온 경우에는 질문에 연결한 리포트를 확인합니다.',
    target: '.pc-layout > aside > h3',
  },
  {
    id: 'chat-question', section: 'chat', title: '기록에 질문하기',
    body: '자녀의 학습 기록에 대해 궁금한 내용을 적어 질문합니다. 이용권에 따라 질문 기능 제공 여부가 달라질 수 있습니다.',
    target: '.pc-composer textarea, .pc-conversation-panel .premium-compare-link, .pc-thread > p.ws-card',
  },
  {
    id: 'help-topics', section: 'help', title: '도움말 읽기',
    body: '궁금한 도움말 제목을 누르면 자세한 이용 방법을 펼쳐 볼 수 있습니다.',
    target: '.service-help .parent-page-head',
  },
  {
    id: 'help-contact', section: 'help', title: '문의와 접수 내역',
    body: '도움말로 해결되지 않은 내용은 문의하기로 접수하고, 내 접수 내역 보기에서 처리 상태를 확인합니다.',
    target: '.service-help-footer',
  },
  {
    id: 'support-kind', section: 'support', title: '문의 종류 선택',
    body: '일반 이용 문의와 학습 결과 오류 중 접수하려는 내용을 선택합니다.',
    target: '.support-kind-tabs',
  },
  {
    id: 'support-form', section: 'support', title: '문의 내용 작성',
    body: '유형과 내용을 작성한 뒤 접수하기를 누릅니다. 비밀번호나 실제 아동 개인정보는 적지 마세요.',
    target: '.support-compose textarea',
  },
  {
    id: 'support-results-list', section: 'support-results', title: '신고·문의 처리 결과',
    body: '내 신고와 내 문의 목록에서 접수 내용을 선택하면 처리 상태와 답변을 확인할 수 있습니다.',
    target: '.ws-main h1',
  },
  {
    id: 'notices-filter', section: 'notices', title: '공지 찾기',
    body: '공지 종류를 선택하거나 제목으로 검색해 필요한 공지를 찾습니다.',
    target: '.service-notices .service-list-tools',
  },
  {
    id: 'notices-read', section: 'notices', title: '공지 내용 보기',
    body: '공지 제목을 누르면 상세 내용과 게시 기간을 확인할 수 있습니다.',
    target: '.service-notices .service-reading-list > details:first-child > summary, .service-notices .service-empty',
  },
  {
    id: 'notifications-tabs', section: 'notifications', title: '알림 목록과 수신 설정',
    body: '알림 목록에서 도착한 소식을 확인하고, 수신 설정에서 받을 앱 안 알림을 선택합니다.',
    target: '.notification-center .notification-tabs',
  },
]

/** Child/date filters do not start another tour; chat has its own visible controls. */
export function parentTourSectionForRoute(pathname: string, search = ''): ParentTourSectionId | null {
  const path = pathname.replace(/\/$/, '')
  if (path === '/parent/report' && new URLSearchParams(search).get('view') === 'chat') return 'chat'
  return spotlightSections.find(section => section.route === path)?.id ?? null
}

export function parentTourSeenKey(loginId: string, section: ParentTourSectionId): string {
  return `parent-spotlight:seen:v2:${encodeURIComponent(loginId)}:${section}`
}
