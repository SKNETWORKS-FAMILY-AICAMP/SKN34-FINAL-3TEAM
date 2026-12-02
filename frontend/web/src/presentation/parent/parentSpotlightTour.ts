export type ParentTourSectionId = 'header' | 'menus' | 'journal' | 'report' | 'settings' | 'devices' | 'billing'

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
  { id: 'header', title: '상단 메뉴' },
  { id: 'menus', title: '메뉴 안내' },
  { id: 'journal', title: '학습 현황', route: '/parent/journal' },
  { id: 'report', title: '리포트·기록에 물어보기', route: '/parent/report' },
  { id: 'settings', title: '계정·자녀 설정', route: '/parent/settings' },
  { id: 'devices', title: '기기·PIN', route: '/parent/devices' },
  { id: 'billing', title: '이용권·결제', route: '/parent/billing' },
]

const target = (name: string) => `[data-parent-tour="${name}"]`

/** Keep the same order for every account, including pages with no records. */
export const spotlightSteps: ParentSpotlightStep[] = [
  {
    id: 'header-child', section: 'header', title: '자녀 선택',
    body: '해당 메뉴에서 자녀를 선택할 수 있습니다.',
    target: '.parent-header-child-picker select[aria-label="현재 자녀 선택"]',
  },
  {
    id: 'header-notifications', section: 'header', title: '알림',
    body: '해당 아이콘을 누르면 알림을 확인할 수 있습니다.',
    target: '.ws-header .notification-trigger[aria-label="알림 열기"]',
  },
  {
    id: 'menu-journal', section: 'menus', title: '학습 현황',
    body: '자녀의 학습량과 생각 활동별 기록을 확인합니다.',
    target: target('menu-journal'), menuPath: '/parent/journal',
  },
  {
    id: 'menu-report', section: 'menus', title: '리포트·기록에 물어보기',
    body: '일일·주간 리포트와 추억 그림책을 확인합니다. 기록에 물어보기에서는 자녀의 학습 기록에 대해 질문합니다.',
    target: target('menu-report'), menuPath: '/parent/report',
  },
  {
    id: 'menu-settings', section: 'menus', title: '계정·자녀 설정',
    body: '가족 프로필과 동의 여부, 계정 정보를 관리합니다.',
    target: target('menu-settings'), menuPath: '/parent/settings',
  },
  {
    id: 'menu-devices', section: 'menus', title: '기기·PIN',
    body: '자녀의 로그인 PIN과 보호자 비밀번호를 설정하고 학습 기기를 연결합니다.',
    target: target('menu-devices'), menuPath: '/parent/devices',
  },
  {
    id: 'menu-billing', section: 'menus', title: '이용권·결제',
    body: '이용권을 비교하고 현재 구독과 결제 내역을 확인합니다.',
    target: target('menu-billing'), menuPath: '/parent/billing',
  },
  {
    id: 'menu-support', section: 'menus', title: '이용 지원',
    body: '이용 지원에 대한 도움을 얻고 싶으면 해당 목록을 확인해 주세요.',
    target: target('support-links'), menuPath: '/parent/help',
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
    id: 'billing-compare', section: 'billing', title: '무료·프리미엄 비교',
    body: '무료와 프리미엄에서 제공하는 기능을 비교하는 영역으로 이동합니다.',
    route: '/parent/billing', target: target('billing-compare'),
  },
  {
    id: 'billing-change-plan', section: 'billing', title: '이용권 변경',
    body: '변경할 수 있는 이용권과 가격을 확인하는 목록을 엽니다.',
    route: '/parent/billing', target: target('billing-change-plan'),
  },
  {
    id: 'billing-subscriptions', section: 'billing', title: '현재 구독',
    body: '이용 기간과 자동 갱신 상태를 확인합니다. 구독이 있으면 결제수단과 자동 갱신을 관리할 수 있습니다.',
    route: '/parent/billing', target: target('billing-subscriptions'),
  },
  {
    id: 'billing-history', section: 'billing', title: '결제·취소·환불 내역',
    body: '거래별 결제 상태와 취소·환불 진행 내역을 확인합니다.',
    route: '/parent/billing', target: target('billing-history'),
  },
]

export function sectionStartIndex(id: ParentTourSectionId): number {
  const index = spotlightSteps.findIndex(step => step.section === id)
  return index < 0 ? spotlightSteps.length : index
}

export function nextSectionIndex(index: number): number {
  const section = spotlightSteps[index]?.section
  if (!section) return spotlightSteps.length
  const next = spotlightSteps.findIndex((step, candidate) => candidate > index && step.section !== section)
  return next < 0 ? spotlightSteps.length : next
}
