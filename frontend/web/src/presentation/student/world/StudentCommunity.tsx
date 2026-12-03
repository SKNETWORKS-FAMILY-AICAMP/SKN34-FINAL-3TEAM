import { useRef, useState } from 'react'
import { ThinkingTag } from './ThinkingTag.tsx'
import { useNavigate } from 'react-router'
import { Flag, House } from 'lucide-react'
import { useStudentHome } from '../../../data/classroom/useClassroom.ts'
import {
  useCommunitySettings,
  useMissionPosts,
  useMyPosts,
  useReact,
  useLookItems,
  useReportPost,
} from '../../../data/retention/queries.ts'
import type { Child } from '../../../domain/classroom.ts'
import { studentThinkingLabels } from '../../../domain/classroom.ts'
import { POST_STATUS_LABELS, REACTION_LABELS, REACTIONS, wornAssets } from '../../../domain/retention.ts'
import type { CommunityPost } from '../../../domain/retention.ts'
import { ErrorNotice } from '../../shared/ClassroomParts.tsx'
import { Companion } from './Companion.tsx'
import { EmptyMungchi } from './EmptyMungchi.tsx'
import { FriendRoom } from './FriendRoom.tsx'
import './retention.css'

/**
 * 친구 생각 (커뮤니티, P20, API 명세 2.9).
 * 마무리한 미션에서만 같은 미션 친구들의 답을 볼 수 있고, 정해진 반응 네 가지만 남긴다.
 * 순서는 무작위이고 반응 수·순위·인기순은 보여 주지 않는다(받은 반응 수는 내 글에서만).
 * #648 시안 Community: 왼쪽 미션 목록, 오른쪽 친구들 글. "내가 나눈 생각"은 오른쪽 칸을 바꿔 보여 준다.
 * 오른쪽 글은 한 쪽에 3개씩, 아래 이전·다음으로 넘긴다(#1195, 사용자 의견 2026-12-03 "밑으로 쭉 늘어나면 계속 스크롤 → 최대 3개하고 페이지로").
 * 친구 방 놀러 가기(#709, FN-RET-14): 글 카드의 "놀러 가기"를 누르면 이 화면 자리에 친구 방을 보여 준다(주소는 그대로, 기준안).
 * 친구 생각 화면은 지우지 않고 숨겨 두어 돌아오면 고른 미션·같은 seed 순서·스크롤 위치가 그대로다.
 */
