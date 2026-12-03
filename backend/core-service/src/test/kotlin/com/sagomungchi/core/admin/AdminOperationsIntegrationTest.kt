package com.sagomungchi.core.admin
import com.fasterxml.jackson.databind.ObjectMapper
import com.sagomungchi.core.IntegrationTestSupport
import com.sagomungchi.core.account.service.TokenService
import com.sagomungchi.core.account.service.AuthService
import com.sagomungchi.core.admin.service.OperationRetryService
import com.sagomungchi.core.admin.service.OperationsService
import com.sagomungchi.core.admin.domain.*
import com.sagomungchi.core.notification.messaging.NotificationRedisPublisher
import com.sagomungchi.core.notification.domain.NotificationStored
import com.sagomungchi.core._common.web.HttpExchangeResult
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.BeforeEach
import org.mockito.Mockito.*
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.http.MediaType
import org.springframework.transaction.support.TransactionSynchronizationManager
import java.net.InetSocketAddress
import java.time.OffsetDateTime
import java.util.UUID
import java.util.concurrent.*
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.*

@AutoConfigureMockMvc
class AdminOperationsIntegrationTest : IntegrationTestSupport() {
    @Autowired lateinit var mvc: MockMvc
    @Autowired lateinit var jdbc: JdbcTemplate
    @Autowired lateinit var tokens: TokenService
    @Autowired lateinit var auth: AuthService
    @Autowired lateinit var json: ObjectMapper
    @Autowired lateinit var retry: OperationRetryService
    @Autowired lateinit var operations: OperationsService
    @MockitoSpyBean lateinit var missionAudits: com.sagomungchi.core.admin.repository.MissionAuditRepository
    @MockitoSpyBean lateinit var learningClient: com.sagomungchi.core._common.client.LearningClient
    @MockitoSpyBean lateinit var publisher: NotificationRedisPublisher
    private fun token(permission: String?="SERVICE_OPS",role: String="ADMIN"): Pair<UUID,String> {
        val user=account(jdbc,role,permission)
        if(role=="PARENT") consents(jdbc,user)
        return user to tokens.access(session(jdbc,user,role))
    }
    private fun notification(actor: UUID,status: String="FAILED"): UUID {
        val id=UUID.randomUUID()
        jdbc.update("INSERT INTO notification(id,user_id,type,source_event_id,title,link,status,retry_count,failure_reason,created_at) VALUES(?,?,'REPORT_COMPLETED',?,'synthetic title','/parent/report',?,0,'raw secret student answer',?)",
            id,actor,UUID.randomUUID(),status,OffsetDateTime.parse("2026-01-02T00:00:00Z"))
        return id
    }
    @BeforeEach fun resetHttp() { requests.clear(); statsStatus=200; statsBody=STATS; missionStatus=200; missionContentType=null; missionBody=MISSIONS }

    @Test fun `관리자 실제 HTTP 응답 다섯 종류를 계약 검사에 제공한다`() {
        val (actor, access) = token()
        val id = notification(actor)
        val paths = linkedMapOf(
            "OperationOverview" to "/overview?from=2026-01-01&to=2026-01-03",
            "OperationJobPage" to "/jobs?from=2026-01-01&to=2026-01-03&type=NOTIFICATION&status=FAILED",
            "OperationJob" to "/jobs/$id",
            "OperationQueues" to "/queues",
            "OperationAuditPage" to "/audit-logs",
        )
        val responses = paths.mapValues { (_, path) ->
            val body = mvc.get("/api/v1/admin$path") {
                header("Authorization", "Bearer $access")
            }.andExpect { status { isOk() } }.andReturn().response.contentAsString
            json.readTree(body)
        }
        val output = java.nio.file.Path.of("build/generated-contracts/admin-operations.json")
        java.nio.file.Files.createDirectories(output.parent)
        json.writerWithDefaultPrettyPrinter().writeValue(output.toFile(), responses)
    }

