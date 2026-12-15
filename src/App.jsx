import { useCallback, useMemo, useState } from 'react'
import {
  CalendarClock,
  ClipboardCheck,
  LayoutDashboard,
  Lock,
  MessageCircleQuestion,
  Network,
  Radio,
  RotateCcw,
  Shuffle,
  Users,
} from 'lucide-react'

import {
  ME_ID,
  displayCode,
  myRound1,
  myRound2Seed,
  pairingConstraints,
  repairTypesOrdered,
  rounds,
  session,
  students,
  taskById,
  transferAttempts,
} from './lib/data.js'
import { appendEntries, clearLog, loadLog, project, roundState } from './lib/store.js'
import { planPairing } from './lib/pairing.js'
import {
  MIN_CELL,
  pct,
  relayComparison,
  repairTypeStats,
  resolveAll,
  resolveRound,
  reviewQueue,
  roundSummary,
  transferSummary,
} from './lib/aggregate.js'
import { statusFull, statusOptions, statusTone } from './lib/scoring.js'

import { BarChart, EmptyState, Head, Metric, StatusTag } from './components/ui.jsx'
import StudentDialogue from './components/StudentDialogue.jsx'
import StudentReport from './components/StudentReport.jsx'
import StudentRelay from './components/StudentRelay.jsx'
import TeacherPairing from './components/TeacherPairing.jsx'

/* ------------------------------------------------------------------ */

/** §9.3 教師ライブ進行のフェーズ。roundNo とは別の軸（授業進行）である。 */
const PHASES = session.phases
/** 授業フェーズ index → その時点で入場できるラウンド番号 */
const PHASE_ROUND_OPEN = { 1: 1, 2: 1, 3: 1, 4: 2, 5: 2 }

const TEACHER_NAV = [
  ['dash', 'クラス概要', LayoutDashboard],
  ['pairs', 'ペア編成', Users],
  ['live', 'ライブ進行', Radio],
  ['review', '要確認', ClipboardCheck],
  ['transfer', '転移結果', CalendarClock],
]

const STUDENT_NAV = [
  ['waiting', '今日の相手', Users],
  ['dialogue', '対話イベント', MessageCircleQuestion],
  ['report', '結果入力', ClipboardCheck],
  ['relay', 'リレー', Shuffle],
  ['transfer', '転移課題', CalendarClock],
]

const TRANSFER_CHOICES = [
  { id: 'success_unsupported', label: '支援なしで成功' },
  { id: 'success_supported', label: '支援ありで成功' },
  { id: 'relapse', label: '再発（また伝わらなかった）' },
  { id: 'pending', label: '判定保留' },
]