export function StudentCommunity({ child, onSettings, initialMission = null }: {
  child: Child
  onSettings: () => void
  /** 처음 고를 미션(`?mission=`, 미션 완료 화면 "같은 미션 친구 생각 보기" #807). 마무리한 미션이 아니면 무시 */
  initialMission?: string | null
}) {
  const home = useStudentHome(child)
  const settings = useCommunitySettings(child.id)
  const mine = useMyPosts(child.id)
  // 마무리한 적 있는 미션(다시 풀기 중이어도). 서버 열람 조건과 같은 기준(#1178)
  const finished = (home.data?.missions ?? []).filter((m) => m.hasCompleted)
  const [missionId, setMissionId] = useState<string | null>(initialMission)
  const [showMine, setShowMine] = useState(false)
  const [page, setPage] = useState(0)
  const rightRef = useRef<HTMLElement>(null)
  // 쪽을 넘길 때 목록 위가 화면 위로 올라가 있으면(휴대폰에서 아래 "다음"을 누름) 목록 처음으로 올린다
  const turnPage = (next: number) => {
    setPage(next)
    const right = rightRef.current
    if (right && right.getBoundingClientRect().top < 0) right.scrollIntoView({ block: 'start' })
  }
  const selected = (missionId && finished.some((m) => m.id === missionId) ? missionId : null) ?? finished[0]?.id ?? null
  // 같은 화면에서는 같은 순서로 보이게 seed를 한 번 정한다.
  const [seed] = useState(() => crypto.randomUUID().slice(0, 8))
  const posts = useMissionPosts(child.id, selected, seed)
  // 놀러 간 친구 글: 글 번호와 별명만 둔다(학생 ID는 응답에도 없음, NFR-SEC-02)
  const [visiting, setVisiting] = useState<{ postId: string; nickname: string } | null>(null)
  const navigate = useNavigate()
  return (
    <>
    {visiting && <FriendRoom child={child} postId={visiting.postId} nickname={visiting.nickname} onBack={() => setVisiting(null)} />}
    <main className="st-paper st-sheet st-community" hidden={!!visiting}>
      <section className="st-community-left" aria-labelledby="community-title">
        <h1 id="community-title" className="st-title-mix">
          친구 <span>생각</span>
        </h1>
        <p className="st-meta">내가 마무리한 미션만 친구들 생각을 볼 수 있어요.</p>
        <ErrorNotice error={home.error} retry={() => void home.refetch()} />
        {/* 마무리한 미션이 없다는 안내는 오른쪽 빈 화면 묶음 한 곳에만(#1110 fix_comm) */}
        {finished.length > 0 && (
          <div className="st-community-missions" role="group" aria-labelledby="community-pick-h">
            <strong id="community-pick-h">어떤 미션을 볼까요?</strong>
            <ul className="st-scroll">
              {finished.map((m) => (
                <li key={m.id}>
                  <button type="button" aria-pressed={!showMine && m.id === selected}
                    onClick={() => { setMissionId(m.id); setShowMine(false); setPage(0) }}>
                    <b>{m.title}</b>
                    <ThinkingTag as="small" type={m.thinkingType}>{studentThinkingLabels[m.thinkingType]} · {m.subject}</ThinkingTag>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button type="button" className="st-pill-link" aria-pressed={showMine} onClick={() => { setShowMine((v) => !v); setPage(0) }}>
          {showMine ? '친구들 생각 보기' : '내가 나눈 생각 보기'} <span aria-hidden="true">→</span>
        </button>
        {/* 둘러보기(#1038) 표시: 내 답 공개가 꺼져 있으면(공개 미동의 포함) 대체 대사 */}
        <p className="st-community-note" data-tour={settings.data && !settings.data.enabled ? 'community-private' : undefined}>
          {settings.data && !settings.data.enabled ? (
            <>
              내 답은 지금 친구들에게 보이지 않아요.{' '}
              <button type="button" className="st-link" onClick={onSettings}>
                공개 설정
              </button>
              에서 바꿀 수 있어요.
            </>
          ) : (
            <>반응을 남기면 +1 포인트(하루 5번까지). 내 답 공개는 설정에서 바꿀 수 있어요.</>
          )}
        </p>
      </section>
      {/* 둘러보기(#1038) 표시: 친구 생각이 있으면 목록을 강조, 마무리한 미션이나 친구 생각이 없으면 대체 대사 */}
      <section ref={rightRef} className="st-community-right" aria-label={showMine ? '내가 나눈 생각' : '친구들 생각'}
        data-tour={showMine ? undefined : posts.isSuccess && posts.data.length > 0 ? 'community-posts'
          : home.isSuccess && (!selected || posts.isSuccess) ? 'community-empty' : undefined}>
        {showMine ? (
          <>
            <h2 id="mine-h">내가 나눈 생각</h2>
            <div className="st-scroll">
              <ErrorNotice error={mine.error} retry={() => void mine.refetch()} />
              {mine.isSuccess && mine.data.length === 0 && <p className="st-meta">아직 나눈 생각이 없어요.</p>}
              <ul className="st-posts">
                {onPage(mine.data, page).map((p) => (
                  <li key={p.postId} className="st-post">
                    <p className="st-kicker">
                      {p.missionTitle} · {POST_STATUS_LABELS[p.status]}
                    </p>
                    <p className="st-post-answer">{p.answer}</p>
                    <p className="st-meta">
                      받은 반응:{' '}
                      {REACTIONS.filter((r) => p.reactions[r] > 0)
                        .map((r) => `${REACTION_LABELS[r]} ${p.reactions[r]}`)
                        .join(' · ') || '아직 없어요'}
                    </p>
                  </li>
                ))}
              </ul>
              <Pager page={page} count={mine.data?.length ?? 0} onPage={turnPage} />
            </div>
          </>
        ) : (
          <>
            <h2 className="st-visually-hidden">친구들 생각</h2>
            <div className="st-scroll">
              {/* 마무리한 미션이 없으면 오른쪽 칸 가운데 빈 화면 묶음(점검 2026-11-15, #1110 fix_comm) */}
              {!selected && home.isSuccess && (
                <EmptyMungchi title="아직 마무리한 미션이 없어요" line="미션을 하나 끝까지 하면 여기서 친구들 생각을 볼 수 있어."
                  action="미션 고르기" onAction={() => navigate('/student/missions')} />
              )}
              {posts.isPending && selected && <p role="status">친구들 생각을 불러오고 있어요.</p>}
              <ErrorNotice error={posts.error} retry={() => void posts.refetch()} />
              {posts.isSuccess && posts.data.length === 0 && <p role="status">이 미션에는 아직 친구들 생각이 없어요.</p>}
              <ul className="st-posts">
                {onPage(posts.data, page).map((p) => (
                  <PostCard key={p.postId} child={child} post={p}
                    onVisit={() => setVisiting({ postId: p.postId, nickname: p.author.nickname })} />
                ))}
              </ul>
              <Pager page={page} count={posts.data?.length ?? 0} onPage={turnPage} />
            </div>
          </>
        )}
      </section>
    </main>
    </>
  )
}

/** 오른쪽 글 한 쪽에 보이는 수 */
const POSTS_PER_PAGE = 3
const pageCount = (count: number) => Math.max(1, Math.ceil(count / POSTS_PER_PAGE))
/** 그 쪽에 보일 글. 글이 줄어 쪽이 사라졌으면 마지막 쪽 */
const onPage = <T,>(items: T[] | undefined, page: number): T[] => {
  const at = Math.min(page, pageCount(items?.length ?? 0) - 1)
  return (items ?? []).slice(at * POSTS_PER_PAGE, (at + 1) * POSTS_PER_PAGE)
}

function Pager({ page, count, onPage: go }: { page: number; count: number; onPage: (page: number) => void }) {
  const pages = pageCount(count)
  if (pages <= 1) return null
  const at = Math.min(page, pages - 1)
  return (
    <nav className="st-pager" aria-label="쪽 넘기기">
      <button type="button" className="st-button" disabled={at === 0} onClick={() => go(at - 1)}>
        <span aria-hidden="true">‹</span> 이전
      </button>
      <span aria-live="polite">{at + 1} / {pages}쪽</span>
      <button type="button" className="st-button" disabled={at === pages - 1} onClick={() => go(at + 1)}>
        다음 <span aria-hidden="true">›</span>
      </button>
    </nav>
  )
}

function PostCard({ child, post, onVisit }: { child: Child; post: CommunityPost; onVisit: () => void }) {
  const react = useReact(child.id)
  const report = useReportPost(child.id)
  const [reporting, setReporting] = useState(false)
  const [comment, setComment] = useState('')
  const [reportKey] = useState(() => crypto.randomUUID())
  // 작성자 착용 그림(#635): 응답의 착용 아이템 키를 아이템 목록 그림과 맞춤. 목록에 없는 아이템(판매 중단 등)은 그 칸만 빠짐
  const items = useLookItems(child.id)
  const worn = wornAssets(post.author.equipped, items.error ? undefined : items.data)
  return (
    <li className="st-post">
      <p className="st-post-author">
        <Companion kind={post.author.companion} size={40} decorative worn={worn} />
        <strong>{post.author.nickname}</strong>
        <button type="button" className="st-pill-link st-post-visit" onClick={onVisit}
          aria-label={`${post.author.nickname}의 방에 놀러 가기`}>
          <House aria-hidden="true" size={18} /> 놀러 가기
        </button>
      </p>
      <p className="st-post-answer">{post.answer}</p>
      <div className="st-reactions" role="group" aria-label={`${post.author.nickname}의 생각에 반응하기`}>
        {REACTIONS.map((r) => {
          const on = post.myReactions.includes(r)
          return (
            <button
              type="button"
              key={r}
              className="st-reaction"
              aria-pressed={on}
              disabled={react.isPending}
              onClick={() => react.mutate({ postId: post.postId, reaction: r, on: !on })}
            >
              {REACTION_LABELS[r]}
            </button>
          )
        })}
      </div>
      <ErrorNotice error={react.error} />
      <div className="st-post-report">
      {report.isSuccess ? (
        <p role="status">신고를 받았어요. 확인하는 동안 이 글은 숨겨져요.</p>
      ) : reporting ? (
        <form
          className="st-report"
          onSubmit={(e) => {
            e.preventDefault()
            report.mutate({ postId: post.postId, comment, key: reportKey })
          }}
        >
          <label>
            어떤 점이 이상했나요? (안 써도 돼요)
            <textarea value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} />
          </label>
          <button type="submit" className="st-button" disabled={report.isPending}>
            신고하기
          </button>
          <button type="button" className="st-link" onClick={() => setReporting(false)}>
            그만두기
          </button>
          <ErrorNotice error={report.error} />
        </form>
      ) : (
        <button type="button" className="st-link" onClick={() => setReporting(true)}>
          <Flag aria-hidden="true" size={14} /> 이상한 글 신고
        </button>
      )}
      </div>
    </li>
  )
}
