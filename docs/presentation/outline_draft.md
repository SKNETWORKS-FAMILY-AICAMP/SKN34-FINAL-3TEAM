# 최종 발표 목차

팀이 정한 발표 목차 정리. 원안의 장 번호 중복(2장 두 번)만 1~11장으로 고쳐 매기고, 내용은 원안 그대로 둠. 문서·코드로 확인한 추가 검토 사항은 끝의 [추가 검토 필요](#추가-검토-필요) 절에 둠.

## 1. 서비스 소개

- 서비스 한 줄 소개

## 2. 문제 정의

- 서비스 선정 배경
  - 사회적 이슈: 시험 AI 치팅, 논리적 사고력
  - 시장 성장성
- 문제 해결 전략: 교육을 통한 논리적 사고력 향상
  - 교육으로 논리성이 늘어난다는 근거 추가 필요

## 3. 서비스 기능 소개

콘텐츠 생성 → 사용 → 리포트 흐름으로 구성.

- 기능 핵심 축
  - 관리자: 논리적 학습 제공·모니터링
  - 학생: 논리적 학습 수행
  - 학부모: 논리적 학습 과정 확인
- 사용자 시나리오
  - 관리자 → 학생 → 학부모 순서
  - 그 외 부가 기능

## 4. 서비스 전체 구조

- 기술 스택
- 시스템 아키텍처 (추가된 기능 반영 업데이트 필요)
- 데이터 흐름 다이어그램 (레벨 1~2 수준, 참고: [IBM 데이터 흐름도](https://www.ibm.com/kr-ko/think/topics/data-flow-diagram))

## 5. AI/LLM 활용 구조

- 메인: 미션·테마 생성 → 학습에서의 사용 → 리포트 제공
- 서브: 나머지 기능

## 6. 실험 및 성능 결과

- sLLM, 벡터 DB 등의 실험과 결과
- 다룰 실험·결과 선정 필요
- sLLM을 다루지 않을 경우 예상 질문 대응 필요

## 7. 데모

- URL 배포
- 심사위원과 함께 사용 여부

## 8. 운영

Ops에서는 기록이 중요. 각 내용 확인하고 실제 구현되어 있는 것만으로 발표 필요

- CI/CD, DevOps
- MLOps
- LLMOps

## 9. 결과 및 성과

- 성능 결과, 사용자 가치, 차별성
- 실제 사용자 만족도 (설문 등으로 수집)

## BM

## 10. 한계 및 개선

- 데이터 확보 한계
- 인프라 부족: GitHub 저장소 권한 문제로 CI/CD 완전 자동화 실패

## 11. 결론 및 확장성

- 서비스 가치
- 향후 확장 계획

---

## 추가 검토 필요

목차 항목을 설계 문서·보고서와 대조해 나온 확인 사항. 결정은 팀 몫이고, 근거 위치만 적음.

### A. 메시지·용어

| # | 항목 | 확인 내용 | 근거 |
|---|---|---|---|
| A1 | 한 줄 소개 후보 | 문서에 이미 쓰는 문구 있음: "아이의 생각을 기록하고, 그 기록을 학부모가 대화로 분석하는 사고력 학습 플랫폼". 그대로 쓸지, 발표용으로 새로 쓸지 결정 필요 | `docs/README.md` 1~3행 |
| A2 | 효과 주장의 수위 (2장) | "논리적 사고력을 늘린다"는 효과 주장인데, 서비스 범위에서 "사고력 진단 검사·성적 향상 보장"은 하지 않는 것으로 정했고 숫자 레벨도 검증 전 비공개. 외부 문헌 근거를 붙이더라도 우리 서비스의 효과는 측정하지 않았으므로, "사고력을 기를 연습 기회 제공" 수준의 표현과 구분 필요. 조사 결과는 아래 [A2 근거 조사](#a2-근거-조사) | `docs/README.md` 구현 제약, `docs/design/functional-spec.md` 1.3 효과 표현, `docs/design/usecase.md` 4.7 사후조건·5장 공통 규칙 |
| A3 | 용어 통일 | 목차는 "논리적 사고력·논리적 학습", 서비스는 "사고력"과 다섯 가지 생각 유형(분석하기·따져 보기·새로 만들기·문제 해결하기·돌아보기). 발표 전체에서 쓸 용어 하나로 정리 필요 | `docs/README.md` 프로젝트 개요 |

#### A2 근거 조사

2장 "교육으로 논리성이 늘어난다는 근거"와 A2 표현 수위 판단 자료. 수치는 각 논문 초록·공식 페이지 수준만 적음.

**내부 결정: 효과 주장 제한**

| 위치 | 내용 |
|---|---|
| `docs/README.md` 구현 제약 | 하지 않는 것: 사고력 진단 검사·성적 향상 보장. 숫자 레벨은 검증 전 학생·학부모에게 비공개 |
| `docs/design/functional-spec.md` 1.3 | 효과 표현: 관찰된 답변 변화와 사고력 향상을 구분 |
| `docs/design/usecase.md` 4.7 | 주간 리포트 사후조건: 전후 변화를 사고력 향상으로 단정하지 않음 |
| `docs/report/planning.md` 2.6 | 블룸 개정 분류·VALUE 루브릭·Flavell은 생각 유형 분류·평가 요소의 근거이고, 효과의 근거는 아님 |

**외부 근거: 붙일 수 있는 것** (활동의 효과 근거이며 우리 서비스의 효과 근거는 아님)

| 문헌 | 결과 | 연결할 수 있는 서비스 요소 |
|---|---|---|
| Abrami et al. (2015) 메타분석 | 비판적 사고 교수의 평균 효과 g+=0.30(작은 효과). 대화 기회·실제 문제·멘토링이 효과에 긍정적. 2008판은 117편 g+=0.341 | "사고력은 가르쳐서 기를 수 있다"는 배경 |
| EEF Toolkit 메타인지·자기조절 | 평균 +8개월 추가 진전(2025 개정, 이전 +7개월) | 돌아보기, 되묻기 대화 |
| Bisra et al. (2018) 메타분석 | 자기 설명 유도 g=0.55(중간 효과), 64개 보고서 | "까닭을 말해 보기" 질문, "더 말해 보기" |
| Bangert-Drowns et al. (2004), Graham et al. (2020) 메타분석 | 쓰기를 통한 학습: 작은 긍정 효과 / g=0.30 | 서술·논술로 생각을 글로 쓰는 미션 |
| Bastani et al. (2025) 현장 실험 | 제한 없는 GPT 사용 학생은 연습 성적 +48%, AI 없이 본 시험 −17%. 학습 보호 프롬프트를 넣은 튜터는 이 손해를 대부분 상쇄 | 2장 "AI 치팅" 이슈 ↔ "답 대신 써 주기 안 함" 설계 |

**외부 근거: 주의할 것**

| 문헌 | 결과 | 시사점 |
|---|---|---|
| EEF Philosophy for Children 두 시험 | 효능 시험 +2개월(보통 신뢰도) → 대규모 효과성 시험(198개교)에서 읽기·수학 추가 진전 없음, 유망 사업 목록에서 제외 | 사고력 프로그램도 넓혀 운영하면 효과가 사라질 수 있음 |
| Huber & Kuncel (2016) 메타분석 | 대학 기간 비판적 사고는 크게 늘지만, 일반 사고력 특화 교육의 장기 추가 효과는 뚜렷하지 않음 | 일반 사고력으로의 전이 주장은 약함 |
| Abrami et al. (2015) | 효과 크기 이질성 큼 | 평균 효과 크기를 우리 서비스 효과로 옮길 수 없음 |
| 표시광고법 제5조(실증) | 사실 관련 표시·광고는 사업자가 실증, 공정위 요청 시 15일 내 자료 제출. 학원 "성적향상도" 과장 광고 제재 사례 있음 | 측정하지 않은 향상 표현은 실서비스 광고였다면 실증 부담 |

**표현 수위 정리안** (결정은 팀 몫)

- 쓸 수 있음: "연구로 효과가 확인된 활동(자기 설명·돌아보기·생각 쓰기)을 매일 연습하도록 설계", "사고력을 기를 연습 기회 제공", "AI가 답을 대신 써 주지 않는 구조"
- 피할 것: "사고력을 높인다·늘린다", "성적 향상", 문헌 효과 크기를 우리 서비스 효과처럼 보여 주기
- 근거 세 층 구분: 문헌 근거(활동의 효과) / 우리 측정(판정 일치도 등, 6장) / 미측정(서비스 사용에 따른 사고력 변화)

**출처**

- Abrami, P. C. et al. (2015). Strategies for teaching students to think critically: A meta-analysis. *Review of Educational Research*, 85(2), 275–314. [doi:10.3102/0034654314551063](https://doi.org/10.3102/0034654314551063)
- Abrami, P. C. et al. (2008). Instructional interventions affecting critical thinking skills and dispositions: A stage 1 meta-analysis. *Review of Educational Research*, 78(4). [doi:10.3102/0034654308326084](https://doi.org/10.3102/0034654308326084)
- Education Endowment Foundation. [Metacognition and self-regulation](https://educationendowmentfoundation.org.uk/education-evidence/teaching-learning-toolkit/metacognition-and-self-regulation)
- Bisra, K. et al. (2018). Inducing self-explanation: A meta-analysis. *Educational Psychology Review*, 30, 703–725. [doi:10.1007/s10648-018-9434-x](https://doi.org/10.1007/s10648-018-9434-x)
- Bangert-Drowns, R. L., Hurley, M. M., & Wilkinson, B. (2004). The effects of school-based writing-to-learn interventions on academic achievement: A meta-analysis. *Review of Educational Research*, 74(1), 29–58. [doi:10.3102/00346543074001029](https://doi.org/10.3102/00346543074001029)
- Graham, S. et al. (2020). The effects of writing on learning in science, social studies, and mathematics: A meta-analysis. *Review of Educational Research*, 90(2). [요약](https://www.clearinghouse.edu.tum.de/wp-content/uploads/2023/08/CHU-KR-29_ENG_Graham-2020.pdf)
- Bastani, H. et al. (2025). Generative AI without guardrails can harm learning: Evidence from high school mathematics. *PNAS*, 122(26), e2422633122. [doi:10.1073/pnas.2422633122](https://doi.org/10.1073/pnas.2422633122)
- Education Endowment Foundation. [Philosophy for Children](https://educationendowmentfoundation.org.uk/projects-and-evaluation/projects/philosophy-for-children) · [Philosophy for Children: effectiveness trial](https://educationendowmentfoundation.org.uk/projects-and-evaluation/projects/philosophy-for-children-effectiveness-trial/)
- Huber, C. R., & Kuncel, N. R. (2016). Does college teach critical thinking? A meta-analysis. *Review of Educational Research*, 86(2), 431–468. [doi:10.3102/0034654315605917](https://doi.org/10.3102/0034654315605917)
- 「표시·광고의 공정화에 관한 법률」 제5조. [국가법령정보센터](https://www.law.go.kr/법령/표시ㆍ광고의공정화에관한법률) · 사교육 광고 제재: [정책브리핑](https://www.korea.kr/briefing/policyBriefingView.do?newsId=156604308)

### B. 기능·구조 (3·4장)

| # | 항목 | 확인 내용 | 근거 |
|---|---|---|---|
| B1 | "콘텐츠 생성"의 주체 | 주간 테마·미션은 LLM이 초안을 만들고 관리자가 장면 검수·주차 편성·게시 확정. 관리자 시나리오를 "LLM 초안 → 관리자 검수·게시"로 보여줄지 결정 필요 | `docs/report/learning.md` 주간 테마 장면 검수(#882), `docs/report/ai.md` 17절 |
| B2 | "그 외 부가 기능" 범위 | 후보가 많음: 커뮤니티, 포인트·꾸미기, 생활공간·가구, 기념 액자·추억 앨범, 추억 검색, 추억 그림책, 낱말 물어보기, 결제(테스트 환경), 신고·문의. 발표 시간 안에서 넣을 것과 뺄 것 선정 필요 | `docs/README.md` 핵심 기능, `docs/report/retention-expansion.md` |
| B3 | 아키텍처 그림이 오래됨 | 현재 그림(`docs/outputs/architecture/*.png`)은 10/29 커밋. 이후 추가된 것: 리텐션 확장(생활공간·추억 검색 pgvector, 11/12), 리포트 Gemma SageMaker 엔드포인트(11/18), prod Argo CD(11/20), 표현 분류 재학습 CronJob, 추억 그림책(11/24), LLM 지표·AI 품질 대시보드(11/25). `architecture.md` 기준으로 다시 그려야 함 | `docs/design/architecture.md` 1.1.2·1.1.3·4장·7장 |
| B4 | DFD 원본 없음 | 설계 문서에 DFD 형식 그림 없음. 새로 그려야 하며 원천은 `architecture.md` 1.4 메시지 목록·1.5 핵심 흐름, `sequence-diagram.md`가 적합 | `docs/design/architecture.md` 1.4·1.5 |

### C. 실험·성능 (6장)

**C1. "sLLM을 다루지 않으면"이라는 전제 재확인 필요.** 실제 서비스에 sLLM이 들어가 있음: LoRA Gemma가 SageMaker 실시간 엔드포인트에서 리포트 3종(주간 서술·저녁 질문·대표 답변 상세 설명)을 생성. sLLM을 쓴 이유(AI Hub 71818 학습 데이터는 외부 LLM API로 보낼 수 없음, 학생 글이 AWS 밖으로 나가지 않음)도 문서에 있어, 디펜스보다 본론으로 소개할 수 있는 상태. 다만 Gemma 비교는 "사람 평가 전 탐색 실험이라 품질 우위 결론은 아님"으로 기록돼 있어 품질 우위 주장은 피해야 함. 근거: `docs/report/planning.md` 4절, `docs/design/architecture.md` 7장, `docs/report/gemma-explanation-validation.md`

**C2. 발표 후보 실험 목록** (다룰 것 선정 필요)

| 실험 | 요지 | 근거 |
|---|---|---|
| 판정 품질 기준선 (#585) | LLM 판정과 사람 평가자 2명 일치도, 100건 | `docs/report/ai.md` 1절 "기준선 결과", `evaluation/results/judgment/` |
| 설명 sLLM 비교 (#475) | LoRA Gemma와 범용 LLM 설명 비교 (탐색 실험) | `docs/report/gemma-explanation-validation.md`, `ml/sllm/results/` |
| Gemma 서빙 비교 (#743·#746) | 클러스터 CPU(상세 1건 약 50초), RunPod 서버리스(콜드 대기 191~315초), SageMaker GPU 선택 근거 | `docs/report/infra.md` 9.13, `ml/sllm/results/serving-compare-20261118.json` |
| 표현 분류 모델 교체 (#690 후속) | 증류 소형 모델, 1,200자 p95 99ms(기존 767ms), 아이 모욕 76/100 탐지. 어른 시험셋 기준은 미달 | `docs/report/learning.md` 361행 부근, `ml/tox/results/eval_tox.md` |
| 추억 검색·벡터 DB 평가 (#568·#853) | 평가셋·지표·하이브리드 비교. 숫자는 벡터DB 구축 결과서 v2.0.0(11/20 제출)에 있음 | `docs/report/retention-expansion.md` 18절, `evaluation/results/memory/` |
| 주간 테마 생성 품질 실측 (#535·#634·#765) | 고치기 전·후 같은 요청 반복 생성 비교 | `docs/report/ai.md` 17.6·17.8·23.5 |
| 응답 시간·원가 (#630) | 호출 종류별 토큰·비용, 원가 산식, AWS 실측 | `docs/report/ai.md` 19절, `docs/report/infra.md` 9.10 |
| 부하 시험 (#361·#384) | HPA·Karpenter 확장·축소 | `docs/report/infra.md` 9·9.14 |
| M1·M2 채점 모델 | 채점 모델 평가 결과 | `ml/m1/results/eval_m1.md`, `ml/m2/results/ensemble/` |

### D. 데모 (7장)

| # | 항목 | 확인 내용 | 근거 |
|---|---|---|---|
| D1 | URL | 시연 도메인 `www.sagomungchi.co.kr` 전환됨. 12/7 배포는 데모 계정만 운영 | `docs/report/infra.md` 9.22, `docs/README.md` 구현 제약 |
| D2 | 심사위원 공동 사용 | 정할 것: 배포할 계정 수와 시연 데이터(#854), 동시 접속 시 LLM 비용·호출 한도, AWS 가동 시간(평소 정지 운영 #573, Gemma 엔드포인트는 평소 0대라 사전 예약 확장 필요) | `docs/report/infra.md` 9.5·9.7.6, `docs/design/architecture.md` 7장 |

### E. 운영 (8장)

발표에서 "운영 중 / 로컬(kind)만 검증 / 미적용"을 구분해 말해야 함.

| 영역 | 있는 것 | 상태 확인 필요 | 근거 |
|---|---|---|---|
| CI/CD | 계약 검사 CI, GitOps chart CI, 비밀 정보 스캔 CI, 승인 기반 cd-release, prod Argo CD | Argo CD prod 적용 결과(11/25 A·11/26~28 B 계정) | `docs/report/testing-ci.md`, `docs/report/infra.md` 7·9.18 |
| MLOps | 모델 레지스트리·등록·사전 검사, 산출물 SHA-256 검사, 표현 분류 재학습 자동화 | 재학습 CronJob은 로컬 kind 실행까지. prod는 이미지 digest가 자리표시인 동안 켜지 않음 | `docs/report/ai.md` 3·11·12절, `docs/report/infra.md` 9.23·9.25 |
| LLMOps | LLM 호출별 토큰 기록, 단가·미산정 경보, LLM 지연·오류 지표(#1028), ai-service trace·HTTP 지표(OTel → Tempo·Prometheus, #1029), AI 품질 신호 대시보드(Grafana, #1030), 관리자 사용량 화면(#1067) | **Langfuse는 미연결**: ai 계측 코드만 있고 `LANGFUSE_ENABLED` 기본 false, EKS 자체 호스팅은 미배포(#379). 아키텍처 그림·기술 스택 표(`architecture.md` 6장 "관측·LLMOps" 행)에 Langfuse가 남아 있어 발표 자료에 옮길 때 "예정"으로 표시하거나 빼야 함. AI 품질 대시보드 "1주 실측"은 배포 뒤 예정이라 발표 전 실측 데이터 확보 가능 여부 확인 필요 | `docs/report/infra.md` 2.3(94~95행)·9.27·9.28·9.32, `docs/report/ai.md` 28절, `docs/design/architecture.md` 192행 |

### F. 결과·성과 (9장)

| # | 항목 | 확인 내용 | 근거 |
|---|---|---|---|
| F1 | 사용자 만족도 설문 | 저장소에 실제 사용자 설문 결과 없음. Gemma 설명 A/B 설문은 초안만 있고 배포·집계는 범위 밖으로 기록됨. 대상(데모 계정 사용자 등)·문항·수집 일정 결정 필요 | `docs/report/gemma-explanation-validation.md` 32행 |
| F2 | 차별성·시장 성장성 수치 | 저장소 설계 문서·보고서에는 경쟁 서비스 비교·시장 규모 자료 없음. 기획서 PDF에서 가져올지 확인 필요 | `docs/outputs/프로젝트_기획서_사고뭉치.pdf` |

### G. 한계 (10장)

| # | 항목 | 확인 내용 | 근거 |
|---|---|---|---|
| G1 | 권한 문제의 구체 내용 | cd-release는 이미지 digest 브랜치 push와 PR 만들기 링크까지 하고, PR은 사람이 링크로 엶(job 권한 `contents: write`만). deploy key·개인 포크·개인 토큰(PAT)은 검토 후 기각. 웹(S3·CloudFront) 배포도 cd-release에 없음. "완전 자동화 실패"로 묶기보다 의도한 승인 단계(prod 승인자)와 권한 때문에 남은 수동 단계를 나눠 설명하는 편이 정확함 | `docs/report/infra.md` 7·9.16·9.18.4 |
| G2 | 데이터 한계 구체 사례 | AI Hub 71818 피드백 문장의 서비스 이용 조건 확인 필요(#475), 표현 분류는 실제 아이 데이터 부족으로 판정 기준 4·5 미달, 낱말 물어보기 사전 출처의 상업 이용 조건 | `docs/report/planning.md` 4절, `docs/report/learning.md` 361행 부근, `docs/report/ai.md` 26.4 |

### H. Human-in-the-loop 언급 (멘토링 요청)

멘토링에서 LLM 사용 과정에 사람이 개입하는 지점(human-in-the-loop)을 발표에서 언급하라는 의견이 있었음. 설계에 이미 개입 지점이 여러 곳 있어 새로 만들 필요는 없고, 보여 주는 방식만 정하면 됨.

**H1. 어디서 말할지**

| 장 | 다룰 내용 |
|---|---|
| 5장 AI/LLM 활용 구조 (메인) | LLM 흐름 그림 위에 사람이 개입하는 지점을 표시한 한 장. 핵심 문장 후보: "LLM이 만들고, 코드가 검사하고, 사람이 결정한다" |
| 3장 서비스 기능 소개 | 관리자(생성) → 학생 → 학부모 → 관리자(모니터링) 루프 자체가 사람 개입 구조. 관리자 단계에서 "자동 게시 안 함", "신고 검토 후 정정"을 짧게 언급 |
| 6장 실험 및 성능 결과 | 사람 기준의 품질 평가: 판정을 사람 평가자 2명과 비교(#585) |
| 8장 운영 (MLOps) | 사람이 붙인 라벨로 재학습하고, 모델 활성화는 사람 승인 |

**H2. 개입 지점 (근거 있는 것만)**

| 흐름 | LLM·모델이 하는 일 | 사람이 하는 일 | 근거 |
|---|---|---|---|
| 주간 테마 | 학년별 초안 생성(주간 자동) + 자동 검사 | 관리자가 장면 검수·주차 편성·게시 확정. 자동 게시 안 함 | `functional-spec.md` P23·FN-ADM-22, `learning.md` #882 |
| 미션 | 성취기준 기반 초안 + 자동 검사 | 관리자가 초안 채택·수정, 생각 유형 선택, 검토 후 게시 | `functional-spec.md` FN-ADM-09·11·20 |
| 판정 | 기준표 요소별 근거 구절 찾기. 코드가 구절이 답에 있는지 대조하고, 없으면 판정 보류 | 신고가 들어오면 관리자가 검토해 판정 정정. 원판정은 지우지 않고 정정 기록을 쌓음 | `README.md` 서비스 흐름, `learning.md` 8절(#80), FN-SUP-03 |
| 표현 필터 | 분류 모델이 경계 구간 답변을 검토 대기로 올림 | 관리자가 라벨을 붙이면 주 1회 재학습. 등록까지만 자동이고 활성화는 사람 승인 | `functional-spec.md` FN-ADM-24·18, `learning.md` 재학습 자동화(#725) |
| 모델·프롬프트 | 버전별 판정 보류율 등 품질 지표 수집 | 승인한 버전만 활성화, 품질이 떨어지면 이전 버전으로 되돌림 | FN-ADM-18, `ai.md` 28절(#1030) |
| 커뮤니티 | — | 신고 시 즉시 숨김, 운영자가 검토 후 다시 공개 또는 계속 숨김 | FN-RET-04 |

**H3. 설명할 때 주의**
- **사람이 일부러 빠진 곳도 설명 필요.** 학생 실시간 판정과 학부모 분석 대화 답변은 사람이 매번 볼 수 없음. 그래서 코드 검사(인용·숫자 대조)와 "근거 없으면 보류·실패 처리"로 대신함. "모든 곳에 사람이 있다"가 아니라 "실시간은 코드 검사, 공개·배포 결정은 사람"으로 나눠 말하는 편이 정확함
- **검수 부담을 줄인 방향과 충돌하지 않게.** 테마 생성은 "사람 검수 항목은 최대한 없게"(`ai.md` 27절 설계 v5·v6)를 목표로 코드 검사를 늘렸음. "사람은 최종 승인만 하고, 반복 확인은 코드가 맡는다"로 함께 설명해야 앞뒤가 맞음
- **개인정보 보호와 같이 말할 것.** 관리자가 학생 글을 볼 수 있는 경우는 신고 연결 글과 표현 검토 대기 글뿐임. 이때도 이름·ID 없이 글만 보이고, 열람·라벨마다 감사 기록이 남음(P07). 사람 개입이 사생활 침해로 보이지 않게 하는 근거