export default function App() {
  const [log, setLog] = useState(loadLog)
  const [role, setRole] = useState('teacher')
  const [teacherView, setTeacherView] = useState('dash')
  const [studentView, setStudentView] = useState('waiting')
  const [seat, setSeat] = useState('speaker')
  const [toast, setToast] = useState('')

  const state = useMemo(() => project(log), [log])

  /** phase(0〜5) と roundNo(1〜2) は別の state。共用しない。 */
  const [activeRoundNo, setActiveRoundNo] = useState(() => (loadLog().some((e) => e.kind === 'relay_accept') ? 2 : 1))

  const say = useCallback((text) => {
    setToast(text)
    window.setTimeout(() => setToast(''), 2600)
  }, [])

  const push = useCallback((entries) => {
    setLog((prev) => appendEntries(prev, entries))
  }, [])

  const resolved = useMemo(() => resolveAll(state), [state])
  const resolvedR1 = useMemo(() => resolved.filter((r) => r.round.round_no === 1), [resolved])

  /** 本人が参加するラウンド。第2対話の聞き手は、確定したリレー編成で置き換える。 */
  const round1 = myRound1
  const round2 = useMemo(
    () => ({
      ...myRound2Seed,
      listener_id: state.relay?.listener_id ?? myRound2Seed.listener_id,
      algorithm_reason: state.relay?.algorithm_reason ?? myRound2Seed.algorithm_reason,
    }),
    [state.relay],
  )
  const activeRound = activeRoundNo === 1 ? round1 : round2
  const task = taskById[activeRound.task_id]
  const meId = seat === 'speaker' ? activeRound.speaker_id : activeRound.listener_id

  const myR1 = useMemo(() => resolveRound(round1, state), [state, round1])
  const myR2 = useMemo(() => resolveRound(round2, state), [state, round2])
  const activeResolved = activeRoundNo === 1 ? myR1 : myR2
  const local = roundState(state, activeRound.id)

  /** RRN-FR-020・023: 第1対話の結果を踏まえた第2対話の相手。禁止条件は破らない。 */
  const relayPlan = useMemo(() => {
    if (!myR1.outcome.submitted) return null
    const basePairs = rounds
      .filter((r) => r.round_no === 1)
      .map((r) => ({ speaker_id: r.speaker_id, listener_id: r.listener_id }))
    const fixedRoles = {}
    for (const p of basePairs) {
      fixedRoles[p.speaker_id] = 'speaker'
      fixedRoles[p.listener_id] = 'listener'
    }
    const res = planPairing({
      students,
      constraints: pairingConstraints,
      seed: session.pairing_seed,
      roundNo: 2,
      fixedRoles,
      history: basePairs.map((p) => [p.speaker_id, p.listener_id].sort().join('|')),
      failedSpeakers: resolvedR1
        .filter((r) => r.outcome.status === 'not_conveyed')
        .map((r) => r.round.speaker_id),
      roleCounts: Object.fromEntries(basePairs.map((p) => [p.speaker_id, 1])),
    })
    const plan = res.plan || res.alternatives[0]
    const mine = plan?.pairs.find((p) => p.speaker_id === ME_ID)
    if (!mine) return null
    return {
      source_round_id: round1.id,
      next_round_id: myRound2Seed.id,
      listener_id: mine.listener_id,
      changed_condition: 'listener_changed',
      algorithm_reason: mine.algorithm_reason,
    }
  }, [myR1.outcome.submitted, resolvedR1, round1.id])

  /* ---------------- フェーズゲート（C3） ---------------- */
  const gateOf = useCallback(
    (id) => {
      if (role === 'teacher') return { allowed: true, reason: '' }
      switch (id) {
        case 'dialogue': {
          const open = PHASE_ROUND_OPEN[state.teacherPhase] ?? 0
          if (open < activeRoundNo)
            return {
              allowed: false,
              reason: `先生が「${PHASES[activeRoundNo === 1 ? 1 : 4]}」に切り替えると開きます`,
            }
          return { allowed: true, reason: '' }
        }
        case 'report':
          if (!local.endedAt)
            return { allowed: false, reason: '対話を終了すると結果入力が開きます' }
          return { allowed: true, reason: '' }
        case 'relay':
          if (!myR1.outcome.submitted)
            return { allowed: false, reason: '第1対話の結果が双方の提出で確定すると開きます' }
          return { allowed: true, reason: '' }
        default:
          return { allowed: true, reason: '' }
      }
    },
    [role, state.teacherPhase, activeRoundNo, local.endedAt, myR1.outcome.submitted],
  )

  const view = role === 'teacher' ? teacherView : studentView
  const setView = role === 'teacher' ? setTeacherView : setStudentView
  const nav = role === 'teacher' ? TEACHER_NAV : STUDENT_NAV
  const currentGate = gateOf(view)

  const goto = (id) => {
    const gate = gateOf(id)
    if (!gate.allowed) {
      say(gate.reason)
      return
    }
    setView(id)
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            <Network size={18} />
          </div>
          <span>Repair Relay</span>
        </div>
        <div className="top-actions">
          <span className="pill phase-pill">
            進行: {PHASES[state.teacherPhase]}（第{activeRoundNo}対話）
          </span>
          <div className="role" role="group" aria-label="役割の切り替え">
            <button
              type="button"
              className={role === 'teacher' ? 'active' : ''}
              aria-pressed={role === 'teacher'}
              onClick={() => {
                setRole('teacher')
                setTeacherView('dash')
              }}
            >
              教員
            </button>
            <button
              type="button"
              className={role === 'student' ? 'active' : ''}
              aria-pressed={role === 'student'}
              onClick={() => {
                setRole('student')
                setStudentView('waiting')
              }}
            >
              生徒
            </button>
          </div>
        </div>
      </header>

      <div className="shell">
        <aside>
          <p className="nav-label" id="nav-label">
            Network session
          </p>
          <nav className="nav" aria-labelledby="nav-label">
            {nav.map(([id, label, Icon]) => {
              const gate = gateOf(id)
              return (
                <button
                  key={id}
                  type="button"
                  className={view === id ? 'active' : ''}
                  aria-current={view === id ? 'page' : undefined}
                  disabled={!gate.allowed}
                  title={gate.allowed ? undefined : gate.reason}
                  onClick={() => goto(id)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{label}</span>
                  {!gate.allowed && <Lock size={13} aria-hidden="true" className="nav-lock" />}
                </button>
              )
            })}
          </nav>

          {nav.some(([id]) => !gateOf(id).allowed) && (
            <ul className="gate-notes">
              {nav
                .filter(([id]) => !gateOf(id).allowed)
                .map(([id, label]) => (
                  <li key={id}>
                    <b>{label}</b>
                    {gateOf(id).reason}
                  </li>
                ))}
            </ul>
          )}

          {role === 'student' && (
            <div className="seat-switch">
              <p className="nav-label">この端末の座席</p>
              <div className="role vertical" role="group" aria-label="端末の座席">
                {[
                  ['speaker', `話者 ${displayCode(activeRound.speaker_id)}`],
                  ['listener', `聞き手 ${displayCode(activeRound.listener_id)}`],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={seat === id ? 'active' : ''}
                    aria-pressed={seat === id}
                    onClick={() => setSeat(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="muted small">
                実際の授業では1台1人です。ここでは双方提出の状態機械を確かめるために切り替えられます。
              </p>
            </div>
          )}

          <div className="side-note">
            <strong>伝わらない、をつなぐ。</strong>
            <p>会話文は残さず、修復の出来事と結果だけを記録します。</p>
          </div>
        </aside>

        <main>
          {!currentGate.allowed ? (
            <>
              <Head eyebrow="LOCKED" title="まだ開けません。" text={currentGate.reason} />
              <EmptyState>{currentGate.reason}</EmptyState>
            </>
          ) : role === 'teacher' ? (
            <Teacher
              view={teacherView}
              state={state}
              resolved={resolved}
              resolvedR1={resolvedR1}
              push={push}
              say={say}
            />
          ) : (
            <Student
              view={studentView}
              seat={seat}
              round={activeRound}
              roundNo={activeRoundNo}
              task={task}
              meId={meId}
              local={local}
              resolved={activeResolved}
              myR1={myR1}
              myR2={myR2}
              relayPlan={relayPlan}
              state={state}
              push={push}
              say={say}
              setView={setStudentView}
              enterRound2={() => {
                setActiveRoundNo(2)
                setStudentView('waiting')
                say('第2対話へ入場しました')
              }}
              resetAll={() => {
                setLog(clearLog())
                setActiveRoundNo(1)
                say('この端末の記録を消去しました')
              }}
            />
          )}
        </main>
      </div>

      {/* C10: 900px 以下でもナビを失わない */}
      <nav className="bottom-tabs" aria-label="画面切り替え（モバイル）">
        {nav.map(([id, label, Icon]) => {
          const gate = gateOf(id)
          return (
            <button
              key={id}
              type="button"
              className={view === id ? 'active' : ''}
              aria-current={view === id ? 'page' : undefined}
              disabled={!gate.allowed}
              title={gate.allowed ? undefined : gate.reason}
              onClick={() => goto(id)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </button>
          )
        })}
      </nav>

      <div className="toast-region" role="status" aria-live="polite">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  )
}

/* ================================================================== */
/* 教師                                                                */
/* ================================================================== */

export function Teacher({ view, state, resolved, resolvedR1, push, say }) {
  if (view === 'pairs')
    return (
      <TeacherPairing
        state={state}
        resolvedR1={resolvedR1}
        say={say}
        onCommit={(plan) => push({ kind: 'pairing_commit', plan })}
      />
    )
  if (view === 'live') return <TeacherLive state={state} resolved={resolved} push={push} say={say} />
  if (view === 'review')
    return <TeacherReview state={state} resolved={resolved} push={push} say={say} />
  if (view === 'transfer') return <TeacherTransfer state={state} />
  return <TeacherDash resolved={resolved} />
}

function TeacherDash({ resolved }) {
  const cmp = useMemo(() => relayComparison(resolved), [resolved])
  const repairs = useMemo(() => repairTypeStats(resolved), [resolved])

  return (
    <>
      <Head
        eyebrow={`${session.class_id} · ${session.id}`}
        title="修復が、次の相手へ渡っていく。"
        text="学級投影は匿名集計のみ。個人名も配慮メモも出しません（RRN-FR-034 / §12）。"
      />

      <div className="grid">
        <Metric
          n={String(students.length / 2)}
          l="ペア"
          d={`在籍 ${students.length}名`}
          hint="禁止条件は絶対制約"
        />
        <Metric
          n={cmp.r1.suppressed ? '—' : pct(cmp.r1.successRate)}
          l="第1対話の成立率"
          d={cmp.r1.suppressed ? `${MIN_CELL}人未満のため非表示` : `${cmp.r1.n} 組が提出`}
          hint="全達成＋一部達成"
        />
        <Metric
          n={cmp.r2.suppressed ? '—' : pct(cmp.r2.successRate)}
          l="第2対話の成立率"
          d={cmp.r2.suppressed ? `${MIN_CELL}人未満のため非表示` : `${cmp.deltaPt >= 0 ? '+' : ''}${cmp.deltaPt} pt`}
          hint="別相手への再伝達"
        />
        <Metric
          n={String(cmp.events1 + cmp.events2)}
          l="修復イベント"
          d={`第1 ${cmp.events1} / 第2 ${cmp.events2} 回`}
          hint="多い＝失敗ではない（§12）"
        />

        <div className="card span7">
          <div className="card-head">
            <h2>修復タイプ別の押下数</h2>
            <span className="pill">匿名集計</span>
          </div>
          <BarChart
            rows={repairs.map((r) => ({ id: r.id, label: r.label_ja, count: r.count }))}
            caption="修復タイプ別の押下数"
            unit="回"
          />
          <div className="table-scroll">
            <table className="table">
              <caption className="visually-hidden">修復タイプ別の押下数と成立率</caption>
              <thead>
                <tr>
                  <th scope="col">修復タイプ</th>
                  <th scope="col">押下</th>
                  <th scope="col">使ったラウンド</th>
                  <th scope="col">その成立率</th>
                </tr>
              </thead>
              <tbody>
                {repairs.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">
                      {r.label_ja}
                      <span className="row-sub">{r.label_en}</span>
                    </th>
                    <td>{r.count} 回</td>
                    <td>{r.rounds} 組</td>
                    <td>{r.suppressed ? `${MIN_CELL}組未満のため非表示` : pct(r.successRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card span5">
          <div className="card-head">
            <h2>第1 → 第2 の変化</h2>
            <StatusTag tone={cmp.deltaPt >= 0 ? 'ok' : 'alert'}>
              {cmp.deltaPt >= 0 ? '+' : ''}
              {cmp.deltaPt} pt
            </StatusTag>
          </div>
          <div className="list">
            {[
              ['成立率', pct(cmp.r1.successRate), pct(cmp.r2.successRate)],
              ['全達成率', pct(cmp.r1.fullRate), pct(cmp.r2.fullRate)],
              ['必須情報の平均一致', pct(cmp.r1.meanMatch), pct(cmp.r2.meanMatch)],
              ['話者と結果の一致', pct(cmp.agree1), pct(cmp.agree2)],
            ].map(([label, a, b]) => (
              <div className="row" key={label}>
                <div className="row-title">{label}</div>
                <b>
                  {a} → {b}
                </b>
              </div>
            ))}
          </div>
          <p className="muted">
            提出済みの組だけで算出しています（第1 {cmp.r1.n} 組 / 第2 {cmp.r2.n} 組）。
          </p>
        </div>
      </div>
    </>
  )
}

function TeacherLive({ state, resolved, push, say }) {
  const phase = state.teacherPhase
  const roundNo = PHASE_ROUND_OPEN[phase] ?? 1
  const list = resolved.filter((r) => r.round.round_no === roundNo)

  const stateOf = (r) => {
    if (r.outcome.submitted) return { tone: 'ok', label: '提出済み' }
    if (r.speakerReport || r.listenerReport) return { tone: 'warn', label: '片方だけ提出' }
    if (r.events.length > 0) return { tone: 'neutral', label: '実施中' }
    return { tone: 'neutral', label: '待機' }
  }

  const counts = list.reduce((acc, r) => {
    const k = stateOf(r).label
    acc[k] = (acc[k] || 0) + 1
    return acc
  }, {})

  return (
    <>
      <Head
        eyebrow={`ROUND ${roundNo} · LIVE`}
        title="会話は人に。記録は最小限に。"
        text="文章入力なしで、20ペアの状態と修復イベントだけを見守ります。"
      />

      <div className="card span12">
        <div className="card-head">
          <h2>授業フェーズ</h2>
          <span className="pill">
            phase {phase} / roundNo {roundNo}（別々の値として管理）
          </span>
        </div>
        <div className="flow" role="group" aria-label="授業フェーズの切り替え">
          {PHASES.map((p, i) => (
            <button
              key={p}
              type="button"
              className={'flow-step ' + (i === phase ? 'now' : i < phase ? 'done' : '')}
              aria-pressed={i === phase}
              onClick={() => {
                push({ kind: 'teacher_phase', phase: i })
                say(`「${p}」へ切り替えました`)
              }}
            >
              <span className="flow-no" aria-hidden="true">
                {i}
              </span>
              {p}
            </button>
          ))}
        </div>
      </div>

      <div className="grid" style={{ marginTop: 16 }}>
        {[
          ['待機', '未着手のペア'],
          ['実施中', 'イベント記録あり'],
          ['片方だけ提出', '相手の提出待ち'],
          ['提出済み', '判定が確定'],
        ].map(([label, hint]) => (
          <Metric key={label} n={String(counts[label] || 0)} l={label} d={hint} />
        ))}

        <div className="card span12">
          <div className="card-head">
            <h2>ペアの状態（色と文字の両方で表示）</h2>
            <span className="pill">
              紙運用 {students.filter((s) => s.device_mode !== 'device').length} 名
            </span>
          </div>
          <div className="pair-list">
            {list.map((r) => {
              const st = stateOf(r)
              return (
                <div className="pair-row" key={r.round.id}>
                  <span className="pill">PAIR {String(r.round.pair_no).padStart(2, '0')}</span>
                  <span className="pair-name">
                    <b>{displayCode(r.round.speaker_id)}</b>
                    <span className="row-sub">話者</span>
                  </span>
                  <span className="pair-arrow" aria-hidden="true">
                    →
                  </span>
                  <span className="pair-name">
                    <b>{displayCode(r.round.listener_id)}</b>
                    <span className="row-sub">聞き手</span>
                  </span>
                  <span className="pair-reason">
                    <StatusTag tone={st.tone}>{st.label}</StatusTag>
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </>
  )
}

function TeacherReview({ state, resolved, push, say }) {
  const queue = useMemo(() => reviewQueue(resolved, state, 10), [resolved, state])

  return (
    <>
      <Head
        eyebrow="REVIEW QUEUE"
        title="見るべき10件だけ。"
        text="食い違い・2回連続不成立・AI低信頼に絞り、重要度順に最大10件（RRN-FR-032・033）。"
      />
      <div className="card span12">
        {queue.length === 0 ? (
          <EmptyState>確認すべきラウンドはありません。授業後レビューは完了です。</EmptyState>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <caption className="visually-hidden">教師確認キュー</caption>
              <thead>
                <tr>
                  <th scope="col">ペア</th>
                  <th scope="col">検出</th>
                  <th scope="col">内容</th>
                  <th scope="col">機械判定</th>
                  <th scope="col">教師の確定</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((q) => (
                  <tr key={`${q.r.round.id}-${q.kind}`}>
                    <th scope="row">
                      R{q.r.round.round_no} · PAIR {String(q.r.round.pair_no).padStart(2, '0')}
                    </th>
                    <td>
                      <StatusTag tone={q.priority <= 2 ? 'alert' : 'warn'}>{q.kind}</StatusTag>
                    </td>
                    <td>{q.detail}</td>
                    <td>
                      {statusFull(q.r.outcome.status)}（{q.r.outcome.hit}/{q.r.outcome.total}）
                    </td>
                    <td>
                      <div className="review-actions">
                        <label className="visually-hidden" htmlFor={`ov-${q.r.round.id}`}>
                          上書きする判定
                        </label>
                        <select
                          id={`ov-${q.r.round.id}`}
                          value={state.overrides[q.r.round.id]?.status ?? ''}
                          onChange={(e) => {
                            push({
                              kind: 'teacher_override',
                              roundId: q.r.round.id,
                              status: e.target.value,
                            })
                            say('教師判定を記録しました（機械判定は残ります）')
                          }}
                        >
                          <option value="">上書きしない</option>
                          {statusOptions.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label_ja}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => {
                            push({ kind: 'review_done', roundId: q.r.round.id })
                            say('確認済みにしました')
                          }}
                        >
                          確認済み
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted">
          教師の上書きは別レコードとして保存し、決定論的な機械判定を書き換えません（§7）。
        </p>
      </div>
    </>
  )
}

function TeacherTransfer({ state }) {
  const t = useMemo(() => transferSummary(state), [state])
  const rows = [
    ['支援なしで成功', t.success_unsupported],
    ['支援ありで成功', t.success_supported],
    ['再発', t.relapse],
    ['未実施・繰越', t.pending],
  ]

  return (
    <>
      <Head
        eyebrow="DELAYED TRANSFER"
        title="当日成功とは、分けて見る。"
        text={`${session.transfer_offsets_days.join('日後・')}日後の別話題・支援なし課題の結果です（RRN-AC-010）。`}
      />
      <div className="card span12">
        <BarChart
          rows={rows.map(([label, count], i) => ({ id: String(i), label, count }))}
          caption="遅延転移の結果分布"
          unit="件"
        />
        <div className="table-scroll">
          <table className="table">
            <caption className="visually-hidden">遅延転移の結果集計</caption>
            <thead>
              <tr>
                <th scope="col">結果</th>
                <th scope="col">件数</th>
                <th scope="col">割合</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, n]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{n} 件</td>
                  <td>{pct(n / Math.max(1, t.total))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          未実施は失敗ではなく繰越として扱います。都合のよい完了者だけで判断しません（§15）。
        </p>
      </div>
    </>
  )
}

/* ================================================================== */
/* 生徒                                                                */
/* ================================================================== */

export function Student({
  view,
  seat,
  round,
  roundNo,
  task,
  meId,
  local,
  resolved,
  myR1,
  myR2,
  relayPlan,
  state,
  push,
  say,
  setView,
  enterRound2,
  resetAll,
}) {
  if (view === 'dialogue')
    return (
      <StudentDialogue
        round={round}
        task={task}
        meId={meId}
        local={local}
        session={session}
        say={say}
        onStart={() => {
          push({ kind: 'dialogue_start', roundId: round.id })
          say('対話を始めました')
        }}
        onEnd={() => {
          push({ kind: 'dialogue_end', roundId: round.id })
          setView('report')
        }}
        onRepair={(eventType) =>
          push({
            kind: 'repair_event',
            roundId: round.id,
            eventId: `${round.id}-${meId}-${Date.now()}`,
            studentId: meId,
            eventType,
            source: 'device',
          })
        }
        onRetract={(targetId) =>
          push({ kind: 'repair_retract', roundId: round.id, targetId })
        }
      />
    )

  if (view === 'report')
    return (
      <StudentReport
        seat={seat}
        round={round}
        task={task}
        resolved={resolved}
        meId={meId}
        say={say}
        onSubmit={(payload) =>
          push({
            kind: seat === 'speaker' ? 'speaker_report' : 'listener_report',
            roundId: round.id,
            version: 1,
            payload,
          })
        }
      />
    )

  if (view === 'relay')
    return (
      <StudentRelay
        r1={myR1}
        r2={myR2}
        task={task}
        relayPlan={relayPlan}
        accepted={state.relay}
        replanDone={roundState(state, myR1.round.id).replanDone}
        onReplanDone={() => {
          push({ kind: 'replan_done', roundId: myR1.round.id })
          say('紙の再計画を記録しました')
        }}
        onAccept={(assignment) => push({ kind: 'relay_accept', assignment })}
        onEnterRound2={enterRound2}
      />
    )

  if (view === 'transfer')
    return <StudentTransfer state={state} push={push} say={say} resetAll={resetAll} />

  return (
    <StudentWaiting
      seat={seat}
      round={round}
      roundNo={roundNo}
      task={task}
      meId={meId}
      setView={setView}
    />
  )
}

/** §9.4 生徒待機: 相手・役割・紙カード番号だけ。秘密情報は端末に出さない。 */
function StudentWaiting({ seat, round, roundNo, task, meId, setView }) {
  const card = seat === 'speaker' ? task.card_a : task.card_b
  return (
    <>
      <Head
        eyebrow={`ROUND ${roundNo} · PAIR ${String(round.pair_no).padStart(2, '0')}`}
        title={seat === 'speaker' ? 'あなたは、話者。' : 'あなたは、聞き手。'}
        text="紙のカードを読んで準備します。端末には課題の中身を出しません。"
      />
      <div className="grid">
        <div className="card span7">
          <div className="paper-box left">
            <div className="paper-icon" aria-hidden="true">
              <Network />
            </div>
            <h2>紙カード {card.card_code}</h2>
            <p className="muted">{task.title}</p>
            <ul className="paper-todo">
              <li>
                <b>伝えるべき情報</b>
                <span className="row-sub">
                  必須伝達要素は {task.required_facts.length} 件です。番号だけ紙で確認します。
                </span>
              </li>
              <li>
                <b>予想される難所</b>
                <span className="row-sub">
                  禁止語（{task.banned_words.join(', ')}）を使わずにどう言うかを紙に書きます。
                </span>
              </li>
              <li>
                <b>言い換え候補</b>
                <span className="row-sub">端末での検索・翻訳はしません。</span>
              </li>
            </ul>
          </div>
        </div>
        <div className="card span5">
          <span className="pill">YOUR PARTNER</span>
          <div className="big-number" style={{ fontSize: 40, marginTop: 18 }}>
            {displayCode(seat === 'speaker' ? round.listener_id : round.speaker_id)}
          </div>
          <p className="muted">
            あなた {displayCode(meId)} · {seat === 'speaker' ? '話者' : '聞き手'} ·{' '}
            {round.changed_condition === 'listener_changed' ? '聞き手を交代した回' : '第1対話'}
          </p>
          <button type="button" className="primary full" onClick={() => setView('dialogue')}>
            対話イベント画面へ
          </button>
        </div>
      </div>
    </>
  )
}

/** C8 遅延転移: 本人の due 一覧・結果入力・欠席繰越。 */
function StudentTransfer({ state, push, say, resetAll }) {
  const mine = transferAttempts
    .filter((t) => t.student_id === ME_ID)
    .map((t) => ({ ...t, ...(state.transfers[t.id] ?? {}) }))

  return (
    <>
      <Head
        eyebrow="MY TRANSFER"
        title="一週間あとの、別の話題で。"
        text="紙で準備して支援なしで実施し、結果だけをここに入力します（RRN-AC-010）。"
      />
      <div className="card span12">
        <div className="list">
          {mine.map((t) => (
            <div className="transfer-row" key={t.id}>
              <div>
                <div className="row-title">
                  期限 {t.due_date} · 課題 {t.new_topic_id}
                  {t.carried_over_from && `（${t.carried_over_from} から繰越）`}
                </div>
                <div className="row-sub">
                  支援 {t.support_allowed ? 'あり' : 'なし'} ／ 現在:{' '}
                  {TRANSFER_CHOICES.find((c) => c.id === t.outcome)?.label ?? t.outcome}
                </div>
              </div>
              <div className="choice-row">
                {TRANSFER_CHOICES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={'chip ' + (t.outcome === c.id ? 'on' : '')}
                    aria-pressed={t.outcome === c.id}
                    onClick={() => {
                      push({
                        kind: 'transfer_result',
                        attemptId: t.id,
                        outcome: c.id,
                        dueDate: t.due_date,
                      })
                      say(`${c.label} を記録しました`)
                    }}
                  >
                    <span aria-hidden="true">{t.outcome === c.id ? '●' : '○'}</span>
                    {c.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    const next = new Date(`${t.due_date}T00:00:00+09:00`)
                    next.setDate(next.getDate() + 7)
                    push({
                      kind: 'transfer_result',
                      attemptId: t.id,
                      outcome: 'pending',
                      dueDate: next.toISOString().slice(0, 10),
                      carriedFrom: t.due_date,
                    })
                    say('欠席のため次回へ繰り越しました')
                  }}
                >
                  欠席・未実施 → 繰越
                </button>
              </div>
            </div>
          ))}
        </div>
        <p className="muted">
          修復回数の多さは失敗ではありません。回数を能力順位や成績へ自動変換しません（§12）。
        </p>
      </div>

      <div className="card span12" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2>動作確認用</h2>
          <span className="pill">
            記録している修復タイプ {repairTypesOrdered.length} 種
          </span>
        </div>
        <button type="button" className="ghost" onClick={resetAll}>
          <RotateCcw size={15} aria-hidden="true" /> この端末の記録を消去する
        </button>
      </div>
    </>
  )
}