    @Test fun `401 403 permissions and exact general administrator reads`() {
        val id=UUID.randomUUID()
        val paths=listOf("/overview","/jobs","/jobs/$id","/queues","/audit-logs","/missions")
        paths.forEach { mvc.get("/api/v1/admin$it").andExpect { status { isUnauthorized() } } }
        val (_,parent)=token(null,"PARENT")
        paths.forEach { mvc.get("/api/v1/admin$it") { header("Authorization","Bearer $parent") }.andExpect { status { isForbidden() } } }
        for(permission in listOf(null,"CONTENT","PAYMENT_VIEW","PAYMENT_REFUND")) {
            val (_,access)=token(permission)
            listOf("/jobs","/queues").forEach { mvc.get("/api/v1/admin$it") { header("Authorization","Bearer $access") }.andExpect { status { isForbidden() } } }
            mvc.post("/api/v1/admin/jobs/$id/retry") { header("Authorization","Bearer $access");header("Idempotency-Key",UUID.randomUUID()) }.andExpect { status { isForbidden() } }
            listOf("/overview?from=2026-01-01&to=2026-01-03","/audit-logs?from=2026-01-01&to=2026-01-03").forEach {
                mvc.get("/api/v1/admin$it") { header("Authorization","Bearer $access") }.andExpect { status { isOk() } }
            }
            if(permission!="CONTENT") mvc.post("/api/v1/admin/missions") { header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}" }.andExpect { status { isForbidden() } }
        }
    }
    @Test fun `overview uses actual learning contract and preserves failures without private fields`() {
        val (_,access)=token()
        val path="/api/v1/admin/overview?from=2026-01-01&to=2026-01-03"
        val result=mvc.get(path) { header("Authorization","Bearer $access") }.andExpect {
            status { isOk() };jsonPath("$.learning.attempts") { value(7) };jsonPath("$.learning.completedAttempts") { value(3) }
        }.andReturn().response.contentAsString
        assertFalse(result.contains("secret"));assertFalse(result.contains("studentName"));assertEquals(4,json.readTree(result).path("missionCounts").size());assertEquals(12,json.readTree(result).path("missionCounts")[0].path("count").asInt())
        val req=requests.last();assertEquals("ADMIN",req.role);assertNull(req.scope);assertEquals("test-token",req.token)
        statsStatus=503
        mvc.get(path) { header("Authorization","Bearer $access") }.andExpect { status { isServiceUnavailable() } }
        statsStatus=200;statsBody="{\"attempts\":0}"
        mvc.get(path) { header("Authorization","Bearer $access") }.andExpect { status { isServiceUnavailable() };jsonPath("$.code") { value("LEARNING_INVALID_RESPONSE") } }
        mvc.get("/api/v1/admin/overview?from=2026-01-01") { header("Authorization","Bearer $access") }.andExpect { status { isBadRequest() } }
    }
    @Test fun `jobs map actual ids and histories with stable filters pagination and redaction`() {
        val (actor,access)=token();val id=notification(actor)
        val execution=UUID.randomUUID()
        jdbc.update("INSERT INTO job_execution(id,job_type,job_id,attempt_no,status,error_code,error_detail,triggered_by,started_at,finished_at) VALUES(?,'NOTIFICATION',?,1,'FAILED','raw secret','private student answer',?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",execution,id,actor)
        jdbc.update("INSERT INTO audit_log(id,actor_user_id,action,target_type,target_id,result,detail,created_at) VALUES(?,?,'JOB_RETRY','NOTIFICATION',?,'FAILURE','{\"secret\":\"student text\"}',CURRENT_TIMESTAMP)",UUID.randomUUID(),actor,id)
        val detail=mvc.get("/api/v1/admin/jobs/$id") { header("Authorization","Bearer $access") }.andExpect {
            status { isOk() };jsonPath("$.jobId") { value(id.toString()) };jsonPath("$.failureReason") { value("REDACTED_ERROR") }
            jsonPath("$.executions[0].executionId") { value(execution.toString()) };jsonPath("$.retryable") { value(true) };jsonPath("$.updatedAt") { doesNotExist() }
        }.andReturn().response.contentAsString
        assertFalse(detail.contains("secret"));assertFalse(detail.contains("student answer"));assertFalse(detail.contains("errorDetail"))
        mvc.get("/api/v1/admin/jobs?from=2026-01-01&to=2026-01-03&type=NOTIFICATION&status=FAILED&size=1") { header("Authorization","Bearer $access") }.andExpect { status { isOk() };jsonPath("$.items.length()") { value(1) } }
        mvc.get("/api/v1/admin/jobs?from=2026-01-01&to=2026-01-03&page=1001") { header("Authorization","Bearer $access") }.andExpect { status { isBadRequest() } }
        val audits=mvc.get("/api/v1/admin/audit-logs?targetId=$id&targetType=NOTIFICATION") { header("Authorization","Bearer $access") }.andExpect { status { isOk() } }.andReturn().response.contentAsString
        assertFalse(audits.contains("secret"));assertTrue(json.readTree(audits)["items"].all { it["detail"] == null || it["detail"].isNull })
    }
    @Test fun `model version audit query exposes only the approved operation fields`() {
        val (actor,access)=token(); val target=UUID.randomUUID(); val previous=UUID.randomUUID()
        val detail=json.writeValueAsString(mapOf("name" to "m2-klue-essay", "version" to "3.1",
            "scopes" to listOf("judgment/grade-5/essay"), "reason" to "범위를 확인하고 승인",
            "reanalysisPlanned" to true, "previousVersionId" to previous, "secret" to "private student text"))
        jdbc.update("INSERT INTO audit_log(id,actor_user_id,action,target_type,target_id,result,detail,created_at) VALUES(?,?,'MODEL_ACTIVATE','MODEL_VERSION',?,'SUCCESS',CAST(? AS jsonb),CURRENT_TIMESTAMP)", UUID.randomUUID(),actor,target,detail)
        val body=mvc.get("/api/v1/admin/audit-logs?targetId=$target&targetType=MODEL_VERSION") {
            header("Authorization","Bearer $access")
        }.andExpect {
            status { isOk() }; jsonPath("$.items[0].detail.scopes[0]") { value("judgment/grade-5/essay") }
            jsonPath("$.items[0].detail.reason") { value("범위를 확인하고 승인") }
            jsonPath("$.items[0].detail.reanalysisPlanned") { value(true) }
            jsonPath("$.items[0].detail.previousVersionId") { value(previous.toString()) }
        }.andReturn().response.contentAsString
        assertFalse(body.contains("secret")); assertFalse(body.contains("private student text"))
    }
    @Test fun `audit rows name admin actors and keep other account details out`() {
        val (actor,access)=token(); val target=UUID.randomUUID()
        jdbc.update("UPDATE user_account SET display_name='운영 담당 김' WHERE id=?",actor)
        val parent=account(jdbc,"PARENT",null)
        val missing=UUID.randomUUID()
        listOf(actor,parent,missing).forEachIndexed { i,who -> jdbc.update("INSERT INTO audit_log(id,actor_user_id,action,target_type,target_id,result,created_at) VALUES(?,?,'JOB_RETRY','NOTIFICATION',?,'SUCCESS',?)",
            UUID.randomUUID(),who,target,OffsetDateTime.now().minusMinutes(i.toLong())) }
        val items=json.readTree(mvc.get("/api/v1/admin/audit-logs?targetId=$target&targetType=NOTIFICATION") { header("Authorization","Bearer $access") }
            .andExpect { status { isOk() } }.andReturn().response.contentAsString)["items"].associateBy { it["actorUserId"].asText() }
        assertEquals("운영 담당 김",items.getValue(actor.toString())["actorName"].asText()); assertEquals("ADMIN",items.getValue(actor.toString())["actorRole"].asText())
        assertTrue(items.getValue(parent.toString())["actorName"].isNull); assertEquals("PARENT",items.getValue(parent.toString())["actorRole"].asText())
        assertTrue(items.getValue(missing.toString())["actorName"].isNull); assertTrue(items.getValue(missing.toString())["actorRole"].isNull)
    }
    @Test fun `real Redis retry stores actual execution and audit and replays same key response`() {
        val (actor,access)=token();val id=notification(actor);val key=UUID.randomUUID()
        fun call()=mvc.post("/api/v1/admin/jobs/$id/retry") { header("Authorization","Bearer $access");header("Idempotency-Key",key) }
            .andExpect { status { isOk() };jsonPath("$.status") { value("COMPLETED") };jsonPath("$.retryCount") { value(1) } }.andReturn().response.contentAsString
        val first=call();assertEquals(first,call())
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM job_execution WHERE job_id=?",Int::class.java,id))
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE target_id=?",Int::class.java,id))
        verify(publisher,times(1)).publish(NotificationStored(id,actor))
        mvc.post("/api/v1/admin/jobs/$id/retry") { header("Authorization","Bearer $access") }.andExpect { status { isBadRequest() } }
    }
    @Test fun `same key and different key simultaneous retry cannot run a second delivery`() {
        val (actor,access)=token();val id=notification(actor);val key=UUID.randomUUID();val entered=CountDownLatch(1);val release=CountDownLatch(1)
        doAnswer { invocation ->
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive())
            entered.countDown();assertTrue(release.await(10,TimeUnit.SECONDS));invocation.callRealMethod()
        }.`when`(publisher).publish(NotificationStored(id,actor))
        val pool=Executors.newFixedThreadPool(2)
        try {
            val first=pool.submit<HttpExchangeResult> { retry.retry(id,key,auth.authenticate(access)) }
            assertTrue(entered.await(10,TimeUnit.SECONDS))
            val same=runCatching { retry.retry(id,key,auth.authenticate(access)) }.exceptionOrNull()
            assertNotNull(same)
            assertEquals(409,retry.retry(id,UUID.randomUUID(),auth.authenticate(access)).status)
            release.countDown();assertEquals(200,first.get(15,TimeUnit.SECONDS).status)
            assertEquals(1,jdbc.queryForObject("SELECT retry_count FROM notification WHERE id=?",Int::class.java,id))
            assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM job_execution WHERE job_id=?",Int::class.java,id))
            assertEquals(200,retry.retry(id,key,auth.authenticate(access)).status)
        } finally { release.countDown();pool.shutdownNow() }
    }

    @Test fun `failed actual delivery keeps failure retryability history and first response`() {
        val (actor,access)=token();val id=notification(actor);val key=UUID.randomUUID()
        doAnswer {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive())
            jdbc.update("UPDATE notification SET status='FAILED',failure_reason='REDIS_PUBLISH_FAILED' WHERE id=?",id)
            null
        }.`when`(publisher).publish(NotificationStored(id,actor))
        val first=retry.retry(id,key,auth.authenticate(access))
        assertEquals(200,first.status)
        val job=json.readTree(first.body);assertEquals("FAILED",job.path("status").asText());assertTrue(job.path("retryable").asBoolean())
        assertEquals("REDIS_PUBLISH_FAILED",job.path("executions").last().path("errorCode").asText())
        assertContentEquals(first.body,retry.retry(id,key,auth.authenticate(access)).body)
        assertEquals("FAILURE",jdbc.queryForObject("SELECT result FROM audit_log WHERE target_id=?",String::class.java,id))
        verify(publisher,times(1)).publish(NotificationStored(id,actor))
    }

    @Test fun `conversation retry rejects invalid owner without fabricated execution`() {
        val (actor,access)=token();val student=UUID.randomUUID();val report=UUID.randomUUID();val conv=UUID.randomUUID();val message=UUID.randomUUID()
        jdbc.update("INSERT INTO student(id,nickname,grade,birth_year,is_demo,status,pin_failed_count,created_at,updated_at) VALUES(?,'synthetic',3,2017,false,'ACTIVE',0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",student)
        jdbc.update("INSERT INTO report_job(id,student_id,period_type,period_from,period_to,trigger,status,retry_count,created_at) VALUES(?,?,'WEEKLY','2026-01-01','2026-01-07','SCHEDULE','FAILED',0,CURRENT_TIMESTAMP)",report,student)
        jdbc.update("INSERT INTO conversation(id,parent_user_id,student_id,period_from,period_to,created_at,updated_at) VALUES(?,?,?,'2026-01-01','2026-01-07',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",conv,actor,student)
        jdbc.update("INSERT INTO conversation_message(id,conversation_id,seq,question,scope_changed,status,retry_count,created_at) VALUES(?,?,1,'student secret',false,'FAILED',0,CURRENT_TIMESTAMP)",message,conv)
        mvc.post("/api/v1/admin/jobs/$message/retry") { header("Authorization","Bearer $access");header("Idempotency-Key",UUID.randomUUID()) }.andExpect { status { isForbidden() } }
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM job_execution WHERE job_id=?",Int::class.java,message))
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE target_id=? AND result='FAILURE'",Int::class.java,message))
        assertEquals("FAILED",jdbc.queryForObject("SELECT status FROM report_job WHERE id=?",String::class.java,report))
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM outbox_event WHERE subject=?",Int::class.java,student.toString()))
    }
    @Test fun `missions proxy supports every declared method body and validated admin headers`() {
        val (admin,access)=token("CONTENT");val id=UUID.randomUUID();val payload="{\"version\":3,\"rubricVersion\":2}"
        val requestsToSend=listOf("GET" to "", "POST" to "", "GET" to "/$id", "PATCH" to "/$id", "PUT" to "/$id/rubric", "GET" to "/$id/preview", "POST" to "/$id/review-request", "POST" to "/$id/review", "POST" to "/$id/publish", "POST" to "/$id/unpublish")
        missionBody="""{"missionId":"$id","currentVersion":2,"currentRubricVersion":3}"""
        for((method,suffix) in requestsToSend) {
            mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request(org.springframework.http.HttpMethod.valueOf(method),"/api/v1/admin/missions$suffix")
                .header("Authorization","Bearer $access").header("X-User-Role","SYSTEM").header("X-Student-Scope",UUID.randomUUID()).contentType(MediaType.APPLICATION_JSON).content(if(method=="GET") "" else payload))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk)
            val received=requests.last();assertEquals(method,received.method);assertEquals("/internal/admin/missions$suffix",received.path)
            assertEquals(admin.toString(),received.user);assertEquals("ADMIN",received.role);assertNull(received.scope);assertEquals("test-token",received.token)
            if(method!="GET") assertEquals(payload,received.body)
        }
        missionStatus=422;missionBody="{\"code\":\"MISSION_PUBLISH_INCOMPLETE\",\"detail\":\"student secret token\",\"missingFields\":[\"rubric\"]}"
        val error=mvc.post("/api/v1/admin/missions/$id/publish") { header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content=payload }.andExpect { status { isUnprocessableEntity() };jsonPath("$.code") { value("MISSION_PUBLISH_INCOMPLETE") } }.andReturn().response.contentAsString
        assertFalse(error.contains("secret"));missionStatus=404;missionBody="""{"status":404,"code":"NOT_FOUND","detail":"secret"}"""
        mvc.get("/api/v1/admin/missions") { header("Authorization","Bearer $access") }.andExpect { status { isNotFound() };jsonPath("$.code") { value("NOT_FOUND") } }
    }
    @Test fun `overview rejects missing duplicate negative and unavailable mission counts`() {
        val (_,access)=token()
        for(body in listOf("{}", """{"counts":[]} """, MISSIONS.replace("REVIEW_REQUIRED","DRAFT"), MISSIONS.replace("12","-1"))) {
            missionBody=body
            mvc.get("/api/v1/admin/overview?from=2026-01-01&to=2026-01-03") { header("Authorization","Bearer $access") }
                .andExpect { status { isServiceUnavailable() };jsonPath("$.code") { value("LEARNING_INVALID_RESPONSE") } }
        }
        missionStatus=503
        mvc.get("/api/v1/admin/overview?from=2026-01-01&to=2026-01-03") { header("Authorization","Bearer $access") }
            .andExpect { status { isServiceUnavailable() } }
    }
    @Test fun `mission audit uses verified actor returned versions and no request or error text`() {
        val (admin,access)=token("CONTENT");val id=UUID.randomUUID()
        missionBody="""{"missionId":"$id","currentVersion":4,"currentRubricVersion":2}"""
        val result=mvc.post("/api/v1/admin/missions") {
            header("Authorization","Bearer $access");header("X-User-Id",UUID.randomUUID());contentType=MediaType.APPLICATION_JSON;content="""{"question":"private secret"}"""
        }.andExpect { status { isOk() } }.andReturn().response
        val operation=UUID.fromString(result.getHeader("X-Admin-Operation-Id"))
        val rows=jdbc.queryForList("SELECT * FROM audit_log WHERE actor_user_id=? AND target_type='MISSION' ORDER BY created_at",admin)
        assertEquals(2,rows.size);assertEquals(operation,rows[0]["id"]);assertEquals("MISSION_CREATE_REQUESTED",rows[0]["action"])
        assertEquals("MISSION_CREATE_SUCCEEDED",rows[1]["action"]);assertEquals(id,rows[1]["target_id"])
        val detail=json.readTree(rows[1]["detail"].toString())
        assertEquals(4,detail.path("currentVersion").asInt());assertEquals(2,detail.path("currentRubricVersion").asInt())
        assertEquals(operation.toString(),detail.path("operationId").asText());assertFalse(rows.toString().contains("secret"))
        assertEquals(admin.toString(),requests.last().user)
        missionStatus=404;missionBody="""{"status":404,"code":"NOT_FOUND","detail":"secret"}"""
        mvc.post("/api/v1/admin/missions/$id/publish") { header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}" }
            .andExpect { status { isNotFound() } }
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='MISSION_PUBLISH_REJECTED' AND result='FAILURE'",Int::class.java,admin))
    }
    @Test fun `uncertain provider responses stay explicit and are never retried`() {
        val (admin,access)=token("CONTENT");val id=UUID.randomUUID()
        for(body in listOf("not json","{}","""{"missionId":"${UUID.randomUUID()}","currentVersion":1,"currentRubricVersion":null}""")) {
            requests.clear();missionBody=body
            mvc.post("/api/v1/admin/missions/$id/publish") { header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}" }
                .andExpect { status { isServiceUnavailable() };jsonPath("$.code") { value("LEARNING_INVALID_RESPONSE") } }
            assertEquals(1,requests.size)
        }
        missionStatus=500;missionBody="""{"code":"INTERNAL_ERROR","detail":"secret"}"""
        mvc.post("/api/v1/admin/missions/$id/publish") { header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}" }
            .andExpect { status { isInternalServerError() } }
        assertEquals(4,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='MISSION_PUBLISH_UNKNOWN'",Int::class.java,admin))
    }
    @Test fun `audit failures stop dispatch or preserve committed intent after provider success`() {
        val (admin,access)=token("CONTENT");val id=UUID.randomUUID()
        missionBody="""{"missionId":"$id","currentVersion":1,"currentRubricVersion":null}"""
        var failAction="MISSION_CREATE_REQUESTED"
        doAnswer { invocation ->
            if(invocation.getArgument<String>(2)==failAction) throw org.springframework.dao.DataAccessResourceFailureException("secret")
            invocation.callRealMethod()
        }.`when`(missionAudits).insert(org.mockito.ArgumentMatchers.any(UUID::class.java) ?: UUID(0,0),org.mockito.ArgumentMatchers.eq(admin) ?: admin,
            org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.nullable(UUID::class.java),
            org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.anyMap<String,Any?>() ?: emptyMap())
        fun request()=mvc.post("/api/v1/admin/missions") { header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}" }
            .andExpect { status { isServiceUnavailable() };jsonPath("$.code") { value("MISSION_AUDIT_UNAVAILABLE") } }
        request();assertTrue(requests.isEmpty())
        failAction="MISSION_CREATE_SUCCEEDED"
        request();assertEquals(1,requests.size)
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='MISSION_CREATE_REQUESTED'",Int::class.java,admin))
        assertEquals(0,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='MISSION_CREATE_SUCCEEDED'",Int::class.java,admin))
    }
    @Test fun `transport timeout records unknown without a second call`() {
        val (admin,access)=token("CONTENT");val id=UUID.randomUUID()
        doThrow(com.sagomungchi.core._common.exception.BusinessException(org.springframework.http.HttpStatus.GATEWAY_TIMEOUT,"LEARNING_TIMEOUT","timeout"))
            .`when`(learningClient).exchange("POST","/admin/missions/$id/publish",null,"{}".toByteArray(),null,null)
        mvc.post("/api/v1/admin/missions/$id/publish") { header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}" }
            .andExpect { status { isGatewayTimeout() };jsonPath("$.code") { value("LEARNING_TIMEOUT") } }
        verify(learningClient,times(1)).exchange("POST","/admin/missions/$id/publish",null,"{}".toByteArray(),null,null)
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='MISSION_PUBLISH_UNKNOWN'",Int::class.java,admin))
    }
    @Test fun `mission not found is public only for matching problem details and hides supplier fields`() {
        val (_,access)=token("CONTENT");val id=UUID.randomUUID()
        missionStatus=404;missionContentType="Application/Problem+Json; charset=UTF-8"
        missionBody="""{"status":404,"code":"NOT_FOUND","title":"private supplier title","detail":"private student secret","instance":"/internal/private","traceId":"supplier-secret","studentId":"secret"}"""
        val paths=listOf("GET" to "/$id", "PATCH" to "/$id", "PUT" to "/$id/rubric", "GET" to "/$id/preview",
            "POST" to "/$id/review-request", "POST" to "/$id/review", "POST" to "/$id/publish", "POST" to "/$id/unpublish")
        for((method,suffix) in paths) {
            val result=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request(org.springframework.http.HttpMethod.valueOf(method),"/api/v1/admin/missions$suffix")
                .header("Authorization","Bearer $access").contentType(MediaType.APPLICATION_JSON).content(if(method=="GET") "" else "{}"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isNotFound).andReturn().response
            val problem=json.readTree(result.contentAsString)
            assertEquals("NOT_FOUND",problem["code"].asText());assertEquals(404,problem["status"].asInt())
            assertEquals("미션을 찾을 수 없습니다.",problem["title"].asText())
            assertFalse(result.contentAsString.contains("secret"));assertFalse(result.contentAsString.contains("private"))
            assertEquals("ADMIN",requests.last().role);assertNull(requests.last().scope)
        }
    }
    @Test fun `mission unsupported or ambiguous not found stays unavailable`() {
        val (_,access)=token("CONTENT");val path="/api/v1/admin/missions/${UUID.randomUUID()}"
        missionStatus=404
        for(body in listOf("not-json","[]","{}","null",
            """{"status":"404","code":"NOT_FOUND"}""", """{"status":404.0,"code":"NOT_FOUND"}""",
            """{"status":403,"code":"NOT_FOUND"}""", """{"status":18446744073709552020,"code":"NOT_FOUND"}""",
            """{"status":404,"code":"PRIVATE_SECRET"}""", """{"status":404,"code":404}""")) {
            missionBody=body
            mvc.get(path) { header("Authorization","Bearer $access") }.andExpect { status { isServiceUnavailable() };jsonPath("$.code") { value("ADMIN_MISSIONS_UNAVAILABLE") } }
        }
        missionBody="""{"status":404,"code":"NOT_FOUND"}"""
        for(type in listOf("application/json","text/html","application/problem+jsonx","")) {
            missionContentType=type
            mvc.get(path) { header("Authorization","Bearer $access") }.andExpect { status { isServiceUnavailable() };jsonPath("$.code") { value("ADMIN_MISSIONS_UNAVAILABLE") } }
        }
        for(status in listOf(405,501)) {
            missionStatus=status;missionBody="not-json"
            mvc.get(path) { header("Authorization","Bearer $access") }.andExpect { status { isServiceUnavailable() };jsonPath("$.code") { value("ADMIN_MISSIONS_UNAVAILABLE") } }
        }
    }
    @Test fun `mission conflict and incomplete publish keep codes and sanitize missing fields`() {
        val (_,access)=token("CONTENT");val path="/api/v1/admin/missions/${UUID.randomUUID()}/publish"
        for((status,code) in listOf(409 to "MISSION_VERSION_CONFLICT",409 to "CONFLICT",422 to "MISSION_PUBLISH_INCOMPLETE")) {
            missionStatus=status;missionBody="""{"status":$status,"code":"$code","title":"student secret","detail":"private","missingFields":["rubric","rubric.elements",42,"student secret","<script>"]}"""
            val response=mvc.post(path) { header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}" }.andReturn().response
            assertEquals(status,response.status);val problem=json.readTree(response.contentAsString)
            assertEquals(code,problem["code"].asText());assertEquals(listOf("rubric","rubric.elements"),problem["missingFields"].map { it.asText() })
            assertFalse(response.contentAsString.contains("secret"));assertFalse(response.contentAsString.contains("private"));assertFalse(response.contentAsString.contains("script"))
        }
    }
    @Test fun `ambiguous mission write rejection stays unknown while validated not found is rejected`() {
        val (admin,access)=token("CONTENT");val id=UUID.randomUUID()
        for(status in listOf(404,405,501)) {
            missionStatus=status;missionContentType="application/problem+json"
            missionBody="""{"status":$status,"code":"PRIVATE_SECRET","detail":"private secret"}"""
            val response=mvc.post("/api/v1/admin/missions/$id/publish") {
                header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}"
            }.andExpect { status { isServiceUnavailable() };jsonPath("$.code") { value("ADMIN_MISSIONS_UNAVAILABLE") } }.andReturn().response
            assertFalse(response.contentAsString.contains("private secret"))
        }
        assertEquals(3,requests.size)
        assertEquals(3,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='MISSION_PUBLISH_UNKNOWN'",Int::class.java,admin))
        missionStatus=404;missionBody="""{"status":404,"code":"NOT_FOUND","detail":"private secret"}"""
        val response=mvc.post("/api/v1/admin/missions/$id/publish") {
            header("Authorization","Bearer $access");contentType=MediaType.APPLICATION_JSON;content="{}"
        }.andExpect { status { isNotFound() };jsonPath("$.title") { value("미션을 찾을 수 없습니다.") } }.andReturn().response
        assertNotNull(response.getHeader("X-Admin-Operation-Id"))
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='MISSION_PUBLISH_REJECTED'",Int::class.java,admin))
        assertEquals(4,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='MISSION_PUBLISH_REQUESTED'",Int::class.java,admin))
    }
    private fun draftCall(method: String,path: String,access: String,body: String?=null)=mvc.perform(
        org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request(org.springframework.http.HttpMethod.valueOf(method),"/api/v1/admin$path")
            .header("Authorization","Bearer $access").contentType(MediaType.APPLICATION_JSON).content(body ?: "")).andReturn().response
    @Test fun `mission draft proxy forwards every route with CONTENT and verified admin headers only`() {
        val (admin,access)=token("CONTENT");val draft=UUID.randomUUID();val mission=UUID.randomUUID()
        val routes=listOf(
            Triple("GET","/achievement-standards?gradeBand=초3~4&q=6국&subject=국어","/internal/admin/achievement-standards"),
            Triple("POST","/mission-drafts","/internal/admin/mission-drafts"),
            Triple("GET","/mission-drafts?status=READY","/internal/admin/mission-drafts"),
            Triple("GET","/mission-drafts/$draft","/internal/admin/mission-drafts/$draft"),
            Triple("POST","/mission-drafts/$draft/adopt","/internal/admin/mission-drafts/$draft/adopt"),
            Triple("POST","/mission-drafts/$draft/discard","/internal/admin/mission-drafts/$draft/discard"))
        for((method,path,internal) in routes) {
            missionStatus=if(path.endsWith("/adopt")) 201 else if(method=="POST" && path=="/mission-drafts") 202 else 200
            missionBody=if(path.endsWith("/adopt")) """{"missionId":"$mission","currentVersion":1,"currentRubricVersion":1}""" else """{"draftId":"$draft","status":"GENERATING","items":[]}"""
            val payload="""{"standardCodes":["4국01-01"],"thinkingType":"ANALYZE"}"""
            val response=draftCall(method,path,access,if(method=="GET") null else payload)
            assertEquals(missionStatus,response.status,path)
            val received=requests.last();assertEquals(method,received.method);assertEquals(internal,received.path)
            assertEquals(admin.toString(),received.user);assertEquals("ADMIN",received.role);assertNull(received.scope)
            if(method=="POST") { assertEquals(payload,received.body);assertNotNull(response.getHeader("X-Admin-Operation-Id")) }
        }
        val (_,ops)=token("SERVICE_OPS");requests.clear()
        for((method,path,_) in routes) assertEquals(403,draftCall(method,path,ops,if(method=="GET") null else "{}").status,path)
        assertTrue(requests.isEmpty())
        for(path in listOf("/mission-drafts?status=PRIVATE","/mission-drafts?size=101","/achievement-standards?page=-1","/achievement-standards?q=${"가".repeat(101)}"))
            assertEquals(400,draftCall("GET",path,access).status,path)
        assertEquals(400,draftCall("POST","/mission-drafts",access,"[]").status)
        assertTrue(requests.isEmpty())
    }
    @Test fun `mission draft request adopt discard audit the draft and adopted mission`() {
        val (admin,access)=token("CONTENT");val draft=UUID.randomUUID();val mission=UUID.randomUUID()
        missionStatus=202;missionBody="""{"draftId":"$draft","status":"GENERATING","input":{"note":"private secret"}}"""
        val requested=draftCall("POST","/mission-drafts",access,"""{"standardCodes":["secret"]}""")
        assertEquals(202,requested.status);assertTrue(requested.contentAsString.contains("GENERATING"))
        missionStatus=201;missionBody="""{"missionId":"$mission","currentVersion":1,"currentRubricVersion":1,"source":"LLM_DRAFT"}"""
        assertEquals(201,draftCall("POST","/mission-drafts/$draft/adopt",access,"{}").status)
        missionStatus=409;missionBody="""{"status":409,"code":"CONFLICT","detail":"private secret"}"""
        val conflict=draftCall("POST","/mission-drafts/$draft/discard",access,"{}")
        assertEquals(409,conflict.status);assertEquals("CONFLICT",json.readTree(conflict.contentAsString)["code"].asText());assertFalse(conflict.contentAsString.contains("secret"))
        val rows=jdbc.queryForList("SELECT action,target_type,target_id,result,detail::text AS detail FROM audit_log WHERE actor_user_id=? ORDER BY created_at,action",admin)
        fun row(action: String)=rows.single { it["action"]==action }
        assertEquals(listOf(null,"MISSION_DRAFT"),listOf(row("MISSION_DRAFT_REQUEST_REQUESTED")["target_id"],row("MISSION_DRAFT_REQUEST_REQUESTED")["target_type"]))
        assertEquals(listOf(draft,"MISSION_DRAFT","SUCCESS"),listOf(row("MISSION_DRAFT_REQUEST_SUCCEEDED")["target_id"],row("MISSION_DRAFT_REQUEST_SUCCEEDED")["target_type"],row("MISSION_DRAFT_REQUEST_SUCCEEDED")["result"]))
        assertEquals(listOf(draft,"MISSION_DRAFT"),listOf(row("MISSION_DRAFT_ADOPT_REQUESTED")["target_id"],row("MISSION_DRAFT_ADOPT_REQUESTED")["target_type"]))
        val adopted=row("MISSION_DRAFT_ADOPT_SUCCEEDED")
        assertEquals(listOf(mission,"MISSION","SUCCESS"),listOf(adopted["target_id"],adopted["target_type"],adopted["result"]))
        val detail=json.readTree(adopted["detail"].toString())
        assertEquals(draft.toString(),detail["draftId"].asText());assertEquals(1,detail["currentVersion"].asInt());assertEquals(201,detail["httpStatus"].asInt())
        assertEquals(listOf(draft,"MISSION_DRAFT","FAILURE"),listOf(row("MISSION_DRAFT_DISCARD_REJECTED")["target_id"],row("MISSION_DRAFT_DISCARD_REJECTED")["target_type"],row("MISSION_DRAFT_DISCARD_REJECTED")["result"]))
        assertEquals(6,rows.size);assertFalse(rows.toString().contains("secret"))
    }
    @Test fun `mission draft results that do not name the draft or mission stay unknown and are not retried`() {
        val (admin,access)=token("CONTENT");val draft=UUID.randomUUID()
        for((path,body) in listOf("/mission-drafts/$draft/discard" to """{"draftId":"${UUID.randomUUID()}","status":"DISCARDED"}""",
            "/mission-drafts" to """{"status":"GENERATING"}""", "/mission-drafts/$draft/adopt" to """{"draftId":"$draft"}""")) {
            requests.clear();missionStatus=200;missionBody=body
            val response=draftCall("POST",path,access,"{}")
            assertEquals(503,response.status,path);assertEquals("LEARNING_INVALID_RESPONSE",json.readTree(response.contentAsString)["code"].asText())
            assertEquals(1,requests.size)
        }
        assertEquals(3,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action LIKE 'MISSION_DRAFT_%_UNKNOWN'",Int::class.java,admin))
    }
    @Test fun `mission draft errors keep learning codes and hide supplier text`() {
        val (_,access)=token("CONTENT");val draft=UUID.randomUUID()
        missionStatus=404;missionBody="""{"status":404,"code":"NOT_FOUND","title":"private","detail":"student secret"}"""
        val missing=draftCall("GET","/mission-drafts/$draft",access)
        assertEquals(404,missing.status);assertEquals("미션 초안을 찾을 수 없습니다.",json.readTree(missing.contentAsString)["title"].asText())
        assertFalse(missing.contentAsString.contains("secret"))
        missionStatus=400;missionBody="""{"status":400,"code":"VALIDATION_FAILED","detail":"student secret"}"""
        val invalid=draftCall("POST","/mission-drafts",access,"{}")
        assertEquals(400,invalid.status);assertEquals("VALIDATION_FAILED",json.readTree(invalid.contentAsString)["code"].asText());assertFalse(invalid.contentAsString.contains("secret"))
        missionStatus=405;missionBody="not-json"
        val unsupported=draftCall("GET","/achievement-standards",access)
        assertEquals(503,unsupported.status);assertEquals("ADMIN_MISSIONS_UNAVAILABLE",json.readTree(unsupported.contentAsString)["code"].asText())
    }
    @Test fun `home workload returns permission scoped counts matching the filtered job list`() {
        val (actor, ops) = token("SERVICE_OPS")
        notification(actor)
        val range = "from=2026-01-01&to=2026-01-03"
        fun counts(access: String): com.fasterxml.jackson.databind.JsonNode {
            val response = draftCall("GET", "/overview/workload?$range", access)
            assertEquals(200, response.status)
            return json.readTree(response.contentAsByteArray)
        }
        val operations = counts(ops)
        assertEquals(setOf("failedJobs","pendingInquiries","receivedReports"), operations.fieldNames().asSequence().toSet())
        val listed = draftCall("GET","/jobs?$range&status=FAILED",ops)
        assertEquals(200, listed.status)
        assertTrue(operations["failedJobs"].asLong() > 0)
        assertEquals(json.readTree(listed.contentAsByteArray)["totalElements"].asLong(), operations["failedJobs"].asLong())
        for ((field,table) in listOf("pendingInquiries" to "inquiry", "receivedReports" to "error_report")) {
            assertEquals(jdbc.queryForObject("SELECT count(*) FROM $table WHERE status='RECEIVED'", Long::class.java), operations[field].asLong())
        }
        val refunds = counts(token("PAYMENT_VIEW").second)
        assertEquals(setOf("pendingRefunds"), refunds.fieldNames().asSequence().toSet())
        assertEquals(jdbc.queryForObject("SELECT count(*) FROM refund_request WHERE status='REQUESTED'",Long::class.java), refunds["pendingRefunds"].asLong())
        assertEquals(0,counts(token("CONTENT").second).size())
    }

    @Test fun `scene and week writes forward admin identity and reject stale changes without exposing notes`() {
        val (admin, content) = token("CONTENT")
        val draft = UUID.randomUUID()
        val version = UUID.randomUUID()
        val scenePath = "/theme-drafts/$draft/scenes/MON/versions"
        val planner = "/weekly-themes/planner"
        val scene = """{"rootDraftId":"$draft","scene":"MON","versions":[],"selectedVersionId":"$version","editable":true}"""
        val routes = listOf(
            Triple("GET", scenePath, null),
            Triple("PUT", "$scenePath/selection", """{"versionId":"$version","expectedVersionId":null,"expectedVersionCount":1}"""),
            Triple("PATCH", "$scenePath/$version", """{"starred":true,"note":"private memo"}"""),
            Triple("GET", "$planner?grade=G4&weekStart=2026-11-23", null),
            Triple("PUT", planner, """{"draftId":"$draft","grade":"G4","targetWeek":"2026-11-23","expectedWeek":null,"expectedTargetDraftId":null}"""))
        for ((method,path,body) in routes) {
            missionBody = if (path.startsWith(planner)) """{"draftId":"$draft","grade":"G4"}""" else scene
            val response = draftCall(method,path,content,body)
            assertEquals(200,response.status,path)
            val forwarded = requests.last()
            assertEquals("/internal/admin"+path.substringBefore('?'),forwarded.path)
            assertEquals(method,forwarded.method)
            assertEquals(admin.toString(),forwarded.user)
            assertNull(forwarded.scope)
            if (path.contains('?')) assertEquals(path.substringAfter('?'),forwarded.query)
            if (body!=null) {
                assertEquals(body,forwarded.body)
                assertNotNull(response.getHeader("X-Admin-Operation-Id"))
            }
        }
        val audit=jdbc.queryForList("SELECT action, detail::text AS detail FROM audit_log WHERE actor_user_id=?",admin)
        assertTrue(audit.any { it["action"]=="THEME_SCENE_ANNOTATE_SUCCEEDED" })
        assertTrue(audit.any { it["action"]=="THEME_DRAFT_PLAN_SUCCEEDED" })
        assertFalse(audit.any { it["detail"].toString().contains("private memo") })
        missionStatus=409
        missionBody="""{"code":"CONFLICT","status":409,"detail":"private memo"}"""
        val conflict=draftCall("PUT","$scenePath/selection",content,routes[1].third)
        assertEquals(409,conflict.status)
        assertFalse(conflict.contentAsString.contains("private memo"))
        for (code in listOf("WEEK_LOCKED","PLAN_CONFLICT")) {
            missionBody="""{"code":"$code","status":409,"detail":"private memo"}"""
            val rejected=draftCall("PUT",planner,content,routes.last().third)
            assertEquals(409,rejected.status)
            assertEquals(code,json.readTree(rejected.contentAsByteArray)["code"].asText())
            assertFalse(rejected.contentAsString.contains("private memo"))
        }
        val ops=token("SERVICE_OPS").second
        requests.clear()
        for ((method,path,body) in routes) assertEquals(403,draftCall(method,path,ops,body).status)
        assertEquals(400,draftCall("GET","$planner?grade=G4&weekStart=2026-11-24",content).status)
        assertTrue(requests.isEmpty())
    }

    @Test fun `weekly theme proxy forwards every route with CONTENT and audits changes by theme`() {
        val (admin,access)=token("CONTENT");val theme=UUID.randomUUID()
        val routes=listOf(
            Triple("GET","/weekly-themes?grade=G3&weekStart=2026-11-09&status=DRAFT","/internal/admin/weekly-themes"),
            Triple("POST","/weekly-themes","/internal/admin/weekly-themes"),
            Triple("GET","/weekly-themes/$theme","/internal/admin/weekly-themes/$theme"),
            Triple("PUT","/weekly-themes/$theme","/internal/admin/weekly-themes/$theme"),
            Triple("POST","/weekly-themes/$theme/review-request","/internal/admin/weekly-themes/$theme/review-request"),
            Triple("POST","/weekly-themes/$theme/publish","/internal/admin/weekly-themes/$theme/publish"),
            Triple("POST","/weekly-themes/$theme/unpublish","/internal/admin/weekly-themes/$theme/unpublish"))
        val payload="""{"grade":"G3","weekStart":"2026-11-09","title":"합성 테마","intro":"도입","days":[]}"""
        for((method,path,internal) in routes) {
            missionStatus=if(method=="POST" && path=="/weekly-themes") 201 else 200
            missionBody="""{"themeId":"$theme","status":"DRAFT","items":[]}"""
            val response=draftCall(method,path,access,if(method=="GET") null else payload)
            assertEquals(missionStatus,response.status,path)
            val received=requests.last();assertEquals(method,received.method);assertEquals(internal,received.path)
            assertEquals(admin.toString(),received.user);assertEquals("ADMIN",received.role);assertNull(received.scope)
            if(method!="GET") { assertEquals(payload,received.body);assertNotNull(response.getHeader("X-Admin-Operation-Id")) }
        }
        val rows=jdbc.queryForList("SELECT action,target_type,target_id,result FROM audit_log WHERE actor_user_id=? AND action LIKE 'WEEKLY_THEME_%'",admin)
        assertEquals(10,rows.size);assertTrue(rows.all { it["target_type"]=="WEEKLY_THEME" })
        for(action in listOf("CREATE","UPDATE","REVIEW_REQUEST","PUBLISH","UNPUBLISH"))
            assertEquals(listOf(theme,"SUCCESS"),rows.single { it["action"]=="WEEKLY_THEME_${action}_SUCCEEDED" }.let { listOf(it["target_id"],it["result"]) },action)
        val (_,ops)=token("SERVICE_OPS");requests.clear()
        for((method,path,_) in routes) assertEquals(403,draftCall(method,path,ops,if(method=="GET") null else "{}").status,path)
        for(path in listOf("/weekly-themes?grade=G3_4","/weekly-themes?weekStart=2026-11-10","/weekly-themes?status=PRIVATE","/weekly-themes?size=101"))
            assertEquals(400,draftCall("GET",path,access).status,path)
        assertEquals(400,draftCall("POST","/weekly-themes",access,"[]").status)
        assertTrue(requests.isEmpty())
    }
    @Test fun `adopted theme schedule rejection is exposed through the update route`() {
        val (_, access) = token("CONTENT")
        missionStatus = 409
        missionBody = """{"status":409,"code":"THEME_SCHEDULE_LOCKED","detail":"private memo"}"""
        val response = draftCall("PUT", "/weekly-themes/${UUID.randomUUID()}", access, """{"weekStart":"2026-11-30"}""")
        assertEquals(409, response.status)
        val problem = json.readTree(response.contentAsByteArray)
        assertEquals("THEME_SCHEDULE_LOCKED", problem["code"].asText())
        assertEquals("채택한 테마의 학년과 적용 주는 변경할 수 없습니다.", problem["title"].asText())
        assertFalse(response.contentAsString.contains("private memo"))
    }

    @Test fun `weekly theme publish check failure keeps the learning code and hides supplier text`() {
        val (admin,access)=token("CONTENT");val theme=UUID.randomUUID()
        missionStatus=422;missionBody="""{"status":422,"code":"WEEKLY_THEME_PUBLISH_INCOMPLETE","detail":"student secret","errors":[{"code":"DAYS_INCOMPLETE","message":"secret"},{"code":"secret","message":"secret"}]}"""
        val failed=draftCall("POST","/weekly-themes/$theme/publish",access,"{}")
        assertEquals(422,failed.status);assertEquals("WEEKLY_THEME_PUBLISH_INCOMPLETE",json.readTree(failed.contentAsString)["code"].asText())
        val errors=json.readTree(failed.contentAsByteArray)["errors"]
        assertEquals(1,errors.size())
        assertEquals("DAYS_INCOMPLETE",errors[0]["code"].asText())
        assertFalse(failed.contentAsString.contains("secret"))
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action='WEEKLY_THEME_PUBLISH_REJECTED'",Int::class.java,admin))
        missionStatus=404;missionBody="""{"status":404,"code":"NOT_FOUND","detail":"secret"}"""
        val missing=draftCall("GET","/weekly-themes/$theme",access)
        assertEquals(404,missing.status);assertEquals("주간 테마를 찾을 수 없습니다.",json.readTree(missing.contentAsString)["title"].asText())
        missionStatus=200;missionBody="""{"themeId":"${UUID.randomUUID()}","status":"PUBLISHED"}"""
        val mismatch=draftCall("POST","/weekly-themes/$theme/publish",access,"{}")
        assertEquals(503,mismatch.status);assertEquals("LEARNING_INVALID_RESPONSE",json.readTree(mismatch.contentAsString)["code"].asText())
    }
    @Test fun `theme draft proxy forwards every route with CONTENT and verified admin headers only`() {
        val (admin,access)=token("CONTENT");val draft=UUID.randomUUID();val theme=UUID.randomUUID()
        val routes=listOf(
            Triple("POST","/theme-drafts","/internal/admin/theme-drafts"),
            Triple("GET","/theme-drafts?status=READY&source=AUTO","/internal/admin/theme-drafts"),
            Triple("GET","/theme-drafts/review-list?stage=pair&week=2026-11-23&grade=G4&page=1&size=10","/internal/admin/theme-drafts/review-list"),
            Triple("GET","/theme-drafts/$draft","/internal/admin/theme-drafts/$draft"),
            Triple("POST","/theme-drafts/$draft/adopt","/internal/admin/theme-drafts/$draft/adopt"),
            Triple("POST","/theme-drafts/$draft/discard","/internal/admin/theme-drafts/$draft/discard"),
            Triple("POST","/theme-drafts/$draft/regenerate","/internal/admin/theme-drafts/$draft/regenerate"))
        val payload="""{"grade":"G4","weekStart":"2026-11-16","topic":"합성 주제"}"""
        for((method,path,internal) in routes) {
            missionStatus=when { path.endsWith("/adopt") -> 201; method=="POST" && (path=="/theme-drafts" || path.endsWith("/regenerate")) -> 202; else -> 200 }
            missionBody=if(path.endsWith("/adopt")) """{"themeId":"$theme","status":"DRAFT"}""" else """{"draftId":"$draft","status":"GENERATING","items":[]}"""
            val response=draftCall(method,path,access,if(method=="GET") null else payload)
            assertEquals(missionStatus,response.status,path)
            val received=requests.last();assertEquals(method,received.method);assertEquals(internal,received.path)
            if (internal.endsWith("/review-list")) {
                assertEquals(setOf("stage=pair", "week=2026-11-23", "grade=G4", "page=1", "size=10"), received.query?.split("&")?.toSet())
            }
            assertEquals(admin.toString(),received.user);assertEquals("ADMIN",received.role);assertNull(received.scope)
            if(method=="POST") { assertEquals(payload,received.body);assertNotNull(response.getHeader("X-Admin-Operation-Id")) }
        }
        val (_,ops)=token("SERVICE_OPS");requests.clear()
        for((method,path,_) in routes) assertEquals(403,draftCall(method,path,ops,if(method=="GET") null else "{}").status,path)
        assertTrue(requests.isEmpty())
        for(path in listOf("/theme-drafts?status=PRIVATE","/theme-drafts?source=MANUAL","/theme-drafts?size=101","/theme-drafts?page=-1",
            "/theme-drafts/review-list?stage=unknown", "/theme-drafts/review-list?week=2026-11-24"))
            assertEquals(400,draftCall("GET",path,access).status,path)
        assertEquals(400,draftCall("POST","/theme-drafts",access,"[]").status)
        assertTrue(requests.isEmpty())
    }
    @Test fun `theme draft request regenerate adopt discard audit the draft and adopted theme`() {
        val (admin,access)=token("CONTENT");val draft=UUID.randomUUID();val renewed=UUID.randomUUID();val theme=UUID.randomUUID()
        missionStatus=202;missionBody="""{"draftId":"$draft","status":"GENERATING","request":{"note":"private secret"}}"""
        val requested=draftCall("POST","/theme-drafts",access,"""{"grade":"G5"}""")
        assertEquals(202,requested.status);assertTrue(requested.contentAsString.contains("GENERATING"))
        // 다시 생성은 learning이 새 초안을 만들어도 응답 draftId를 대상으로 남긴다
        missionBody="""{"draftId":"$renewed","status":"GENERATING"}"""
        assertEquals(202,draftCall("POST","/theme-drafts/$draft/regenerate",access,"{}").status)
        missionStatus=201;missionBody="""{"themeId":"$theme","status":"DRAFT","missionIds":["${UUID.randomUUID()}"]}"""
        assertEquals(201,draftCall("POST","/theme-drafts/$draft/adopt",access,"{}").status)
        missionStatus=409;missionBody="""{"status":409,"code":"CONFLICT","detail":"private secret"}"""
        val conflict=draftCall("POST","/theme-drafts/$draft/discard",access,"{}")
        assertEquals(409,conflict.status);assertEquals("CONFLICT",json.readTree(conflict.contentAsString)["code"].asText());assertFalse(conflict.contentAsString.contains("secret"))
        val rows=jdbc.queryForList("SELECT action,target_type,target_id,result,detail::text AS detail FROM audit_log WHERE actor_user_id=? ORDER BY created_at,action",admin)
        fun row(action: String)=rows.single { it["action"]==action }
        assertEquals(listOf(null,"THEME_DRAFT"),listOf(row("THEME_DRAFT_REQUEST_REQUESTED")["target_id"],row("THEME_DRAFT_REQUEST_REQUESTED")["target_type"]))
        assertEquals(listOf(draft,"THEME_DRAFT","SUCCESS"),row("THEME_DRAFT_REQUEST_SUCCEEDED").let { listOf(it["target_id"],it["target_type"],it["result"]) })
        assertEquals(listOf(renewed,"THEME_DRAFT","SUCCESS"),row("THEME_DRAFT_REGENERATE_SUCCEEDED").let { listOf(it["target_id"],it["target_type"],it["result"]) })
        assertEquals(listOf(draft,"THEME_DRAFT"),listOf(row("THEME_DRAFT_ADOPT_REQUESTED")["target_id"],row("THEME_DRAFT_ADOPT_REQUESTED")["target_type"]))
        val adopted=row("THEME_DRAFT_ADOPT_SUCCEEDED")
        assertEquals(listOf(theme,"WEEKLY_THEME","SUCCESS"),listOf(adopted["target_id"],adopted["target_type"],adopted["result"]))
        val detail=json.readTree(adopted["detail"].toString())
        assertEquals(draft.toString(),detail["draftId"].asText());assertEquals(201,detail["httpStatus"].asInt())
        assertEquals(listOf(draft,"THEME_DRAFT","FAILURE"),row("THEME_DRAFT_DISCARD_REJECTED").let { listOf(it["target_id"],it["target_type"],it["result"]) })
        assertEquals(8,rows.size);assertFalse(rows.toString().contains("secret"))
    }
    @Test fun `theme draft partial regenerate forwards targets as is and audits targets with the original draft`() {
        val (admin,access)=token("CONTENT");val draft=UUID.randomUUID();val renewed=UUID.randomUUID()
        fun details(action: String)=jdbc.queryForList("SELECT target_id,result,detail::text AS detail FROM audit_log WHERE actor_user_id=? AND action=? ORDER BY created_at",admin,action)
            .map { Triple(it["target_id"],it["result"],json.readTree(it["detail"].toString())) }
        fun keys(node: com.fasterxml.jackson.databind.JsonNode)=node.fieldNames().asSequence().toSet()
        // #537 부분 다시 생성: 본문은 그대로 넘기고 요청·결과 감사 detail에 targets(받은 그대로)와 원래 초안 draftId
        val partial="""{"targets":["IMAGE:MON","MISSION:TUE","IMAGE:MON"]}"""
        missionStatus=202;missionBody="""{"draftId":"$renewed","status":"GENERATING","input":{"regenerate":{"baseDraftId":"$draft","targets":["IMAGE:MON","MISSION:TUE"]}}}"""
        assertEquals(202,draftCall("POST","/theme-drafts/$draft/regenerate",access,partial).status)
        assertEquals(partial,requests.last().body)
        val (requestTarget,_,requested)=details("THEME_DRAFT_REGENERATE_REQUESTED").single()
        assertEquals(draft,requestTarget);assertEquals(setOf("operationId","draftId","targets"),keys(requested))
        assertEquals(draft.toString(),requested["draftId"].asText())
        assertEquals(listOf("IMAGE:MON","MISSION:TUE","IMAGE:MON"),requested["targets"].map { it.asText() })
        val (resultTarget,result,succeeded)=details("THEME_DRAFT_REGENERATE_SUCCEEDED").single()
        assertEquals(listOf(renewed,"SUCCESS"),listOf(resultTarget,result));assertEquals(202,succeeded["httpStatus"].asInt())
        assertEquals(draft.toString(),succeeded["draftId"].asText())
        assertEquals(listOf("IMAGE:MON","MISSION:TUE","IMAGE:MON"),succeeded["targets"].map { it.asText() })
        // learning 409(재료 없는 대상)는 그대로 전달하고 거절 감사에도 targets·draftId
        missionStatus=409;missionBody="""{"status":409,"code":"CONFLICT","detail":"private secret"}"""
        val conflict=draftCall("POST","/theme-drafts/$draft/regenerate",access,"""{"targets":["VIDEO:INTRO"]}""")
        assertEquals(409,conflict.status);assertEquals("CONFLICT",json.readTree(conflict.contentAsString)["code"].asText())
        val (rejectedTarget,rejectedResult,rejected)=details("THEME_DRAFT_REGENERATE_REJECTED").single()
        assertEquals(listOf(draft,"FAILURE"),listOf(rejectedTarget,rejectedResult))
        assertEquals(draft.toString(),rejected["draftId"].asText());assertEquals(listOf("VIDEO:INTRO"),rejected["targets"].map { it.asText() })
        // 응답이 대상을 밝히지 않아 UNKNOWN이어도 targets·draftId
        missionStatus=202;missionBody="""{"status":"GENERATING"}"""
        assertEquals(503,draftCall("POST","/theme-drafts/$draft/regenerate",access,"""{"targets":["IMAGE:FRI"]}""").status)
        val unknown=details("THEME_DRAFT_REGENERATE_UNKNOWN").single().third
        assertEquals(draft.toString(),unknown["draftId"].asText());assertEquals(listOf("IMAGE:FRI"),unknown["targets"].map { it.asText() })
        jdbc.update("DELETE FROM audit_log WHERE actor_user_id=?",admin)
        // {}·targets null·목록 아님·문자열 아닌 값: 본문은 그대로 넘기고 detail은 전체 다시 생성 그대로(draftId·targets 없음)
        for(body in listOf("{}","""{"targets":null}""","""{"targets":"IMAGE:MON"}""","""{"targets":[1]}""")) {
            val invalid=body!="{}" && body!="""{"targets":null}"""
            missionStatus=if(invalid) 400 else 202
            missionBody=if(invalid) """{"status":400,"code":"VALIDATION_FAILED"}""" else """{"draftId":"$renewed","status":"GENERATING"}"""
            assertEquals(missionStatus,draftCall("POST","/theme-drafts/$draft/regenerate",access,body).status,body)
            assertEquals(body,requests.last().body)
            assertEquals(setOf("operationId"),keys(details("THEME_DRAFT_REGENERATE_REQUESTED").single().third),body)
            val finished=details(if(invalid) "THEME_DRAFT_REGENERATE_REJECTED" else "THEME_DRAFT_REGENERATE_SUCCEEDED").single().third
            assertEquals(setOf("operationId","outcome","httpStatus","currentVersion","currentRubricVersion"),keys(finished),body)
            jdbc.update("DELETE FROM audit_log WHERE actor_user_id=?",admin)
        }
    }
    @Test fun `theme draft results that do not name the draft or theme stay unknown and are not retried`() {
        val (admin,access)=token("CONTENT");val draft=UUID.randomUUID()
        for((path,body) in listOf("/theme-drafts/$draft/discard" to """{"draftId":"${UUID.randomUUID()}","status":"DISCARDED"}""",
            "/theme-drafts" to """{"status":"GENERATING"}""", "/theme-drafts/$draft/regenerate" to """{"draftId":"$draft"}""",
            "/theme-drafts/$draft/adopt" to """{"draftId":"$draft","status":"ADOPTED"}""")) {
            requests.clear();missionStatus=200;missionBody=body
            val response=draftCall("POST",path,access,"{}")
            assertEquals(503,response.status,path);assertEquals("LEARNING_INVALID_RESPONSE",json.readTree(response.contentAsString)["code"].asText())
            assertEquals(1,requests.size)
        }
        assertEquals(4,jdbc.queryForObject("SELECT count(*) FROM audit_log WHERE actor_user_id=? AND action LIKE 'THEME_DRAFT_%_UNKNOWN'",Int::class.java,admin))
        missionStatus=404;missionBody="""{"status":404,"code":"NOT_FOUND","detail":"student secret"}"""
        val missing=draftCall("GET","/theme-drafts/$draft",access)
        assertEquals(404,missing.status);assertEquals("테마 초안을 찾을 수 없습니다.",json.readTree(missing.contentAsString)["title"].asText())
        assertFalse(missing.contentAsString.contains("secret"))
    }
    companion object {
        data class Seen(val method: String,val path: String,val body: String,val role: String?,val scope: String?,val token: String?,val user: String?,val query: String?)
        val requests=CopyOnWriteArrayList<Seen>()
        @Volatile var statsStatus=200
        const val STATS="{\"period\":{\"from\":\"2026-01-01\",\"to\":\"2026-01-03\"},\"inclusionRule\":\"P08\",\"attempts\":7,\"completedAttempts\":3,\"students\":2,\"studentName\":\"secret\"}"
        @Volatile var statsBody=STATS
        const val MISSIONS="""{"items":[{"question":"secret"}],"counts":[{"status":"DRAFT","count":12},{"status":"REVIEW_REQUIRED","count":2},{"status":"PUBLISHED","count":3},{"status":"UNPUBLISHED","count":1}]}"""
        @Volatile var missionContentType: String?=null
        @Volatile var missionStatus=200
        @Volatile var missionBody="{}"
        private val server=HttpServer.create(InetSocketAddress("127.0.0.1",0),0).apply {
            createContext("/internal") { e ->
                requests.add(Seen(e.requestMethod,e.requestURI.path,e.requestBody.readBytes().toString(Charsets.UTF_8),e.requestHeaders.getFirst("X-User-Role"),e.requestHeaders.getFirst("X-Student-Scope"),e.requestHeaders.getFirst("X-Internal-Token"),e.requestHeaders.getFirst("X-User-Id"),e.requestURI.rawQuery))
                val stats=e.requestURI.path=="/internal/stats";val status=if(stats) statsStatus else missionStatus
                val body=(if(stats) statsBody else missionBody).toByteArray()
                e.responseHeaders.set("Content-Type",if(!stats && missionContentType!=null) missionContentType!! else if(status>=400) "application/problem+json" else "application/json")
                e.sendResponseHeaders(status,body.size.toLong());e.responseBody.use { it.write(body) };e.close()
            };start()
        }
        @JvmStatic @DynamicPropertySource fun learning(registry: DynamicPropertyRegistry) { registry.add("app.services.learning") { "http://127.0.0.1:${server.address.port}" } }
    }
}
