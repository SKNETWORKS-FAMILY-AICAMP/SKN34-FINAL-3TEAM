# 인증·계정

계약은 [API 명세](../design/api-spec.md) 3.11·5.1·5.3·5.4·5.6과 [core OpenAPI](../../contracts/openapi/core-service.yaml), 저장 구조는 [ERD](../design/erd.md) 3.1.

## 1. Google OAuth·토큰 (#36)

- Google Authorization Code + PKCE S256을 core 콜백에서 처리. `authorize` → Google → `callback`(refresh 쿠키 설정) → web `/oauth/complete` → `POST /auth/refresh` → `GET /me`. 서비스 토큰은 URL에 넣지 않음
- access JWT는 HS256(Spring Security JOSE), 부모·관리자 기본 15분·프론트 메모리 보관. 학생은 #995에서 기본 미사용 30분·탭 sessionStorage 보관 및 유효 Bearer 갱신으로 변경(18장). refresh는 256비트 난수·SHA-256 해시 저장, HttpOnly·Secure·SameSite=Strict, 부모·관리자 세션은 최초 발급부터 7일(회전으로 연장 안 함). 학생은 refresh 없음
- Google ID 토큰은 JWKS 서명·iss·aud·exp·nonce 검증. OAuth 상태 쿠키는 HttpOnly·SameSite=Lax·10분. web origin과 `/api`는 동일 origin, 쿠키 API는 Origin·`X-Requested-With` 검사
- 계정 식별은 `(oauth_provider, oauth_subject)`. 이메일은 연락 정보이며 기존 이메일 계정과 자동 연결하지 않음(같은 이메일은 `ACCOUNT_EXISTS`). 기존 계정에 가짜 subject를 채우지 않고 비밀번호 컬럼은 nullable로 보존·사용 중단. 신규 계정은 PARENT, 관리자는 운영자가 role·권한 지정(관리자 ID·비밀번호 로그인은 11장 `admin_credential`, 학부모 ID·비밀번호 가입·로그인은 12장 `parent_credential`)
- 매 요청에서 DB의 세션·계정·연결 상태 확인. 로그아웃·역할 전환 후 이전 access 즉시 거부. refresh는 원자적으로 1회 소비한다. 재사용을 감지하면 해당 세션과 그 세션에서 동석으로 들어간 학생 세션을 같이 폐기한다(#1055).
- 같은 브라우저의 탭은 역할을 공유하며 Web Locks로 refresh·전환·로그아웃을 직렬화하고 BroadcastChannel로 알림. 학생 전환을 받은 탭은 토큰·캐시를 지우고 학생 진입 화면으로. 보호자 복귀는 보호자 비밀번호(7장) 또는 다시 로그인(Google 또는 아이디, 12장)
- 키: JWT 키는 base64 32바이트 이상 난수, core에만 Secret으로 주입. 단일 HS256 키라 교체 시 기존 access·OAuth 상태 토큰이 무효화됨. Google 키가 없으면 로그인 시작은 명시적 503(가짜 로그인 없음)
- Google SSO가 보호자 본인 재확인을 보장하지는 않음(추가 본인 확인은 별도 제품 정책)

## 2. 동의·자녀 등록 (#37)

- 저장 형식은 웹 `Consent`의 `{documentId,version,agreed}` 유지. TERMS·PRIVACY는 계정, GUARDIAN은 자녀 범위. 자녀 등록은 프로필과 GUARDIAN 동의를 한 트랜잭션
- P20(#388, [기획 3.2](planning.md#32-커뮤니티-p20)): 선택 동의 문서 `COMMUNITY`(자녀 범위) 추가. 없으면 학생 커뮤니티 공개를 켤 수 없고, 철회 시 공개 설정을 끄고 공유물을 비공개로 바꾼다
- 현재 문서는 KST 시행일 이하에서 `effective_from`·`created_at`·`id` 내림차순 첫 문서(버전 문자열 비교 안 함). 문서 미게시는 503, 앱이 본문을 생성하지 않음. 1.0 문서 3종은 core V25가 게시(#235, 8장)
- 선택 거부도 `agreed=false`로 기록. 같은 선택 재전송은 행 재사용, 변경·철회 후 재동의는 새 행. 판정은 같은 문서·주체·자녀의 최신 행만. 현재 문서·권한 조회는 MyBatis 캐시를 쓰지 않음
- 보호자 계정 행 `FOR UPDATE`로 동의 변경·철회·등록을 직렬화, LINKED 연결 수로 최대 3명. 나이를 계산해 P01(전원 14세 미만 간주)을 바꾸지 않음
- 필터 예외: 동의 전에는 `GET /me`, `GET·POST /me/consents`, 철회만 허용(PATCH /me로 동의 검사를 건너뛰지 못하게 메서드까지 제한). `/children/{UUID}` 경로는 현재 scope 검사
- 기록 유무: `hasRecords` boolean|null, `recordState` AVAILABLE·UNAVAILABLE·CONSENT_REQUIRED. learning 전용 `exists` API(사용자 승인으로 #27보다 먼저 최소 구현)를 호출하며, 공급자 장애·계약 위반은 null·UNAVAILABLE(기록 없음으로 바꾸지 않음), 동의 없는 자녀는 원격 조회 없이 CONSENT_REQUIRED
- 기록 조회 경로는 guardianship → learning `LearningRecordService` → `LearningRecordClient` → `LearningClient`(학생 전용 `LearningProxyService`와 분리, `learning-json` 서킷 공유). 최대 3명을 virtual thread로 병렬 조회하고 컨텍스트는 finally에서 정리
- `plan`은 이 API에서 만들지 않음(상품 연동 후속)

## 3. 계정 관리·재인증·삭제·탈퇴 (#45)

- 재인증 토큰 5분·세션/작업/자녀 결합·1회 사용(사용자 결정). Google 계정 확인은 비밀번호·MFA 재입력을 보장하지 않음
- 재인증 사용 절차(#58 당시 PIN 변경 예. PIN 설정은 15절에서 재인증을 제거했고, 같은 절차를 탈퇴·보호자 비밀번호·자녀 해제 등에 쓴다)
  1. 원래 세션에서 `POST /me/reauth {"purpose":"PIN_CHANGE","childId":...}`(Origin·`X-Requested-With` 필요)
  2. 응답 `authorizationUrl`을 새 창에서 열어 Google 확인. Google 콘솔에 `<webOrigin>/api/v1/auth/google/reauth/callback` 등록 필요. callback은 VERIFIED 안내만, 로그인·refresh는 바꾸지 않음
     - #425: callback은 JSON 대신 안내 HTML. 같은 출처 `BroadcastChannel('sagomungchi-reauth')`로 challengeId만 알리고 창을 닫음(닫히지 않으면 안내 문구). 팝업 `opener=null` 유지 때문에 postMessage는 쓰지 않음. CSP nonce·`no-store`·`no-referrer`·`nosniff`. 실패도 스크립트 없는 안내 HTML(403)
  3. 원래 세션에서 `{"challengeId":...}`로 `reauthToken` 1회 수령(메모리 보관). 웹은 `useReauthReturn`(`frontend/web/src/data/reauthReturn.ts`)으로 채널 알림을 받으면 자동 수령, 수동 "완료 확인"은 대체 수단
  4. 변경 요청의 `X-Reauth-Token`. 서비스는 권한 검사 후 같은 트랜잭션에서 `ReauthenticationService.consume(...)`(MANDATORY, 실패 시 소비도 롤백)
- 탈퇴 자격 조회용 최소 payment service·repository(결제 쓰기 없음), P09 core 대화·근거 삭제용 conversation service. 기능 간 접근은 service 경유
- 재인증·서비스별 완료 행은 V9. 상태 조회 영수증(`statusToken`)은 탈퇴 후 로그인 차단과 상태 조회를 함께 제공하기 위한 최소 계약
- RECORDS 삭제 이후 학습 재개는 하위 서비스 삭제 표식 수명주기가 정해지지 않아 자동 허용하지 않음(완료 후에도 `DELETION_REQUESTED`로 차단 유지)
- 동의 철회·연결 해제 뒤에도 삭제·연결 해제·삭제 상태 조회는 보호자 등록 이력과 재인증으로 접근 가능(일반 자녀 경로의 scope 검사는 유지)
- P09 개정(#386~#389): 자녀 기록 삭제·탈퇴 시 커뮤니티 공유물·남긴 반응·포인트 원장·잔액·해금·착용 정보·`mission_daily_usage`도 함께 파기. #289 이관 수락 시 공유물은 새 보호자 `COMMUNITY` 동의 전까지 비공개

## 4. 학생 기기·PIN 로그인 (P01 개정, #58)

### 배경과 결정

기존 P01은 학부모 로그인 → 자녀 선택 → `POST /auth/student-sessions`로만 학생 세션을 만들어 학부모 부재 시 자녀 단독 학습이 불가능했음. 참고한 서비스: Khan Academy(자녀 아이디·비밀번호), Seesaw·ClassDojo(코드·QR), Epic(프로필 + PIN), Google Family Link(기기 추가 시 학부모 승인).

| 방식 | 판단 |
|---|---|
| 자녀 아이디·비밀번호 | 초3~6이 관리하기 어렵고 유출 시 어느 기기에서나 사용 가능 → 비채택 |
| QR·코드 단독 | 코드가 소지형 자격증명이라 종이·사진 유출에 취약 → 기기 등록 수단으로만 |
| PIN 단독 | 4~6자리는 추측 공격에 약함 → 비채택 |
| **학부모 승인 기기 등록 + 자녀 PIN** | 기기(소지)와 PIN(지식) 2요소, 자녀가 이메일·OTP를 관리하지 않음 → **채택** |

### 구현 결정

- 기기는 등록일부터 고정 90일(사용 시 연장 없음), PIN 5회 실패 잠금, 학생 access TTL은 `AUTH_STUDENT_ACCESS_TTL`
- 부모 세션을 바꾸지 않고 학생 전용 `auth_session`을 만듦(refresh 없음). 기기 해제는 다음 PIN 로그인부터 차단, 기존 access는 만료까지 유효
- account가 기기·페어링·학생 토큰, guardianship이 PIN 저장·잠금과 자녀 권한을 소유. 계정 행 → 기기·학생 행 순서로 잠금. PIN 실패는 커밋 후 HTTP 오류로 변환해 카운터가 롤백되지 않게 함
- 페어링은 Redis 해시 키·10분 TTL·원자적 단회 소비. 키 접두사 `student-device:pairing:`·`student-device:attempt:`. 원문 PIN·코드·토큰은 로그에 남기지 않음
- PIN은 PBKDF2-HMAC-SHA256(600,000회, 16바이트 salt), 기기 토큰은 256비트 난수·SHA-256 해시
- 마이그레이션 V13(V10·V11은 결번): V12가 먼저 적용된 DB에서 Flyway가 V10을 거부해 미병합 파일만 번호 변경(outOfOrder·repair 사용 안 함)
- 자녀 기기에 학부모 Google 세션이 남지 않도록 기기 등록은 코드·QR이 기본
- 미정: PIN 잠금·새 기기 등록 시 학부모 알림
- 한 브라우저 여러 보호자(#1165, 2026-12-02): `student_device` 쿠키 하나에 등록 자격증명을 점으로 구분해 최대 4개 담는다. 등록 때 쿠키의 다른 보호자 자격증명 중 유효한 것은 보존하고, 같은 보호자의 기존 등록은 해제해 교체한 뒤 새 자격증명을 끝에 붙인다(4개를 넘으면 오래된 것부터 빠짐). PIN 로그인·프로필 목록은 쿠키의 유효한 등록 중 그 자녀가 등록된 기기를 고른다. 기존 단일 자격증명 쿠키도 그대로 읽는다([api-spec 3.11](../design/api-spec.md))

## 5. 학생 종료와 보호자 로그인 전환 (#196)

- 문제: 학생 홈의 보호자 전환 버튼이 공통 `/auth/logout`을 호출해 같은 브라우저의 보호자 세션도 폐기
- 결정: 학생 세션만 종료하고 보호자 세션 유지, 학생 탭에서는 보호자 인증 요구
- 웹은 학생 모드에서만 `POST /auth/student/logout` 호출. core는 학생 Bearer를 검증하고 해당 auth_session만 폐기, 보호자 refresh·기기 쿠키는 읽거나 만료시키지 않음
- 누락·위조·만료 Bearer 401, 다른 역할·출처 403. 저장소·전송 장애를 성공 종료로 표시하지 않음
- 비밀정보 없는 sessionStorage 표식으로 보호자 로그인 대기 상태를 탭에 유지(새로고침에도 보호자 쿠키 자동 복원 차단)
- 다른 탭의 보호자 로그인 알림은 활성 학생 탭 또는 보호자 로그인 대기 탭의 역할을 바꾸지 않음

## 6. 탈퇴 전 자녀 이관 (#289)

#275의 다중 학부모 연결 전제를 바로잡은 후속. 상대방 동의와 재인증을 거쳐 현재 연결을 새 보호자로 교체하며, DB에서도 자녀당 현재 보호자 한 명만 허용.

### 구조와 결정

- V26: 이관 요청 테이블, `guardianship.transferred_at`, 학생당 LINKED 한 행 고유 인덱스, 재인증 목적 확장. 기존 중복 LINKED 데이터는 자동 삭제하지 않고 migration 실패로 별도 검토
- 신규 대상 조회·요청·수락 API는 `APP_GUARDIAN_TRANSFER_ENABLED=true`, 화면은 `VITE_GUARDIAN_TRANSFER_ENABLED=true`일 때만(기본 false). 플래그는 DB 되돌리기 수단이 아님
- **회복 경로(#307)**: 본인의 기존 요청 조회·취소·거절(GET 목록, POST 개별 취소·거절·보낸 요청 일괄 취소)과 `/parent/transfers` 관리 경로는 플래그·필수 동의와 관계없이 유지. 대기 요청이 탈퇴·해제·삭제를 막는데 동의가 빠졌거나 플래그가 꺼지면 정리할 수 없던 문제 때문. PENDING 행을 자동 정리하지 않고 취소만으로 탈퇴·삭제가 실행되지 않음
- 계정 → 학생 → 이관 요청 잠금 순서와 한 트랜잭션으로 수락·취소·3명 한도 직렬화. 동의·재인증 실패 시 연결 교체도 롤백
- 이전 학부모의 이관된 연결은 삭제 권한·탈퇴 삭제 대상에서 제외. 선택한 상담(분석 대화)만 새 학부모 소유로 바꿈(체크박스 기본 해제)
- 구독·결제·환불은 명의를 바꾸지 않음. 대상 자녀의 활성 구독·진행 중 결제·환불이 없어야 요청·수락 가능. 진행 중 분석이 있으면 수락 보류
- 리포트 기록은 유지, 학부모 전역 리포트 설정은 이전하지 않음(학생 원문 공개 설정은 #1064로 없어짐, 20절)
- 수락 시 기존 학생 세션과 기기 해제(새 학부모가 기기 재등록)
- 이관은 자녀별이며 수락 후 자동 탈퇴하지 않음. 자녀가 없는 학부모도 받은 요청 확인·수락 가능
- 재인증: `CHILD_TRANSFER`는 대상 자녀와 결합, `TRANSFER_ACCEPT`는 자녀 없는 계정 범위. 오류 코드 6종·경로 7개는 api-spec 1.3·2.1·5.17

### 격리 로컬 체험

```powershell
.\scripts\start_transfer_local.ps1     # 재시작 시 -SkipBuild
.\scripts\start_transfer_web.ps1       # 최초에는 frontend/web에서 npm ci
.\scripts\stop_transfer_local.ps1      # guardian-transfer-289 컨테이너와 이 저장소의 5195 웹만 중지
```

- 별도 Compose 프로젝트·볼륨·네트워크, loopback 포트만(API 18095, 웹 `http://127.0.0.1:5195`, PostgreSQL 15495, Google stub 18096). 기존 개발 웹과 origin을 달리해 refresh 쿠키가 섞이지 않음
- scoring을 함께 실행하고 호스트 포트는 공개하지 않음([infra 3.3](infra.md#33-교차-확인이관content_3-설정-전달-312))
- 합성 계정: `sender@example.test`(자녀 2명), `receiver@example.test`(없음), `full@example.test`(3명, 한도 확인), `spare@example.test`. 수동 체험 데이터 준비는 `zz-demo-seed.spec.ts`
- 테스트: `GuardianTransferIntegrationTest`, `frontend/web/tests/transfer-local/`(`npx playwright test -c playwright.transfer-local.config.ts`)
- MSW 목업 체험: `VITE_API_MOCK=true`, `VITE_GUARDIAN_TRANSFER_ENABLED=true`, `VITE_SHARED_DEVICE_MOCK=false`. 탭 메모리 기반이라 같은 탭에서 계정을 바꿔 확인

### 남은 일

- 이관 대기 요청의 만료, 수신 알림 채널, 운영자 복구 절차는 미구현(이관 페이지에서 5초 간격 갱신). 완료된 이관을 되돌리는 사용자 기능 없음
- V26은 운영 RDS에 사전 점검 위반 0건으로 적용됨(2026-11-04). prod values에는 이관 기능 설정이 없어 기능은 꺼져 있음. 2026-11-16 결정(#666): 시연 범위 밖이고 위 미구현 항목이 남아 prod에서는 꺼 둠. 켤 조건과 방법은 [prod README](../../infrastructure/gitops/environments/prod/README.md)
- 아이디·비밀번호 학부모는 이관을 받는 쪽이 될 수 없음(받는 학부모 조회가 Google 이메일 기준)
- 외부 Google·결제 연동과 서비스 전체 삭제 완료를 잇는 실서버 E2E는 미실시

## 7. 동석 학습 뒤 보호자 비밀번호로 학부모 화면 복귀

팀 피드백: "이 자녀로 학습 시작" 뒤 학부모 화면으로 돌아가려면 Google 로그인을 다시 해야 했음. 새 창 방식은 같은 기기에서 아이가 학부모 탭으로 넘어갈 수 있어, 담당자 결정으로 **학부모 세션은 잠근 채 유지하고 보호자 비밀번호(숫자 4~6자리)만 입력하면 돌아오는 방식** 채택.

- 동석 진입 `POST /auth/student-sessions`는 학부모 세션을 `locked_at`·version 증가로 잠그고 `parent_session_id`를 가진 별도 학생 세션을 만듦. 학부모 refresh 쿠키는 지우지 않음. 잠긴 동안 `/auth/refresh`는 토큰을 소비하지 않고 401 `PARENT_SESSION_LOCKED`
- 복귀 `POST /auth/parent-unlock {password}`: 성공하면 잠금 해제·version 증가, 그 세션에서 들어간 학생 세션 폐기, refresh 회전. 실패 횟수는 오류 전에 커밋, 5회째부터 423 `GUARDIAN_PASSWORD_LOCKED`, 미설정은 409 `GUARDIAN_PASSWORD_NOT_SET`(이때는 다시 로그인, 새 로그인은 잠긴 세션과 학생 세션을 함께 폐기)
- 보호자 비밀번호는 학생 PIN과 같은 규칙·PBKDF2 해시·5회 잠금. `GET·PUT /me/guardian-password`, 설정·변경은 재인증 `GUARDIAN_PASSWORD` 목적 1회 소비. 저장은 core V24 `guardian_password`(계정당 1행), 탈퇴 요청 시 삭제
- 웹: 이 탭에서 동석 진입했으면 로그인 화면 위에 "학부모 화면으로 돌아가기"를 띄움. 잠금 여부만 sessionStorage에 두고 토큰은 저장하지 않음
- 한계: 아이가 보호자 비밀번호를 알면 학부모 화면에 들어갈 수 있음. 다른 탭의 학부모 화면은 잠금 동안 쓸 수 없음. 보호자 비밀번호 입력은 동석 진입한 탭에서만 보임

## 8. 동의 문서 3종 출처와 시드 (#235)

`consent_document`에 게시 문서가 없어 새 환경에서 가입·자녀 등록이 503으로 막혔다. 문구를 지어내지 않고 공식 원문·표준 양식을 서비스에 맞게 고쳐 등록했다.

- core V25 `seed_consent_documents`: TERMS·PRIVACY·GUARDIAN 각 1행, 고정 UUID `00000000-0000-4000-8000-00000235000{1,2,3}`, `version='1.0'`, `required=true`, `effective_from=2026-11-03`
- 운영자는 가상 정보 "사고뭉치 프로젝트팀(SKN34 3팀)", 연락처 `sagomungchi-team@example.com`(사용자 결정)
- 세 문서 맨 위에 "교육 과정 시연용, 법률 검토 없음". 공식 원문에 근거가 없어 새로 쓴 문장은 `[초안]` 표시(TERMS 제2조④·제6조⑤·제7조① 단서·제13조①후단~④·제15조② 후단·제16조④·제19조①, PRIVACY 3.②·8.8))
- **개정 규칙**: 게시한 행은 고치지 않음. 같은 kind에 새 `version`·새 `effective_from` 행을 추가. 새 필수 문서가 게시되면 기존 회원도 다시 동의. LLM 제공자·수탁자·보관 리전이 바뀌어도 PRIVACY·GUARDIAN 새 버전 필요
- 개정 이력: TERMS·PRIVACY 1.1(V39, 2026-11-09, 아이디·비밀번호 가입 반영), COMMUNITY 1.0(V31, 선택 동의), PRIVACY 1.2·GUARDIAN 1.1(V54, 2026-11-23, 아래 #732), GUARDIAN 1.2(V60, 2026-11-27, 20절 #1064)
- #732 모델 개선 이용 고지(사용자 결정 2026-11-22): 표현 분류 재학습(#725)이 경계 구간 답변·신고 숨김 공유물의 학생 글을 쓰는데, PRIVACY 1.1 9.③은 "모델 학습에 이용하지 않음"이었고 GUARDIAN 1.0 목적에도 없었다. 선택지(처리방침만 고지 / 처리방침+동의서 필수 개정 / 별도 선택 동의) 중 필수 개정을 택했다. 별도 선택 동의는 동의 종류·화면·재학습 데이터 거르기(#727)까지 바뀌어서 하지 않았다.
  - PRIVACY 1.2: 처리 목적·항목에 풀이 공유 커뮤니티(아래 한계의 개정 필요 해소)와 표현 분류 모델 개선 추가, 학습 사본 보유 기간(작업 끝나면 파기, 모델에서 글별 삭제는 불가) 추가, 9절 제목을 "인공지능 이용"으로 바꾸고 ③을 외부 생성형 AI에 한정, ④에 서비스 안 학습·사람 승인 후 사용 명시
  - GUARDIAN 1.1: 수집·이용 내역에 모델 개선 항목 1행, 국외 이전 없음 1문장 추가
  - 시행일 2026-11-23부터 기존 학부모는 처리방침, 자녀는 법정대리인 동의서 재동의 전까지 이용 차단(기존 재동의 화면 사용). 웹은 이용 안내의 이용약관 요약·FAQ에 고지 문장만 추가
  - API 변경 없음(동의 문서 행만 추가). 시험·검증 스크립트 중 시행일 조건 없이 "최신 문서"를 고르던 곳은 시행 전 문서를 고르지 않게 고침

### 출처 (확인일 2026-11-03)

| kind | 원문 | 가져온 부분 |
|---|---|---|
| TERMS | 공정거래위원회 [전자상거래 표준약관 제10023호](https://www.ftc.go.kr/www/selectBbsNttView.do?key=202&bordCd=201&nttSn=11139) | 목적·정의·약관 개정·서비스 제공과 중단·가입과 탈퇴·계약·환급·청약철회·의무·분쟁 조항. "몰"→운영자, 배송·마일리지 조항 삭제 |
| TERMS | 공정거래위원회 [온라인게임 표준약관 제10069호](https://www.ftc.go.kr/www/selectBbsNttView.do?key=202&bordCd=201&nttSn=11197) | 무료·유료서비스 정의, 청약철회 방법, 탈퇴 시 본인 확인 |
| TERMS | [전자상거래법](https://www.law.go.kr/법령/전자상거래등에서의소비자보호에관한법률) 제17조 | 디지털콘텐츠 청약철회 제한과 표시·시험 사용 의무(P14 환불 근거) |
| PRIVACY | 개인정보보호위원회 [개인정보 처리방침 작성지침](https://www.pipc.go.kr/np/cop/bbs/selectBoardArticle.do?bbsId=BS217&mCode=D010030000&nttId=12018) (2026. 4.) | 기재 사항 목록과 작성 예시, 생성형 AI 기재 고려사항. 항목·보유기간은 P09·ERD, 결제 기록 5년 |
| PRIVACY·GUARDIAN | OpenAI [Services Agreement](https://openai.com/policies/services-agreement/), [API Your data](https://developers.openai.com/api/docs/guides/your-data) | 계약 상대방, API 데이터 기본 학습 미사용, 오남용 감시 기록 최대 30일 |
| PRIVACY | [AWS Contracting Party](https://aws.amazon.com/legal/aws-contracting-party/), [토스페이먼츠](https://www.tosspayments.com/) | 계약 상대방·법인명 |
| GUARDIAN | 개인정보보호위원회 [아동·청소년 개인정보 보호 안내서](https://www.pipc.go.kr/np/cop/bbs/selectBoardArticle.do?bbsId=BS217&mCode=D010030000&nttId=10896), [알기쉬운 개인정보 처리 동의 안내서](https://www.pipc.go.kr/np/cop/bbs/selectBoardArticle.do?bbsId=BS217&mCode=D010030000&nttId=7912) | 제22조의2 법정대리인 동의 의무, 동의서 작성 예시 |

### 한계

- 법률 검토를 받지 않음. 특히 TERMS 제15조②가 전자상거래법 제17조제6항 조치로 충분한지 미확인
- 법정대리인 동의 확인은 "로그인한 학부모가 화면에서 동의 + 기록 저장". 시행령 제17조의2의 확인 방법(문자·카드·본인인증)은 미구현
- ~~개인정보 처리방침은 커뮤니티 공개(다른 학생에게 별명·답변 표시)를 처리 목적에 넣는 개정이 필요~~ → PRIVACY 1.2(#732)에 반영
- 품질 개선(표현 분류 모델 개선) 목적을 필수 동의에 묶은 것이 적정한지 법률 검토를 받지 않음(#732)
- ~~웹은 `content`를 `<p>`로 출력해 줄바꿈이 보이지 않음~~ → 2026-11-26 `ws-consent-content`에 `white-space: pre-wrap`을 줘 해소

## 9. 학생 전역 학부모 공개 설정 (#206)

> 2026-11-26 #1064로 없앰. 지금 규칙은 [20절](#20-원문-제공-법정대리인-필수-동의-1064). 아래는 당시 기록이다.

- 사용자 확정: **비공개로 시작하고 학생이 공개를 선택**. core V21 `parent_sharing_enabled NOT NULL DEFAULT false`
- 학생 `GET·PUT /students/me/sharing-preferences`, 학부모 읽기 전용 `GET /children/{childId}/sharing-preferences`. 학부모·관리자의 변경은 403. no-store
- 설정 변경은 학생 행을 잠금. 분석은 parent → student → conversation 순서로 생성·기존 대화·근거·스트림 전송/완료를 재검사. 기록 API는 외부 HTTP 전후에 공개 설정 확인. 외부 요청 중 DB 트랜잭션을 열어 두지 않음
- 비공개 시 학부모 답변 목록·상세·근거와 기존 분석 대화는 `STUDENT_RECORDS_PRIVATE`. 요약·생각 유형 집계는 유지
- 커뮤니티 공개 설정(`student.community_enabled`)은 별도 설정(10절)

## 10. 커뮤니티 공개 설정과 COMMUNITY 선택 동의 (#388, P20)

P20의 core 몫(공개 설정·보호자 선택 동의·작성자 표시·신고 연결). 공유물·반응 저장과 열람 검사는 learning #386.

- 저장: V31·V32 `community_enabled`(DEFAULT false, `verify_db_schema.py` 예외 등록)·`community_updated_at`, 동의 문서 kind `COMMUNITY`(선택, `required = false`)
- **공개 판정**: `community_enabled`와 **현재 연결 보호자**의 현재 문서 `COMMUNITY` 동의가 모두 있어야 참. 동의를 학생 행에 복사하지 않고 매번 확인하므로, 이관(#289) 뒤에는 새 보호자가 동의하기 전까지 자동 비공개
- 설정 API: 학생 `GET·PUT /students/me/community-settings`. 켜기는 동의가 없으면 409 `COMMUNITY_CONSENT_REQUIRED`. 같은 값을 다시 보내도 learning 공개 상태를 다시 맞춰 이전 반영 실패를 보충
- 동의 API: `POST /me/consents`의 자녀 요청은 `GUARDIAN`·`COMMUNITY` 중 보낼 문서만 담을 수 있음. COMMUNITY만 보낼 때는 그 자녀의 현재 법정대리인 동의가 필요(없으면 400)
- 동의 거부·철회는 같은 트랜잭션에서 자녀 설정을 끄고, 동의는 켜 둔 설정의 공유물을 복원
- learning 반영: 트랜잭션 안에서 공개 여부를 정하고 **커밋 뒤** learning `PUT /internal/students/{id}/community-visibility`. 실패는 기록만 하고 사용자 요청은 성공. 대신 core 목록·반응 응답이 현재 설정·동의로 다시 걸러 비공개를 지킴
- 공유 요청: 돌아보기 저장 2xx 뒤 공개 판정이 참이면 learning `POST /internal/community/posts`를 SYSTEM으로 호출. 실패해도 학습 응답은 그대로. 반환한 `postId`로 공유 포인트 적립([core 14절](core-gateway.md#14-참여-포인트꾸미기-해금-389))
- 작성자 표시: 학생 ID를 별명·꾸미기로 바꾸고 학생 ID·반응 수를 지움. 본인 글, 지금 공개할 수 없는 작성자, 신고 숨김 공유물은 core가 제외
- 학생 삭제 확정 시 `community_enabled` false. 공유물·반응 파기는 learning이 `student.deleted`로 처리
- 한계: learning 반영 실패 시 learning 저장 상태는 다음 설정 저장·재처리 때까지 늦을 수 있음(자동 재시도 없음). COMMUNITY 문서를 개정하면 옛 판 동의는 바로 무효가 되지만 learning 공유물은 다음 반영 때까지 `VISIBLE`(core 응답에서는 빠짐)

### 10.1 공유 답변 공개 계약과 client 검증 (#825, 2026-11-19)

#814 뒤에도 공유 답변 `answer`만 공개 계약에 모양이 없어(`answer: {}`, 설명은 "learning 마지막 답변 content 그대로") core가 원본을 검사 없이 넘겼다. 모양을 정하고 `CommunityClient`가 검사하게 했다.

확인한 실제 모양(learning 코드는 바꾸지 않음)

| 출처 | 확인한 내용 |
|---|---|
| learning `CommunityService.answer`·`SharedAnswer` | 공유 답변은 `{inputType, text, content}` 세 칸. `text`는 `answer.plain_text`(없으면 빈 문자열), `content`는 저장된 `answer.content` |
| learning `AnswerContent.only`·`AnswerContentTypeHandler` | 제출(`AnswerService`) 때 그 입력 방식에 쓰는 칸만 남기고 null 칸은 저장하지 않는다(답변 API가 생긴 10/27부터, 커뮤니티 11/09보다 먼저). 공유 시 `AnswerContent`로 다시 읽어 표현 검사를 한다 |
| learning OpenAPI `SubmitAnswer`·`Essay`·`Assignment`, api-spec 3.1·3.8 | 서술 `text`, 풀이 단계 `finalAnswer`·`steps[]`, 논술 `essay{claim, reasons[2], rebuttal}`(4칸), 고르기·순서 `choiceIds[]`, 분류 `assignments[{choiceId, categoryId}]` |
| learning OpenAPI `CommunitySharedAnswer` | `{inputType(6종), text: string, content: object}`. core 설명의 "content 그대로"는 실제와 달랐다(전체 공유 답변 객체가 나감) |
| ERD 4.3 `answer.content` | `text, essay, choiceIds, finalAnswer, steps, assignments` |
| web `answerText`(학생 친구 생각·내 공유물, 학부모 자녀 공유물, 관리자 신고 원문) | 객체의 `text`만 보여 준다. `content`는 어느 화면도 읽지 않는다 |

결정(이슈 "확인 필요": oneOf로 둘지, 표시용 공통 모양으로 줄일지)

- **기준안: learning 모양 그대로 두고 입력 방식별 `content`를 `oneOf`로 정의**(`CommunityAnswer`, 갈래는 `inputType`: 서술·풀이 단계·논술·고르기와 순서(같은 모양)·분류 5개). 세 공개 스키마(`CommunityPost`·`CommunityOwnPost`·`CommunityLinkedPost`)가 이 스키마를 쓴다
- 근거: ① 정상 응답이 그대로다. client는 확인만 하고 learning 원문 노드를 넘기므로 칸·순서·값이 바뀌지 않고, 화면은 계속 `text`만 쓴다(표시 변화 없음). ② 표시용 공통 모양(`{inputType, text}`)으로 줄이면 공개 응답에서 `content`가 빠지는 모양 변경이라 시연(12/7) 직전 바꿀 이유가 약하고, 원문 내용은 `text`와 같아 줄여도 노출이 줄지 않는다. ③ learning 소유 모델(`AnswerContent`·`SubmitAnswer`)과 같은 갈래라 learning 계약이 바뀌면 같은 곳만 맞추면 된다
- 검사 범위: 세 칸 필수·다른 칸 없음, `text` 문자열, `inputType` 6종, `content`는 그 입력 방식 칸만(빠진 칸·다른 입력 방식 칸·모르는 칸·타입 오류는 위반), 논술 까닭 정확히 2개. 빈 글·목록 개수(고르기 1개·모든 항목 배정)는 learning 제출 검사(422 `ANSWER_INCOMPLETE`) 몫이라 core는 다시 보지 않는다(풀이 단계 빈 칸 `""`은 learning이 저장할 수 있어 허용)
- 위반·`answer` 빠짐·null은 미션 공유물 목록·내 공유물·자녀 공유물·신고 대상 확인·관리자 원문 열람 모두 502 `COMMUNITY_INVALID_RESPONSE`. 전에는 null·임의 값이 공개 응답으로 나갔다(learning 계약은 `answer` 필수)

검증 위치

- `CommunityClientTest`: 6가지 입력 방식이 원문 그대로 나가는지, 위반 28가지 × 세 읽기 경로가 502인지
- `CommunityIntegrationTest`: HTTP 대역을 learning 실제 모양(서술·논술·풀이 단계)으로 바꾸고 공개 응답 `answer`가 대역 값과 같은지 확인. 이 응답 스냅샷을 `validate_community_contracts.py`가 새 스키마로 검사
- `validate_learning_community_contracts.py`: learning 실제 응답(MockMvc)의 공유 답변이 core `CommunityAnswer`에도 맞는지 교차 검사
- `scripts/tests/test_community_answer_contract.py`: 입력 방식별 정상·위반 예, learning `CommunitySharedAnswer` 입력 방식 목록과 같은지, 세 공개 스키마 연결
- web: MSW 목이 문자열·빈 `content`를 돌려주던 것을 `CommunityAnswer` 모양(서술)으로 맞추고, 입력 방식별 `text` 표시 단위 테스트 추가

한계: learning `CommunityTest` 산출물은 서술 답변만 만들어 다른 입력 방식의 learning 실제 응답 교차 검사는 합성 예(`CommunityClientTest`·scripts 테스트)에 기댄다. learning 테스트를 늘리는 일은 learning 범위라 하지 않았다

## 11. 관리자 ID·비밀번호 로그인 (#369)

Google 로그인만 있어 관리자 계정을 만들 방법이 SQL 손작업뿐이었다. 계약은 api-spec 2.1·5.1, 저장은 ERD 3.1.1 `admin_credential`.

### 결정 (2026-11-09 사용자 확인)

- 운영 환경에서도 사용. 주소는 `/admin/login` 그대로, 사용자 화면의 관리자 링크·문구는 지움. 운영 플래그 없음(`admin_credential` 행이 없으면 아무도 로그인하지 못함)
- 관리자는 가입하지 않음. 운영자가 `scripts/admin_account_sql.py`로 행을 만듦

### 설계

- 관리자 신원은 기존 `user_account(role=ADMIN)`·`admin_permission` 그대로. 관리자 행위자 FK가 모두 `user_account(id)`를 가리키기 때문. `admin_credential`(V36)은 **비밀번호 로그인이 허용된 관리자 목록**이며 해시·실패 횟수·잠금 시각만 담음
- 로그인 ID는 `user_account.login_id`. 레거시 `user_account.password_hash`는 읽지 않음(옛 데이터가 로그인 수단으로 되살아나지 않게)
- 해시는 `PinHasher`(PBKDF2-SHA256 60만 회). 스크립트는 Python 표준 라이브러리로 같은 형식을 만들고 같은 고정 벡터를 core 테스트와 스크립트 테스트가 함께 검사
- `POST /auth/admin/login`은 정확한 web Origin·`X-Requested-With` 요구. 성공하면 Google 로그인과 같은 `startSession`
- 실패: 없는 ID·틀린 비밀번호·ADMIN이 아니거나 비활성은 모두 401 `INVALID_CREDENTIALS`(없는 ID에도 더미 해시 검사). 연속 5회째 실패에 15분 잠금(423 `ADMIN_LOGIN_LOCKED`). 실패 횟수는 오류 응답 전에 커밋
- 시간 잠금을 고른 이유: 영구 잠금은 ID를 아는 누구나 관리자를 막을 수 있음
- 성공한 로그인은 `audit_log` `ADMIN_PASSWORD_LOGIN`. 실패는 행위자 FK가 없어 남기지 않음
- 주소를 숨기는 것은 보안 수단이 아님(SPA 번들에 라우트가 모두 있음). 실제 보호는 잠금·감사·권한 검사

### 운영 사용법

```bash
# 생성·재설정(같은 ID 재실행 = 비밀번호 재설정·잠금 해제). --permissions를 빼면 기존 권한 유지
python scripts/admin_account_sql.py --login-id ops-kim --name 김운영 --permissions ALL | psql "$CORE_DB_URL"
# 비대화형: ADMIN_PASSWORD 환경 변수(12~128자). 출력에는 해시만 들어간다
# 비활성화: 자격 삭제 + 그 계정의 세션 폐기
python scripts/admin_account_sql.py --login-id ops-kim --disable | psql "$CORE_DB_URL"
```

권한 값은 `CONTENT`·`PAYMENT_VIEW`·`PAYMENT_REFUND`·`SERVICE_OPS` 또는 `ALL`. 같은 `login_id`가 ADMIN이 아니거나 비활성이면 SQL이 예외로 멈춤.

### 남은 위험

- 다중 인증(MFA)·IP 허용 목록 없음. 잠금은 ID 단위라 같은 IP에서 여러 ID를 시도하는 것은 막지 않음
- 화면설계서 캡처(C03·A00)는 변경 전 화면

## 12. 학부모 ID·비밀번호 가입·로그인 (#415)

Google 계정이 없는 사용자는 가입할 수 없었고 부하 시험 계정도 Google 계정 수만큼만 만들 수 있었다. 계약은 api-spec 1.3·2.1·5.1·5.6, 저장은 ERD 3.1.1 `parent_credential`.

### 결정 (2026-11-09 사용자 확인)

- 학부모는 Google 또는 아이디·비밀번호로 가입·로그인. 두 방법은 자동 연결하지 않고 한 계정은 한 가지 수단만
- 아이디는 영문·숫자 4~30자(소문자로 저장·비교). `@`를 쓸 수 없어 Google 계정의 `login_id`(이메일)와 겹치지 않음. 비밀번호 8~128자
- 비밀번호 찾기는 제공하지 않음(메일 발송은 별도 과제)
- 중요 작업의 본인 재확인은 비밀번호 계정이면 로그인 비밀번호 재입력. 실패 횟수는 로그인과 함께 셈

### 설계

- `parent_credential`(V38)은 `admin_credential`과 같은 모양. 검사·잠금은 `PasswordCredentialService` 하나로 공유. 탈퇴 완료 시 행 삭제, `login_id`는 `withdrawn:<id>`로 바뀌어 아이디가 풀림
- 가입 `POST /auth/parent/signup {loginId,password,name}`: 409 `LOGIN_ID_TAKEN`, 같은 IP는 Redis 고정 창으로 기본 10분 5회(`AUTH_SIGNUP_LIMIT_PER_IP`·`AUTH_SIGNUP_LIMIT_WINDOW`, 넘으면 429 `SIGNUP_RATE_LIMITED`, Redis 장애 503 `SIGNUP_UNAVAILABLE`). 성공하면 Google 신규 가입과 같은 `startSession`. `AUTH_NEW_ACCOUNT_DEMO=true`면 `is_demo`
- 로그인 `POST /auth/parent/login`: 없는 ID·틀린 비밀번호·Google 계정·관리자·비활성은 같은 401 `INVALID_CREDENTIALS`. 5회째 실패에 15분 잠금(423 `LOGIN_LOCKED`)
- #1054에서 관리자·학부모 비밀번호 로그인에 Redis IP 한도를 도입했다. 기본 15분에 실패·처리 중 요청 4건까지 허용하고 성공하면 자리를 돌려준다. 한도 초과와 Redis 장애는 각각 429 `LOGIN_RATE_LIMITED`, 503 `LOGIN_UNAVAILABLE`로 응답한다.
- 비밀번호 재확인 `POST /me/reauth/password {purpose,childId?,scope?,password}`: 맞으면 `reauth_challenge`와 `reauth_grant`를 한 번에 만들어 `{reauthToken,expiresAt}` 반환. 기존 사용처의 consume 검사는 불변. 틀리면 403 `REAUTH_PASSWORD_INVALID`, Google 계정은 409 `REAUTH_METHOD_MISMATCH`
- `GET /me`에 `authMethod`(`PASSWORD`·`GOOGLE`)와 `loginId` 추가. 비밀번호 학부모의 `email`은 null
- 별도 경로로 둔 이유: `/me/reauth`에 `password`를 더하면 Google 시작 응답과 바로 발급 응답이 한 경로에 섞임
- 시험 계정을 SQL이 아니라 공개 가입 API로 만드는 이유: 동의 문서 버전·기기 토큰 해시·PIN까지 SQL로 맞추면 깨지기 쉬움

### 부하 시험 계정

- `evaluation/load/prepare_accounts.py`가 공개 API로 계정 생성(가입 → 동의 → 자녀 3명 → 기기 등록 → PIN). 비밀번호·PIN·기기 쿠키는 저장소 밖 비밀 파일에만
- k6 `setup()`은 계정마다 빈 쿠키 저장소(`jar: new http.CookieJar()`)로 로그인. 앞 계정의 refresh 쿠키가 남으면 `startSession`이 그 세션을 폐기하기 때문
- 가입 IP 제한 값은 compose·`.env.example`·로컬 GitOps에 전달(#517). 로컬 부하 시험은 `.env`에서 늘림
- 학생 기록 비공개 기본값(`403 STUDENT_RECORDS_PRIVATE`)이 조회 오류로 섞이므로 시험 전 공개 설정 필요 → #1064(20절)로 공개 설정이 없어져 지금은 필요 없음

### 남은 위험

- CloudFront·ALB 뒤에서는 가입 IP 한도가 엣지 단위로 묶일 수 있음(#384 때 확인)
- 로그인 상태에서 비밀번호를 바꾸는 기능·비밀번호 찾기·MFA 없음
- 아이디 존재 여부는 가입 409로 알 수 있음(일반적인 가입 UX 수준으로 수용)

## 13. 학년 자동 진급 (#432, P26)

### 결정 (2026-11-09 동섭)

- 매년 3월 1일(KST)에 자동으로 한 학년 올림
- 초6은 졸업 처리하지 않고 중1로. 학년은 중3까지 저장하되 문항·테마·채점은 초3~6뿐이라 중학생은 초6 문제와 초5~6 테마를 받음 (→ #438부터 테마가 학년별이라 지금은 초6 테마)
- 새 등록은 초3~6(P03)만, 수정은 중3까지(진급이 틀렸을 때 고치기 위해)

### 설계

| 항목 | 내용 |
|---|---|
| 일정 | `GradePromotionScheduler` 3월 매일 00:05 KST, ShedLock `core-grade-promotion`. 3월 1일을 놓쳐도 그 달 안의 다음 실행이 따라잡음 |
| 대상 | 활성·비시연 학생 중 학년 3~8, 그 학년도 2월 1일(KST) 전에 학년을 정했고(`COALESCE(grade_changed_at, created_at)`) 그 학년도 진급 이력이 없는 학생 |
| 중복 방지 | `student_grade_promotion` PK `(student_id, school_year)`. 학부모가 3월에 되돌려도 다시 올리지 않음 |
| 미리 바꾼 학생 | 1~2월에 새 학년을 미리 넣은 경우를 2월 1일 기준으로 가름. 학부모 수정은 학년이 실제로 바뀔 때만 `grade_changed_at` 기록 |
| 알림 | 진급과 같은 트랜잭션에서 `GRADE_PROMOTED`(링크 `/parent/settings`). 수신 거부해도 학년은 오름 |
| 학습 전달 | `StudentLearningContext.learningGrade = min(grade, 6)` |
| 삭제 | 프로필 삭제 때 진급 이력 삭제 |

- 진행 중인 시도는 시작 때 학년으로 끝냄. 3월 1일이 주 중간인 해에는 4→5학년만 학년군이 바뀌어 그 주 주말 되돌아보기가 새 학년군 기준(그대로 둠)
- DB: core V41(`ck_student_grade` 3~9, `student.grade_changed_at`, `student_grade_promotion`)
- 한계: 중학교 과정은 별도 이슈(`StudentGrade.LEARNING_MAX`와 learning·ai 학년 범위를 함께 넓힘). 2월 이후 학년을 고친 학생은 그 해 자동 진급에서 빠짐. 실제 환경의 3월 실행은 미확인
- 테스트: `GradePromotionTest`

## 14. 웹 로그인 유지·복구 보완 (2026-11-09)

서버 정책(access 15분, 학부모·관리자 refresh 7일, 학생은 access 전용)은 그대로. (학생 access는 2026-11-24 #995에서 미사용 30분·갱신으로 바뀜, 18절)

- `refreshAccessToken`이 연결 오류·잘못된 성공 응답·요청 제한을 인증 만료로 바꾸던 문제 수정. 서버가 실제 401을 확인한 경우만 세션 정리
- 로그인 전환과 토큰 갱신을 구분. 이전 로그인의 늦은 응답이 새 로그인 상태를 지우지 않고, 이전 쓰기 요청을 새 계정 토큰으로 재전송하지 않음
- 세션 복원은 진행 중 요청만 합침(완료된 Promise를 보관하지 않음). 세션 확인 장애 화면에는 재확인 버튼. OAuth 완료 실패 시 Google 코드를 재사용하지 않고 쿠키 기반 복원 재시도
- sessionStorage·BroadcastChannel 제한이 정상 토큰 발급을 로그인 실패로 바꾸지 않게 함
- 검증: `npm run test:auth`(운영 빌드 + 합성 쿠키, 웹 CI 포함). 실제 Google·kind 검증은 아님

## 15. 학생 PIN 추가 재인증 제거 (2026-11-10)

사용자 요청으로 학생 PIN 설정의 재인증을 제거했다. `StudentPinService.set`은 활성 보호자 세션 잠금·현재 자녀 권한을 검사하고 같은 트랜잭션에 감사를 기록한다. 다른 중요 작업의 재인증과 학생 PIN 로그인·기기 등록 정책은 유지한다. `PIN_CHANGE` 재인증 발급은 이전 클라이언트 호환용으로 남는다.

- 잔재 정리(#516): 부하 시험 계정 준비의 PIN_CHANGE grant 발급·`X-Reauth-Token` 전송 제거, 웹 `finishPinReauth`를 `finishGuardianReauth`로 이름 변경
- UI 범위는 [frontend 16절](frontend.md#16-리포트챗봇과-학부모-설정-동선-통합-2026-11-10)

## 16. Google 이메일을 로그인 아이디로 유지 (#683, 2026-11-17)

사용자 승인에 따라 동일 Google subject의 학부모는 재로그인 시 검증된 최신 이메일로 login_id를 갱신한다. 별도 Google 이메일 컬럼이 없어 오프라인 추정 변환 대신 로그인 시 기존 값을 복구한다. 활성 여부·역할 확인 후 행 잠금 안에서 갱신하며 고유 제약 충돌은 ACCOUNT_EXISTS로 로그인 트랜잭션 전체를 롤백한다. 기존 아이디·세션을 보존하고 계정을 자동 연결하지 않으며 오류 문구에 이메일을 포함하지 않는다. 신규·반복 로그인·기존 ID 복구·이메일 변경·중복·동시성·me 응답을 검증한다.

## 17. 로그인 진단에서 찾은 후속 항목 (2026-11-18, 고치지 않음)

관리자 화면 개선([frontend 46절](frontend.md)) 중 확인한 것. 인증 유지 시간·갱신·권한 정책은 바꾸지 않았다.

| 확인 항목 | 관찰 결과 및 후속 판단 |
|---|---|
| 목업 시간 만료 | 브라우저 시각을 16분 앞으로 바꿔도 학생 홈 요청이 200. 목업은 가짜 토큰 일치만 보고 실제 15분 만료를 모사하지 않음 |
| 수동 만료 시연 | 학생 화면 '토큰 만료' → 401 `TOKEN_EXPIRED` → 학생 로그인. 새로고침 없이 PIN을 다시 넣으면 학습 화면으로 복귀 |
| 가상 학생 새로고침 오류 | '가상 학생으로 PIN 로그인 준비' → PIN 로그인 → 새로고침 시 '이 기기에 등록된 친구가 없어요'로 PIN 재로그인이 막힘. `pin-demo@example.test`의 자녀 목록이 `mockAccountChildren` 메모리에만 있어 복원되지 않음(`mocks/handlers/studentDevice.ts`·`mocks/fixtures/accounts.ts`) |
| 다른 탭의 로그인 | 같은 출처에서 학부모 로그인은 기존 학생 탭을 유지, 관리자 로그인은 학생 탭을 학생 로그인으로 보냄(공통 `watchAuthChange`). 실서버 변경 전 정책 확인 필요 |
| 다른 탭의 로그아웃 | 학부모·관리자 로그아웃 알림을 받으면 다른 학생·관리자 탭도 `/login`으로. 관리자 인증이 풀렸을 때 관리자 로그인으로 안내할지 후속 검토. → 구현(#1206·#1208): 관리자 주소에 있는 탭은 같은 탭 로그아웃·다른 탭 로그아웃 전파·세션 만료 모두 `/admin/login`으로 이동 |
| 목업 새 탭 복원 | 관리자 로그인 뒤 기존 탭 새로고침은 유지, 새 탭에서는 복원 안 됨(목업 로그인 상태는 탭별 `sessionStorage`) |

실서버 계약은 학생 access 기본 15분·refresh 미발급, 학부모·관리자 access 기본 15분·최초 로그인부터 최대 7일 세션이다. 학생 자동 갱신 도입은 위 목업 오류 수정과 별개의 정책 변경이다. → 2026-11-24 #995에서 학생 미사용 30분·갱신 도입(18절)


## 18. 학생 미사용 만료·새로고침·복제 탭 유지 (#995, 2026-11-24)

### 결정과 변경 범위

- 기존 학생은 활동 중이어도 발급 15분 뒤 만료되고 새로고침 시 메모리 토큰을 잃었다. PIN·동석 모두 기본 미사용 30분으로 변경하고 유효한 학생 Bearer로 갱신한다. 총 로그인 시간 상한은 없다. 학부모·관리자 access 15분·최초 로그인부터 7일 refresh 정책은 그대로다.
- 탭 복제는 허용한다. 동일 세션 ID의 탭끼리 갱신 토큰과 명시적 로그아웃을 전파하며 다른 학생 세션에는 전파하지 않는다. 새로고침은 sessionStorage에서 복원한다. 새 빈 탭에는 자격증명을 배포하지 않는다.
- 이슈의 초기 “탭을 닫으면 로그아웃” 표현은 서버 즉시 폐기 보장으로 해석하지 않는다. 한 탭을 닫아도 다른 복제 탭은 유지한다. 브라우저의 탭 복원과 종료 이벤트 누락이 있으므로 명시적 로그아웃·서버 만료가 종료 기준이다.
- 활동은 보이는 화면의 실제 pointerdown·keydown이다. API 성공·자동 조회·폴링·새로고침은 갱신을 유발하지 않는다. 60초 간격 제한과 동시 요청 합치기를 적용하며 서버는 마지막 갱신부터 TTL을 계산한다. 마지막 조작과 기준 시각은 최대 60초 차이가 날 수 있다.

### API·권한·저장

- 추가 API: `POST /api/v1/auth/student/renew` → `{accessToken, expiresIn}`, 200·Cache-Control no-store·Set-Cookie 없음. Origin·X-Requested-With 및 유효한 학생 Bearer 필수. 다른 역할은 403, 만료·위조·폐기 자격증명은 401. 보호자 refresh로 대신 인증하지 않는다.
- 세션 행 잠금 아래 계정·자녀 연결·동의·세션 유효성을 다시 검사하고 미폐기·미만료 STUDENT 행의 expires_at만 연장한다. DB 마이그레이션·새 의존성은 없다.
- PIN 기기는 토큰의 서명된 deviceId로 기기 만료·해제·자녀 등록을 갱신 시 확인한다. 무제한 갱신 때문에 해제된 기기의 세션이 계속 살아남는 문제를 막기 위한 변경이다. 기존 access의 남은 수명은 유지하되 갱신은 거부한다. 배포 전 deviceId 없는 PIN 토큰은 갱신 시 PIN 재입력이 필요하다. 동석 학생은 보호자 복귀 시 폐기된다.
- 부모·관리자 토큰은 저장하지 않는다. 학생 토큰은 JavaScript가 읽을 수 있는 sessionStorage에 저장되므로 XSS 노출 범위가 늘며 복제 탭에도 복사된다. 개별 토큰은 기본 30분이나 갱신 가능하므로 탈취 위험의 총 지속 시간이 30분으로 제한된다고 보장하지 않는다. 저장소 제한 환경은 메모리로 동작해 새로고침 시 재로그인이 필요하다. BroadcastChannel 제한·브라우저가 중단한 탭은 즉시 동기화가 지연될 수 있으며 서버 검증이 최종 기준이다.
- 만료 응답·갱신 응답의 경합을 점검했다. 로그인 전환·로그아웃 뒤 늦은 갱신 응답은 버리고, 같은 세션이 이미 갱신된 경우 이전 API의 TOKEN_EXPIRED 응답은 새 토큰으로 한 번 재시도한다.
- MSW에는 갱신 응답·학생 토큰 만료·새로고침 복원을 추가했다. MSW는 실제 서명/DB 잠금/기기 권한 검증의 증거가 아니며 해당 검증은 core 테스트를 사용한다.

### 검증 결과

- web `npm test`: 454개 통과. 학생 저장·삭제·저장소 제한·60초 제한·동시 갱신·401·통신 실패·계정 전환·늦은 만료 응답 회귀를 포함한다.
- web `npm run test:types`, `npm run lint`, `npm run build`: 통과.
- core `test` 대상 `StudentDeviceAuthTest`, `AuthFlowIntegrationTest`, `PublicAuthFilterTest`, `AccountManagementTest`, `AdminPasswordLoginIntegrationTest`, `ParentPasswordLoginIntegrationTest`: 77개 통과, 실패·스킵 없음. 실제 PostgreSQL·Redis 및 해당 테스트의 RabbitMQ 컨테이너 사용. 갱신 연장·만료/위조/누락/폐기 거부·출처 검사·부모/관리자 거부·기기 해제·갱신 후 보호자 복귀 폐기를 검증했다. `bootJar` 통과. core 전체 테스트 실행 결과는 아니다.
- `scripts/tests/test_auth_openapi.py`, `test_student_device_contract.py`, `test_account_management_contract.py`: 14개 통과. 새 API가 추가되어 기존 컨트롤러 개수 검사를 11에서 12로 갱신했다.
- Chromium `session.spec.ts`, `studentSession.spec.ts`: 5개 통과. 기존 보호자 화면 회귀와 실제 인증 모듈의 새로고침·탭 저장소 복사·갱신 동기화·탭 닫기·동일 세션 로그아웃·다른 세션 보존·미활동 만료를 검사했다. 학생 테스트는 합성 API/2분 토큰을 사용한 브라우저 하네스이며 운영 서버의 학생 화면 전체 시연을 대체하지 않는다.
- 로컬 실제 서버 추가 확인(2026-11-24): #995 core/web·기존 PostgreSQL/Redis에 별도 검증용 학부모·자녀를 등록하고, API 목업과 시계 변경 없이 Chromium에서 `AUTH_STUDENT_ACCESS_TTL=2m`으로 검사했다. 실제 PIN 로그인, 새로고침, 동일 출처 `window.open`의 sessionStorage 복사와 동일 세션 복원, 빈 새 탭의 PIN 요구, 탭 하나 닫기, 명시적 로그아웃의 동일 세션 전파와 다른 세션 보존을 통과했다. 첫 발급 후 약 62초·124초의 실제 클릭·키 입력으로 갱신 및 다른 탭 반영을 확인했고, 별도 세션은 API 조회·새로고침에도 연장되지 않아 약 122초 뒤 401과 다음 조작 시 PIN 화면 복귀를 확인했다.
- 동석 확인: 현재 학부모 화면에는 동석 진입 버튼이 없어 실제 학부모 로그인 후 기존 프론트 gateway로 실제 학생 세션 발급 API를 호출했다. 이후 학생 화면 로그아웃과 보호자 비밀번호 복귀 폼, 기존 학생 토큰 거부를 확인했다. UI 로그아웃과 별개로 실제 API에서 학생 갱신 후 보호자 복귀만으로 학생 조회·갱신 모두 401이 되는 것도 확인했다. 동석 진입 버튼부터 끝까지의 사용자 동선 검증은 아니다.
- 검증 뒤 학생 로그인·갱신 기본값을 30분으로 복원하고 실제 응답의 `expiresIn=1800`, 학부모의 기존 `expiresIn=900`을 재확인했다. 기존 자녀·학습 데이터는 유지했다. AWS 배포 환경, 브라우저 메뉴의 직접 탭 복제·닫은 탭 복원, 학습 답안 작성부터 제출까지의 전체 동선은 이번 로컬 인증 검증에 포함하지 않는다.

## 19. 첫 사용 안내 완료 기록 (#1035, 2026-11-25)

에픽 #1034의 core 부분. 제안 [onboarding 7.1 B안](../proposals/onboarding.md)대로 학부모·학생이 첫 사용 안내를 끝냈는지 서버에 남긴다. DB 변경 근거는 [infra 9.30](infra.md#930-첫-사용-안내-완료-기록-migration-v58-1035-2026-11-25).

### API·권한·저장

- 추가 API: `GET·PUT /api/v1/me/onboarding`(학부모), `GET·PUT /api/v1/students/me/onboarding`(학생). 응답은 모두 `{completedAt: string | null}`, 200·`Cache-Control: no-store`. PUT 본문 없음
- PUT은 멱등. 이미 기록이 있으면 처음 시각을 그대로 돌려준다. 기록을 지우는 API는 없다(다시 보기는 web이 서버 기록을 지우지 않고 그 자리에서 재생)
- 학부모 경로는 PARENT 세션만. 학생 세션은 기존 `PublicAuthFilter`의 `/me/*` 차단으로, 관리자 세션은 서비스 역할 확인으로 403 `FORBIDDEN`
- 학생 경로는 `StudentLookService`와 같은 확인(역할 STUDENT·`studentScope` 1개·`requireLinked`). 학부모·관리자 세션은 기존 `/students/*` 필터 차단으로 403. 형제 학생은 학생별로 따로 남는다
- 학부모 안내는 `READY` 뒤에만 뜨므로 동의 전 허용 경로에 넣지 않았다(필수 동의가 없으면 기존 규칙대로 403 `CONSENT_REQUIRED`)
- 저장: `user_account.onboarding_completed_at`, `student.onboarding_completed_at`(V58). 코드는 `account` 패키지 `OnboardingController`·`OnboardingService`·`OnboardingRepository`

### 검증 결과

- core `OnboardingIntegrationTest` 4개 통과: 두 역할의 미완료 null·기록·재기록 시 처음 시각 유지, 형제·학부모/학생 기록 분리, 학생 세션 `/me/onboarding`·학부모 세션 `/students/me/onboarding`·관리자 세션 두 경로 403(GET·PUT), 필수 동의 전 학부모 403 `CONSENT_REQUIRED`
- core 전체 `test`: 784개(동의 전 시험 추가 전 783개 실행 뒤 새 시험만 재실행), 실패 0·건너뜀 3
- `python -O -m unittest discover -s scripts/tests`: local `migration.revision` v58 갱신 뒤 통과

## 20. 원문 제공 법정대리인 필수 동의 (#1064)

문서 이슈 #1058(에픽 #1064), 2026-11-26. 9절(#206)의 학생 전역 원문 공개 설정을 없애고, 학부모에게 자녀 원문을 주는 근거를 법정대리인 동의서 새 판의 필수 목적으로 옮긴다.

### 결정

- 학생 원문(학습 답변·돌아보기. 생각 메모는 P05대로 학생만 봄)은 자녀 등록 때 학부모가 동의하는 **법정대리인 동의서(GUARDIAN) 1.2**의 필수 목적으로 학부모에게 제공한다. 새 동의 종류·체크박스는 만들지 않고, #732(GUARDIAN 1.1)처럼 게시한 행은 고치지 않고 새 판 행을 추가한다
- 학생에게는 첫 사용 안내(화면 둘러보기, #1038) 첫 대사에 "네가 쓴 답과 돌아보기는 보호자도 함께 볼 수 있어."를 더해 알린다(에픽 #1064). 1번 대사: "안녕! 나는 {캐릭터}야. 네가 쓴 답과 돌아보기는 보호자도 함께 볼 수 있어. 지금부터 화면을 하나씩 같이 둘러보자!" 완료 기록은 기존 `/students/me/onboarding`(#1035) 그대로
- 학생별 원문 공개 설정(9절)·비공개 차단은 전부 없앤다. 원문 제공 조건은 연결 + 현재 법정대리인 동의만 남는다(기존 `CHILD_NOT_LINKED` 확인 그대로)
- 커뮤니티 공개 설정(10절, `COMMUNITY` 선택 동의)은 그대로다
- 배경(11/25 멘토링): 만 14세 미만은 부모 동의가 필요하고 글도 개인정보이므로, 학생 선택보다 "부모가 조회할 수 있다고 고지"하는 방식이 맞다는 의견. 법률 검토는 받지 않았다(아래 한계)

### GUARDIAN 1.2 문구 (core 구현 이슈 migration에 그대로 넣음)

- 원문: GUARDIAN 1.1(V54, `00000000-0000-4000-8000-000007320002`) 전체를 그대로 두고 **▸ 개인정보 수집·이용 내역의 두 번째 항목(학습 답변·초안·…)의 "수집·이용 목적" 줄 끝에 한 구절만 더한다**. 같은 자료를 다시 적는 새 항목은 만들지 않는다(같은 항목이 두 번 나와 읽기 어려움). 제목·머리말·위탁·국외 이전·거부 권리·철회 문장은 1.1과 같다
- `kind = 'GUARDIAN'`, `version = '1.2'`, `required = true`, `effective_from = 2026-11-27`(prod 배포일 기준안, 배포일이 바뀌면 이 날짜도 같이 바꿈)

```text
 - 항목: 학습 답변·초안·생각 메모·돌아보기, 학습 피드백 결과, 분석 대화, 주간 리포트
   수집·이용 목적: 학습 피드백 제공, 학부모 학습 현황·분석 대화·주간 리포트 제공, [초안] 법정대리인(학부모)에게 자녀의 학습 답변·돌아보기 원문 제공(생각 메모 제외)
   보유·이용기간: 자녀 삭제 또는 회원 탈퇴 시까지
```

- 1.1과 다른 곳은 목적 줄 끝 "`, [초안] 법정대리인(학부모)에게 자녀의 학습 답변·돌아보기 원문 제공(생각 메모 제외)`" 한 구절뿐. 원문을 보는 곳(리포트·학습 기록·분석 대화·추억 그림책)은 앞의 "학부모 학습 현황·분석 대화·주간 리포트 제공"과 겹쳐서 다시 적지 않음
- 생각 메모는 P05·FN-LRN-07대로 학부모 화면·리포트·분석 대화에 나오지 않으므로 "제외"를 적는다

- `[초안]` 표시는 8절 규칙대로 공식 안내서 예시에 근거 문구가 없어 새로 쓴 부분이라는 뜻
- 필수 문서 새 판이므로 시행일부터 기존 자녀는 학부모가 GUARDIAN 1.2에 다시 동의하기 전까지 이용이 막힌다(FN-ACC-02, 기존 재동의 화면). **데모·시연 계정도 시행일 뒤 다시 동의해야 함**

### 개인정보 처리방침(PRIVACY)은 1.3을 만들지 않음

- PRIVACY 1.2의 "3) 학부모 서비스 제공: 학습 현황 제공, 분석 대화 제공, 주간 리포트 생성·제공, 서비스 내 알림"은 원문 열람·추억 그림책을 따로 적지 않았지만, 자녀 기록을 법정대리인에게 주는 것은 "학습 현황 제공" 범위로 보고, 자녀 정보의 목적은 GUARDIAN 1.2에 명시한다
- PRIVACY는 계정 단위 필수 문서라 새 판을 내면 모든 학부모가 다시 동의해야 한다. 이번 변경은 자녀 정보 목적이라 GUARDIAN만 바꾼다(사용자 결정 2026-11-26). 다음에 PRIVACY를 고칠 일이 생기면 3)에 "자녀 학습 답변 원문 열람, 추억 그림책"을 함께 적는다

### API·DB·화면 변경 (구현은 에픽 #1064 하위 이슈)

| 영역 | 없애는 것 | 바뀌는 것 |
|---|---|---|
| core API | `GET·PUT /students/me/sharing-preferences`(학생), `GET /children/{childId}/sharing-preferences`(학부모), 오류 코드 `STUDENT_RECORDS_PRIVATE`(403), 리포트 상세 `parentSharingEnabled` | 학부모 답변 목록·상세·근거·분석 대화·리포트 받기·그림책 발급·목록·받기·같이 읽음은 연결·법정대리인 동의만 확인 |
| core 내부 | 내부 학생 프로필 응답의 `parentSharingEnabled` | `GET /internal/students/{studentId}/profile` → `{studentId, nickname, grade}` |
| core DB | `student.parent_sharing_enabled`(V21) 컬럼 | 두 migration으로 나눠 적용: V60 `guardian_consent_record_sharing`(GUARDIAN 1.2 행 추가, #1061), V61 `drop_student_parent_sharing`(컬럼 삭제, #1078, V60 릴리스가 prod에 반영된 뒤). 근거는 [infra 9.33](infra.md#933-법정대리인-동의서-12-시드-1061-v60-2026-11-26)·[9.37](infra.md#937-studentparent_sharing_enabled-삭제-1078-v61-2026-11-29) |
| report | 프로필의 공개 칸으로 원문·근거를 빼던 처리, 그림책 실패 코드 `STUDENT_RECORDS_PRIVATE` | 원문은 항상 리포트·그림책에 포함(무료·프리미엄 차이는 그대로) |
| web | 학생 설정의 "내 답 공개 설정" 카드·화면, 학부모 화면의 비공개 안내(학습 현황 위 "답변 원문 비공개 · 학습 수치는 확인 가능", 그림책 책장 "아이가 답 보여 주기를 켜야" 안내 포함) | 학생 둘러보기 1번 대사에 고지 한 문장. 동의 문서 본문(`ConsentFields`의 `<p>`)에 `white-space: pre-line`을 줘 항목마다 줄을 나눔(→ 2026-11-26 pre-wrap으로 반영, 8절 한계 해소) |

- 문서 반영(#1058): `docs/design`의 functional-spec(결정 표·권한 표·FN-ACC-02·16·DSH-09·RPT-07·09·14·18·P13·P20·P24·P28·2.6.1), api-spec(오류 코드·2장 표·리포트 상세·그림책 2.5.1·내부 프로필·5.15·5.16 변경 메모), erd, sequence-diagram(3.11·리포트 생성·일일 리포트), architecture, usecase, user-flow, class-diagram. 제안 문서(memory-book·memory-book-decisions·onboarding)는 상태 메모만
- 9절(#206)은 당시 기록으로 남긴다

### 한계

- 법률 검토를 받지 않음. "필수 동의 + 학생 고지"가 만 14세 미만 아동의 원문을 보호자에게 주는 근거로 충분한지 확인 필요(11/25 멘토링 A9)
- 이미 전달된 리포트·그림책 파일 중 #206 비공개 때문에 원문이 빠진 판은 다시 만들지 않는다(기존 판은 바꾸지 않는 규칙)
- 이미 둘러보기를 끝낸 기존 학생은 고지를 다시 보지 않는다(에픽 #1064). 시연 계정은 다시 만들거나 도움말 "화면 둘러보기 다시 하기"로 확인

## 21. 이전 버전 동의 철회 거절 (#1102, 2026-11-29)

2026-11-28 운영 점검에서 학부모 동의 이력에 같은 문서가 버전별로 여러 줄 나오고 모든 줄에 철회 버튼이 있었다. 이용 판정은 현재 시행 문서의 최신 기록만 보기 때문에(2장), 개정 전 버전 줄을 철회하면 200과 `WITHDRAWN` 기록만 남고 이용 상태는 그대로였다. 학부모가 철회한 것으로 오해할 수 있어 서버가 이런 요청을 받지 않게 했다.

- `ConsentService.withdraw`: 철회할 수 있는 기록은 현재 시행 중인 문서의, 같은 대상(계정 또는 자녀)의 가장 최근 기록뿐이다. `ConsentAccessMapper`의 `hasRequiredConsents`·`hasGuardianConsent`가 보는 기록과 같은 기준이다. 그 밖(개정 전 문서의 기록, 같은 문서에 더 최근 기록이 있는 옛 기록)은 409 `CONSENT_NOT_CURRENT` "현재 시행 중인 문서의 동의만 철회할 수 있습니다."로 거절하고 기록을 바꾸지 않는다
- 검사 순서: 본인 기록이 아니면 403 `FORBIDDEN` → 이미 `WITHDRAWN`이면 버전과 관계없이 같은 기록 반환(200) → 현재 기록이 아니면 409. 현재 문서는 게시 완결성 검사(`documents()`의 503) 없이 `currentDocuments()`로만 확인해, 다른 종류 문서가 미게시여도 철회는 막히지 않는다
- 그대로인 것: 선택 동의(COMMUNITY) 철회와 공개 설정 끄기, 이관 전 보호자의 옛 동의 철회가 지금 보호자 설정을 바꾸지 않는 것(그 기록은 이전 보호자 기준으로 현재 문서의 최근 기록이라 철회 가능). 탈퇴·연결 해제 등 다른 경로는 `ConsentService.withdraw`를 부르지 않는다
- 달라지는 경우: 문서가 개정된 뒤 새 버전에 아직 동의하지 않은 계정·자녀, 그리고 이관 뒤 문서가 개정된 이전 보호자는 철회할 수 있는 기록이 없다. 앞의 경우는 이미 재동의 전까지 이용이 막힌 상태다
- 검증: `ConsentChildrenTest`(개정·재동의 뒤 옛 버전 줄 철회는 409, 기록·이용 상태 그대로. 재동의로 생긴 같은 문서의 옛 기록도 409. 현재 버전 철회는 바로 차단), 기존 `CommunityIntegrationTest`·`StudentDeviceAuthTest`·`GuardianTransferIntegrationTest`
- 웹은 이 변경에서 고치지 않았다. 동의 이력 화면의 버전 표시와 철회 버튼 정리는 별도 이슈로 진행한다
