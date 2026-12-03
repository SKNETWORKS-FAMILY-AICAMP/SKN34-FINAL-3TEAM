import json
from copy import deepcopy
import hashlib
import unittest
from pathlib import Path
import yaml
from jsonschema import Draft202012Validator
ROOT=Path(__file__).resolve().parents[2]
class AdminOperationsContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc=yaml.safe_load((ROOT/'contracts/openapi/core-service.yaml').read_text(encoding='utf-8'))
    def test_existing_contracts_preserved(self):
        # The CI checkout is shallow. Keep the reviewed base contract fingerprints
        # in the test sources instead of requiring history or network access.
        baseline=json.loads((Path(__file__).parent/'fixtures/admin_operations_base_contracts.json').read_text(encoding='utf-8'))
        self.assertEqual(baseline['sourceCommit'],'85bf1079c34a3e713bcf5eedf0cfdfd7822dc5a4')
        self.assertEqual(baseline['upstreamSourceCommit'],'c44ace8305d7f14b41e48cb24897279aa6cde46a')
        self.assertEqual(len(baseline['paths']),91)
        self.assertEqual(len(baseline['schemas']),114)
        for section,current in [('paths',self.doc['paths']),('schemas',self.doc['components']['schemas'])]:
            for name,expected in baseline[section].items():
                self.assertIn(name,current)
                reviewed=deepcopy(current[name])
                # #995 changes only these student token descriptions; keep the original
                # fingerprint so every other field in the reviewed contract stays protected.
                if section == 'schemas' and name == 'StudentTokenResponse':
                    descriptions = {
                        'accessToken': (
                            'HS256 access JWT. 탭 sessionStorage에 보관하며 URL·localStorage에 넣지 않는다.',
                            'HS256 access JWT. 메모리 보관하며 URL·영구 저장소에 넣지 않는다.',
                        ),
                        'expiresIn': (
                            '설정된 미사용 허용 시간(초), 기본 1800초.',
                            '설정된 access TTL(초), 초기 기본 900초.',
                        ),
                    }
                    for field, (updated, original) in descriptions.items():
                        self.assertEqual(reviewed['properties'][field]['description'], updated)
                        reviewed['properties'][field]['description'] = original
                # #977 scopes payment history by child and returns the parent's paginated response.
                if section == 'paths' and name == '/payments':
                    operation = reviewed['get']
                    child_filter = {'name': 'childId', 'in': 'query', 'schema': {'type': 'string', 'format': 'uuid'}}
                    self.assertIn(child_filter, operation['parameters'])
                    operation['parameters'].remove(child_filter)
                    response = operation['responses']['200']['content']['application/json']
                    self.assertEqual(response['schema'], {'$ref': '#/components/schemas/OwnPaymentTransactions'})
                    response['schema'] = {'$ref': '#/components/schemas/PaymentTransactions'}
                # #1156 documents the credential list in the existing student device cookie.
                if section == 'paths' and name == '/auth/student/devices':
                    cookie = reviewed['post']['responses']['201']['headers']['Set-Cookie']
                    attrs = 'HttpOnly; Secure(로컬 HTTP만 false); SameSite=Strict; Path=/api/v1/auth/student;'
                    self.assertEqual(cookie['description'], (
                        f'student_device=등록 기기 자격증명(각 256bit 난수) 최대 4개를 점으로 연결; {attrs} 등록별 고정 90일 만료'
                    ))
                    cookie['description'] = f'student_device=256bit 난수; {attrs} 고정 90일 만료'
                # #1102 documents only the new 409 refusal of the withdrawal operation.
                if section == 'paths' and name == '/me/consents/{consentId}/withdrawal':
                    conflict = reviewed['post']['responses']['409']
                    self.assertTrue(conflict['description'].startswith('CONSENT_NOT_CURRENT'))
                    conflict['description'] = 'CONSENT_DOCUMENT_CHANGED / CHILD_LIMIT_REACHED'
                # #479 adds optional explanations; preserve every pre-existing report field.
                if section=='schemas' and name=='ReportDetail':
                    reviewed['allOf'][1]['properties'].pop('explanations',None)
                # #700 documents the optional attempt context core already forwards from learning RecordAttempt.
                if section=='schemas' and name in ('DashboardAttempt','DashboardPublicAttempt','DashboardAttemptDetail'):
                    self.assertEqual(reviewed['properties'].pop('context')['enum'],['THEME_DAY','THEME_REVIEW','EXTRA'])
                    self.assertNotIn('context',reviewed['required'])
                # #1196 forwards the optional scene pinned to the attempt; keep prior fields fingerprinted.
                if section=='schemas' and name in ('DashboardAttempt','DashboardPublicAttempt','DashboardAttemptDetail'):
                    scene = reviewed['properties']['themeScene']
                    self.assertEqual(set(scene), {'description', 'oneOf'})
                    self.assertEqual(scene['oneOf'], [
                        {'$ref': '#/components/schemas/DashboardThemeScene'},
                        {'type': 'null'},
                    ])
                    self.assertNotIn('themeScene',reviewed['required'])
                    reviewed['properties'].pop('themeScene')
                # #801 documents the optional answer times core already forwards from learning AnswerItem.
                if section=='schemas' and name=='DashboardAnswerItem':
                    for field in ('thinkingSeconds','writingSeconds'):
                        self.assertEqual(reviewed['properties'].pop(field)['type'],['integer','null'])
                        self.assertNotIn(field,reviewed['required'])
                # #367 extends registration only; retain all prior fields in the fingerprint.
                if section=='schemas' and name=='RegisterModelVersion':
                    reviewed['properties'].pop('registration',None)
                # #163 explicitly approves only these support operation error responses.
                # Normalize the approved additions while preserving every original field.
                support_operations={'/error-reports':'post','/inquiries':'post',
                    '/admin/error-reports/{reportId}':'get','/admin/inquiries/{inquiryId}':'get',
                    '/admin/error-reports/{reportId}/corrections':'post'}
                if section=='paths' and name in support_operations:
                    responses=reviewed[support_operations[name]]['responses']
                    for status in ('404','502','503','504'):
                        responses.pop(status,None)
                    responses['403']={'$ref':'#/components/responses/LearningProblem'}
                # #242 adds only the GET list operation; the original POST stays fingerprinted.
                if section=='paths' and name=='/admin/notices':
                    reviewed.pop('get',None)
                # FN-ACC-05 guardian password (2026-11-03): guardian entry locks the parent session instead of
                # consuming its refresh cookie, and reauth gains GUARDIAN_PASSWORD. Restore only those approved fields.
                if section=='paths' and name=='/auth/student-sessions':
                    post=reviewed['post']
                    post['description']=('부모 Bearer와 같은 세션의 refresh로 연결·활성 자녀 및 현재 필수/법정대리인 동의를 확인한다. '
                        '학생 access만 발급하고 부모 refresh를 소비·삭제하며 기존 부모 access를 거부한다. PIN 단독 진입은 #58 소유다.')
                    post['security']=[{'BearerAuth':[],'RefreshCookie':[]}]
                    ok=post['responses']['200']
                    ok['description']='학생 access 전용 응답. refresh 쿠키는 만료되며 원문 refresh를 응답하지 않는다.'
                    ok['headers']['Set-Cookie']={'description':'HttpOnly 쿠키. 성공 콜백은 OAuth 상태 쿠키 삭제와 refresh 설정의 복수 Set-Cookie를 반환한다. '
                        '학생 전환·로그아웃은 refresh 쿠키를 만료시킨다.','schema':{'type':'string'}}
                if section=='paths' and name=='/me/reauth':
                    for option in reviewed['post']['requestBody']['content']['application/json']['schema']['oneOf']:
                        purpose=option['properties'].get('purpose')
                        if purpose: purpose['enum'].remove('GUARDIAN_PASSWORD')
                # #289 extends reauthentication without removing guardian password support.
                if section=='paths' and name=='/me/reauth':
                    purposes=reviewed['post']['requestBody']['content']['application/json']['schema']['oneOf'][0]['properties']['purpose']['enum']
                    for purpose in ('CHILD_TRANSFER','TRANSFER_ACCEPT'):
                        self.assertIn(purpose,purposes)
                        purposes.remove(purpose)
                # #308 documents existing 409 codes only; request/response schemas stay fingerprinted.
                transfer_guards={'/children/{childId}/link':'delete',
                    '/children/{childId}/deletion-requests':'post','/me/withdrawal':'post'}
                if section=='paths' and name in transfer_guards:
                    conflict=reviewed[transfer_guards[name]]['responses']['409']
                    self.assertIn('TRANSFER_PENDING',conflict['description'])
                    conflict['description']='정책/상태 충돌'
                # #310 corrects the shared refresh cookie sentence to the V24 behavior (student switch keeps the locked
                # parent cookie) and lists PARENT_SESSION_LOCKED on /auth/refresh 401. Restore only those approved fields.
                if section=='paths':
                    for operation in reviewed.values():
                        for response in (operation.get('responses') or {}).values() if isinstance(operation,dict) else ():
                            cookie=(response.get('headers') or {}).get('Set-Cookie') if isinstance(response,dict) else None
                            if cookie and 'description' in cookie:
                                cookie['description']=cookie['description'].replace(
                                    '로그아웃은 refresh 쿠키를 만료시킨다. 학생 전환(/auth/student-sessions)은 잠긴 부모 refresh 쿠키를 지우지 않는다(V24).',
                                    '학생 전환·로그아웃은 refresh 쿠키를 만료시킨다.')
                # #425 turns the Google reauth callback into a browser HTML page (JSON body removed). Check the new
                # HTML-only responses, then restore the reviewed JSON shape so query parameters and security stay fingerprinted.
                if section=='paths' and name=='/auth/google/reauth/callback':
                    callback=reviewed['get']
                    self.assertIn('sagomungchi-reauth',callback.pop('description'))
                    self.assertEqual({code:list(r['content']) for code,r in callback['responses'].items()},{'200':['text/html'],'403':['text/html']})
                    callback['responses']={'200':{'description':'정상 처리','content':{'application/json':{'schema':{'type':'object'}}}},
                        '400':{'description':'유효하지 않은 입력'},'401':{'description':'인증 실패'},
                        '403':{'description':'권한/재인증 실패'},'409':{'description':'정책/상태 충돌'}}
                if section == 'paths' and name == '/auth/refresh':
                    post = reviewed['post']
                    self.assertIn('PARENT_SESSION_LOCKED', post['responses']['401']['description'])
                    post['responses']['401'] = {'$ref': '#/components/responses/Unauthenticated'}
                    # #1055 documents revocation of guardian-entered student sessions.
                    self.assertEqual(post['description'], (
                        '부모·관리자 refresh를 원자적으로 회전한다. 최초 로그인부터 기본 7일 만료는 연장하지 않는다. '
                        '재사용 시 해당 세션과 그 세션에서 동석으로 진입한 학생 세션을 함께 폐기한다. 학생은 access만 발급받는다.'
                    ))
                    post['description'] = (
                        '부모·관리자 refresh를 원자적으로 회전한다. 최초 로그인부터 기본 7일 만료는 연장하지 않는다. '
                        '재사용은 해당 세션을 폐기한다. 학생 세션은 refresh를 발급하지 않으며 이 경로를 사용할 수 없다.'
                    )
                # #317 added a 403 entry before default on the parent record/conversation/report evidence paths
                # (its STUDENT_RECORDS_PRIVATE half was removed by #1061). Remove only that added entry.
                if section=='paths':
                    for operation in reviewed.values():
                        responses=operation.get('responses') if isinstance(operation,dict) else None
                        forbidden=(responses or {}).get('403')
                        if isinstance(forbidden,dict) and forbidden.get('description')=='권한 없음(FORBIDDEN·CHILD_NOT_LINKED 등)':
                            responses.pop('403')
                # #262 adds only rubric element code·goodThought: core relays learning records unchanged to the dashboard.
                if section=='schemas' and name=='DashboardElement':
                    for field in ('code','goodThought'):
                        reviewed['required'].remove(field)
                        reviewed['properties'].pop(field)
                    # #656 drops RECORD from the judgment element sourceType (Metric-only) and adds its description.
                    source=reviewed['properties']['sourceType']
                    self.assertIn('#656',source.pop('description'))
                    self.assertEqual(source['enum'],['RULE','ANSWER_KEY','AI_OBSERVATION',None])
                    source['enum']=['RECORD',*source['enum']]
                # #415 parent ID/password login adds loginId·authMethod to /me and makes email nullable for those accounts.
                if section=='schemas' and name=='ParentMeResponse':
                    for field in ('loginId','authMethod'):
                        reviewed['required'].remove(field)
                        reviewed['properties'].pop(field)
                    self.assertEqual(reviewed['properties']['email']['type'],['string','null'])
                    reviewed['properties']['email']={'type':'string','format':'email'}
                # #882 specifies the optional theme-specific mission guide without changing the general response.
                if section=='paths' and name=='/missions/{missionId}':
                    get=reviewed['get']
                    self.assertEqual(get.pop('parameters'),[{'name':'context','in':'query','required':False,
                        'schema':{'type':'string','enum':['EXTRA','THEME_DAY','THEME_REVIEW']},'description':'생략하면 일반 미션 안내'}])
                    self.assertIn('게시 당시',get['description'])
                    get['description']='STUDENT 전용. 검증된 본인 학생의 grade·demo를 core DB에서 결정해 전달하며 클라이언트 query는 사용하지 않는다. learning의 공개 전 정답·예시 답 비공개 계약을 유지한다.'
                # #387 adds the attempt start {context} body and the core limit/premium errors; restore only the approved fields.
                if section=='paths' and name=='/missions/{missionId}/attempts':
                    post=reviewed['post']
                    self.assertIn('USAGE_LIMIT_REACHED',post['responses']['429']['description'])
                    self.assertIn('PREMIUM_REQUIRED',post['responses']['403']['description'])
                    post.pop('requestBody')
                    for status in ('400','403','409','429','503'):
                        post['responses'].pop(status)
                    post['description']=('STUDENT 전용. 검증된 본인 학생의 grade·demo를 core DB에서 결정해 /internal/missions/{missionId}/attempts에 쿼리로 전달하며 '
                        '클라이언트 query는 사용하지 않는다. learning은 신규 생성 201·기존 진행 시도 반환 200을 구분하며 core는 상태를 그대로 전달한다. '
                        '신규 시도 제공 범위 검사·기존 진행 시도 선택과 당시 버전 유지는 learning 소유다. 일일 한도는 core Redis 책임이며 learning은 관여하지 않는다. '
                        '후속 한도 연계는 201만 집계하고 200은 집계하지 않는다. 한도 도달 시에도 기존 이어하기는 허용하고 신규 생성만 차단해야 한다. '
                        '한도 검사·기존 시도 판별·신규 생성 차단의 처리 순서는 후속 구현에서 검증한다. Redis 한도 기능은 현재 프록시 구현 범위 밖이다.')
                    post['responses']['200']['description']='기존 진행 시도 반환(이어하기). 후속 일일 한도 집계 대상 아님.'
                    post['responses']['201']['description']='신규 시도 생성. 후속 core Redis 일일 한도 집계 대상.'
                # #355 adds only the ai mission draft usage type; the other call types stay fingerprinted.
                if section=='schemas' and name=='CallType':
                    reviewed['enum'].remove('MISSION_DRAFT')
                    # #439 adds only the ai weekly theme text/image usage types.
                    reviewed['enum'].remove('THEME_DRAFT'); reviewed['enum'].remove('THEME_IMAGE')
                    # #480 adds only the report explanation sLLM usage type.
                    reviewed['enum'].remove('REPORT_EXPLANATION')
                    # #467 adds only the knowledge embedding usage type.
                    reviewed['enum'].remove('KNOWLEDGE_EMBEDDING')
                    # #436 adds only the weekly theme video usage type.
                    reviewed['enum'].remove('THEME_VIDEO')
                    # #566 adds only the memory search embedding/explanation usage types.
                    reviewed['enum'].remove('MEMORY_EMBEDDING'); reviewed['enum'].remove('MEMORY_EXPLANATION')
                    # #680 adds only the memory search query rewrite usage type.
                    reviewed['enum'].remove('MEMORY_QUERY')
                    reviewed['enum'].remove('WORD_HELP')
                # #390 (P24 daily report) adds only the periodType filter/field, daily detail fields and two
                # daily notification types. Remove exactly those additions; every other field stays fingerprinted.
                if section=='paths' and name=='/children/{childId}/reports':
                    get=reviewed['get']
                    self.assertEqual(get['summary'],'연결 자녀의 일일·주간 리포트 목록')
                    get['summary']='연결 자녀의 주간 리포트 목록'
                    get['parameters']=[p for p in get['parameters'] if p.get('name')!='periodType']
                if section=='paths' and name=='/reports/{reportId}/regenerate':
                    self.assertIn('P24',reviewed['post'].pop('description'))
                if section=='schemas' and name in ('ReportSummary','ReportJobAccepted'):
                    reviewed['required'].remove('periodType'); reviewed['properties'].pop('periodType')
                if section=='schemas' and name=='ReportDetail':
                    for field in ('problems','themeSummary','correctionNotice'):
                        reviewed['allOf'][1]['properties'].pop(field)
                if section=='schemas' and name=='NotificationType':
                    # #432 adds only the GRADE_PROMOTED type, #1025 only MEMORY_BOOK_READ_REMINDER (described in the same sentence).
                    description=reviewed.pop('description')
                    self.assertIn('GRADE_PROMOTED',description); self.assertIn('MEMORY_BOOK_READ_REMINDER',description)
                    for value in ('DAILY_REPORT_COMPLETED','DAILY_REPORT_FAILED','GRADE_PROMOTED','MEMORY_BOOK_READ_REMINDER'):
                        reviewed['enum'].remove(value)
                if section=='schemas' and name=='NotificationSettings':
                    self.assertEqual(reviewed['properties']['items']['maxItems'],10)
                    reviewed['properties']['items']['maxItems']=6
                # #432 stores grades up to middle school third grade (9); only the upper bound changed.
                if section=='schemas' and name in ('StudentDeviceToken','ChildListItem','DashboardChild','Child'):
                    grade=reviewed['properties']['child']['properties']['grade'] if name=='StudentDeviceToken' else reviewed['properties']['grade']
                    if name=='Child':
                        self.assertEqual(grade['enum'],[3,4,5,6,7,8,9]); grade['enum']=[3,4,5,6]
                    else:
                        self.assertEqual(grade['maximum'],9); grade['maximum']=6
                if section=='paths' and name=='/children/{childId}':
                    grade=reviewed['patch']['requestBody']['content']['application/json']['schema']['properties']['grade']
                    self.assertEqual(grade['maximum'],9); grade['maximum']=6
                # #388 (P20 community) adds only the optional COMMUNITY consent kind, the COMMUNITY_POST report target,
                # the community reviewResult rule and the admin linkedPost. Remove exactly those additions.
                if section=='schemas' and name=='ConsentDocument':
                    kind=reviewed['properties']['kind']
                    self.assertIn('COMMUNITY',kind.pop('description'))
                    kind['enum'].remove('COMMUNITY')
                if section=='schemas' and name=='SupportReportSubmission':
                    target=reviewed['properties']['targetType']
                    self.assertIn('COMMUNITY_POST',target.pop('description'))
                    target['enum'].remove('COMMUNITY_POST')
                if section=='schemas' and name=='SupportReview':
                    self.assertIn('COMMUNITY_POST',reviewed['properties']['reviewResult'].pop('description'))
                if section=='schemas' and name=='SupportReport':
                    self.assertEqual(reviewed['properties'].pop('linkedPost'),{'$ref':'#/components/schemas/CommunityLinkedPost'})
                # #244 adds the corrected flag and extends the impact description; retain the original fingerprints.
                if section=='schemas' and name=='DashboardJudgment':
                    self.assertEqual(reviewed['properties'].pop('corrected')['type'],'boolean')
                    # #614 documents the judgmentId core already forwards from learning Judgment.
                    self.assertEqual(reviewed['properties'].pop('judgmentId')['format'],'uuid')
                    reviewed['required'].remove('judgmentId')
                if section=='schemas' and name=='SupportCorrection':
                    original,added=reviewed['properties']['impact']['description'].split(' conversation·report는 AFFECTED')
                    self.assertIn('신고자 응답은 null',added)
                    reviewed['properties']['impact']['description']=original
                # #367 adds optional evidence limitations; retain the original evidence fingerprint.
                if section=='schemas' and name=='EvaluationEvidence':
                    self.assertEqual(reviewed['properties'].pop('limitations')['default'],[])
                    # #728 adds the optional recommendation tag only.
                    self.assertEqual(reviewed['properties'].pop('recommendation'),{'$ref':'#/components/schemas/ModelRecommendation'})
                # #728 adds the pipeline preflight FAIL extension field only.
                if section=='schemas' and name=='Problem':
                    self.assertEqual(reviewed['properties'].pop('preflight')['$ref'],'#/components/schemas/ModelPreflightResult')
                if section=='schemas' and name=='RegisterModelVersion':
                    self.assertEqual(reviewed.pop('allOf')[0]['then']['required'],['artifactUri'])
                # #423 documents the existing response bodies (Kotlin DTO / report EvidencePage) instead of bare objects.
                # Check the approved refs, then restore the reviewed {type: object} shape so everything else stays fingerprinted.
                documented={('/me','patch','200'):'AccountName',('/children/{childId}','patch','200'):'Child',
                    ('/children/{childId}/deletion-impact','get','200'):'ChildDeletionImpact',
                    ('/me/withdrawal/precheck','get','200'):'WithdrawalPrecheck',
                    ('/me/withdrawal','post','202'):'WithdrawalRequested',('/me/withdrawal','get','200'):'WithdrawalStatus'}
                for (path,method,status),ref in documented.items():
                    if section=='paths' and name==path:
                        content=reviewed[method]['responses'][status]['content']['application/json']
                        self.assertEqual(content['schema'],{'$ref':'#/components/schemas/'+ref})
                        content['schema']={'type':'object'}
                # #1051 adds the groupBy parameter, group key and p50/p95 latency only; callType becomes null outside CALL_TYPE grouping.
                if section=='paths' and name=='/admin/ai-usage':
                    params=reviewed['get']['parameters']
                    added=[q for q in params if q.get('name')=='groupBy']
                    self.assertEqual([q['schema'] for q in added],[{'$ref':'#/components/schemas/UsageGroupBy'}])
                    reviewed['get']['parameters']=[q for q in params if q.get('name')!='groupBy']
                    ok=reviewed['get']['responses']['200']
                    self.assertIn('묶음별 집계',ok['description'])
                    ok['description']='기간 내 호출이 있는 종류별 집계. 빈 기간은 items 빈 배열.'
                if section=='schemas' and name=='AiUsageResponse':
                    self.assertEqual(reviewed['properties'].pop('groupBy'),{'$ref':'#/components/schemas/UsageGroupBy'})
                    reviewed['required'].remove('groupBy')
                if section=='schemas' and name=='UsageSummary':
                    for added in ['key','p50LatencyMs','p95LatencyMs']:
                        reviewed['properties'].pop(added); reviewed['required'].remove(added)
                    self.assertIn({'type':'null'},reviewed['properties']['callType'].pop('oneOf'))
                    reviewed['properties']['callType']={'$ref':'#/components/schemas/CallType'}
                # #1179 sums only recorded tokens and costs and counts calls without tokens; retain the earlier fingerprints.
                if section=='paths' and name=='/admin/ai-usage':
                    summed='토큰·비용은 기록된 호출만 더하고 빠진 호출은 unmeasuredTokenCalls·unpricedCalls로 센다(#1179).'
                    self.assertIn(summed,reviewed['get']['description'])
                    reviewed['get']['description']=reviewed['get']['description'].replace(summed,'미산정 비용이 포함되면 costUsd는 null이다.')
                if section=='schemas' and name=='UsageSummary':
                    self.assertEqual(reviewed['properties'].pop('unmeasuredTokenCalls')['minimum'],0)
                    reviewed['required'].remove('unmeasuredTokenCalls')
                    for tokens in ['inputTokens','outputTokens']:
                        self.assertIn('#1179',reviewed['properties'][tokens]['description'])
                        reviewed['properties'][tokens]['description']='미기록 호출이 있으면 null'
                # #764 separates externally billed calls from unpriced ones; retain the original usage fingerprints.
                if section=='paths' and name=='/admin/ai-usage':
                    original,added=reviewed['get']['description'].split(' 서비스 밖에서 따로 청구되는')
                    self.assertIn('externallyBilledCalls',added)
                    reviewed['get']['description']=original
                if section=='schemas' and name=='UsageSummary':
                    self.assertEqual(reviewed['properties'].pop('externallyBilledCalls')['minimum'],0)
                    reviewed['required'].remove('externallyBilledCalls')
                    reviewed['properties']['costUsd']['description']='미산정 호출이 있으면 null'
                    self.assertIn('별도 청구 제외',reviewed['properties']['unpricedCalls'].pop('description'))
                if section=='schemas' and name=='ReportEvidence':
                    self.assertIn('EvidencePage',reviewed['description'])
                    reviewed={'type':'object','description':'report-api 근거 JSON을 보존. 삭제 근거는 available=false. 구체적인 필드는 #54에서 확정한다.'}
                # #1178 adds hasCompleted (ever completed, true during a retry) to the student mission list item; retain the original fingerprint.
                if section=='schemas' and name=='DashboardMissionListItem':
                    added=reviewed['allOf'][1]
                    self.assertEqual(added['properties'].pop('hasCompleted')['type'],'boolean')
                    added['required'].remove('hasCompleted')
                    self.assertIn('가장 최근 시도',added['properties']['status'].pop('description'))
                # #1200 adds only the optional approverNames map (approver ID -> admin display name); keep the original fingerprint.
                if section=='schemas' and name=='ModelVersionPage':
                    self.assertEqual(reviewed['properties'].pop('approverNames')['additionalProperties'],{'type':'string'})
                    self.assertNotIn('approverNames',reviewed['required'])
                canonical=json.dumps(reviewed,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf-8')
                self.assertEqual(expected,hashlib.sha256(canonical).hexdigest(),f'{section}/{name}')
    def test_admin_paths_and_retry_key(self):
        paths=self.doc['paths']
        for name in ['overview','jobs','queues','audit-logs','missions']: self.assertIn('/admin/'+name,paths)
        retry=paths['/admin/jobs/{jobId}/retry']['post']
        self.assertTrue(any(p['name']=='Idempotency-Key' and p['required'] for p in retry['parameters']))
        self.assertEqual(10,sum(len(v) for k,v in paths.items() if k.startswith('/admin/missions')))
    def test_schema_does_not_invent_updated_at_or_expose_free_text(self):
        schemas=self.doc['components']['schemas']
        self.assertNotIn('updatedAt',schemas['OperationJob']['properties'])
        self.assertNotIn('errorDetail',schemas['OperationExecution']['properties'])
        self.assertFalse(schemas['OperationAudit']['properties']['detail']['additionalProperties'])
        for name,schema in schemas.items():
            if name.startswith('Operation'): Draft202012Validator.check_schema(schema)
    def test_queue_allowlist(self):
        definition=json.loads((ROOT/'infrastructure/gitops/charts/platform-data/files/rabbitmq/definitions.json').read_text())
        self.assertEqual(45,len(definition['queues']))  # #370 work + 3 retry + DLQ 추가, 추억 그림책 report·core 큐 각 work + 3 retry + DLQ(#966)
        self.assertEqual({'/'},{q['vhost'] for q in definition['queues']})
