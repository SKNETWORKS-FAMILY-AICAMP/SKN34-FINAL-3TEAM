"""Public learning proxy contract and implementation boundary checks."""

import re
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


class LearningOpenApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec = yaml.safe_load((ROOT / "contracts/openapi/core-service.yaml").read_text(encoding="utf-8"))
        cls.source = (ROOT / "backend/core-service/src/main/kotlin/com/sagomungchi/core/learning/controller/LearningController.kt").read_text(encoding="utf-8")

    def test_memory_search_proxy_matches_learning_and_requires_nullable_period(self):
        learning = yaml.safe_load((ROOT / "contracts/openapi/learning-service.yaml").read_text(encoding="utf-8"))
        schema = learning["components"]["schemas"]["MemorySearchResult"]
        self.assertEqual(self.spec["components"]["schemas"]["MemorySearchResult"], schema)
        self.assertIn("period", schema["required"])
        period = schema["properties"]["period"]
        self.assertEqual(set(period["type"]), {"object", "null"})
        self.assertEqual(set(period["required"]), {"from", "to"})
        for boundary in ("from", "to"):
            self.assertEqual(period["properties"][boundary]["type"], "string")
            self.assertEqual(period["properties"][boundary]["format"], "date")

    def test_eleven_operations_match_controller_and_keep_feedback_out(self):
        actual = {(method.lower(), path.removeprefix("/api/v1")) for method, path in
                  re.findall(r'@(Get|Post|Put)Mapping\("([^\"]+)"\)', self.source)}
        documented = {(method, path) for path, methods in self.spec["paths"].items()
                      for method, operation in methods.items()
                      if method in {"get", "post", "put"} and "Learning" in operation.get("tags", [])}
        self.assertEqual(len(actual), 12)  # #599 낱말 물어보기 포함
        self.assertEqual(actual, documented)
        self.assertFalse(any("feedback" in path for _, path in documented))

    def test_idempotency_and_draft_headers_are_required(self):
        for path, method, header in [("/attempts/{attemptId}/answers", "post", "Idempotency-Key"),
                                     ("/attempts/{attemptId}/draft", "put", "If-Match")]:
            parameters = self.spec["paths"][path][method]["parameters"]
            self.assertEqual(parameters[0]["name"], header)
            self.assertTrue(parameters[0]["required"])
        responses = self.spec["paths"]["/attempts/{attemptId}/answers"]["post"]["responses"]
        self.assertTrue({"201", "409", "422", "503", "504"}.issubset(responses))

    def test_proxy_does_not_access_learning_database_or_add_retry(self):
        core = ROOT / "backend/core-service/src/main/kotlin/com/sagomungchi/core"
        # #422: learning 내부 API 전송(LearningClient)은 _common/client 공용
        files = [*(core / "learning").rglob("*.kt"), *(core / "_common/client").rglob("*.kt")]
        sources = "\n".join(file.read_text(encoding="utf-8") for file in files)
        for forbidden in ("JdbcTemplate", "DataSource", "@Transactional", "Retry.decorate", "Retry.of", "learning_db"):
            self.assertNotIn(forbidden, sources)
        # #566: 전송별 응답 시간(일반 readTimeout·추억 검색/설명)을 받아 같은 팩토리로 만든다
        self.assertIn('factory.create("learning", readTimeout)', sources)
        self.assertIn('this(factory, properties.readTimeout, circuit("learning-json")', sources)
        self.assertIn('headers.set("Idempotency-Key", it)', sources)

    def test_mission_query_only_accepts_pagination_and_derives_profile_in_core(self):
        parameters = self.spec["paths"]["/missions"]["get"]["parameters"]
        self.assertEqual({p["name"] for p in parameters}, {"page", "size"})
        source = (ROOT / "backend/core-service/src/main/kotlin/com/sagomungchi/core/learning/service/LearningProxyService.kt").read_text(encoding="utf-8")
        self.assertIn("students.requireLinked", source)
        # #432: 중학생(7~9)은 중학교 과정 확장 전까지 초6(6)으로 맞춰 보낸다.
        self.assertIn('"grade=${student.learningGrade}"', source)
        self.assertIn('"demo=${student.demo}"', source)
