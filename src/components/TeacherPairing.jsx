import { useMemo, useState } from 'react'
import { ArrowRight, ShieldAlert, Shuffle } from 'lucide-react'
import { EmptyState, Head, StatusTag } from './ui.jsx'
import { displayCode, pairingConstraints, session, students } from '../lib/data.js'
import { planPairing, validatePairs } from '../lib/pairing.js'

/**
 * 編成確認（§9.2 / §10.1 / RRN-FR-003・004・023・024）。
 *
 * 優先順位は pairing.js が持つ。この画面は「結果と理由を見せて、教師が確定する」だけ。
 * 厳格条件で組めないときは勝手に禁止条件を破らず、候補2案と理由を出す。
 */
export default function TeacherPairing({ state, resolvedR1, onCommit, say }) {
  const [roundNo, setRoundNo] = useState(1)
  const [seedBump, setSeedBump] = useState(0)

  const committedR1 = state.pairingPlan?.round_no === 1 ? state.pairingPlan.pairs : null

  /** 第1ラウンドの編成（確定済みがあればそれ、無ければモックのラウンド1）。 */
  const basePairs = useMemo(() => {
    if (committedR1) return committedR1
    return resolvedR1.map((r) => ({
      pair_no: r.round.pair_no,
      speaker_id: r.round.speaker_id,
      listener_id: r.round.listener_id,
    }))
  }, [committedR1, resolvedR1])

  const failedSpeakers = useMemo(
    () =>
      resolvedR1
        .filter((r) => r.outcome.submitted && r.outcome.status === 'not_conveyed')
        .map((r) => r.round.speaker_id),
    [resolvedR1],
  )

  const result = useMemo(() => {
    const opts = {
      students,
      constraints: pairingConstraints,
      seed: session.pairing_seed + seedBump,
      roundNo,
    }
    if (roundNo === 2) {
      const fixedRoles = {}
      for (const p of basePairs) {
        fixedRoles[p.speaker_id] = 'speaker'
        fixedRoles[p.listener_id] = 'listener'
      }
      return planPairing({
        ...opts,
        fixedRoles,
        history: basePairs.map((p) => [p.speaker_id, p.listener_id].sort().join('|')),
        failedSpeakers,
        roleCounts: Object.fromEntries(basePairs.map((p) => [p.speaker_id, 1])),
      })
    }
    return planPairing(opts)
  }, [roundNo, seedBump, basePairs, failedSpeakers])

  const plan = result.plan
  const violations = plan ? validatePairs(plan.pairs, pairingConstraints) : []
  const committed = state.pairingPlan?.round_no === roundNo

  return (
    <>
      <Head
        eyebrow="PAIRING PREVIEW"
        title={`${students.length}名を、${students.length / 2}組へ。`}
        text="安全・配慮上の禁止条件を絶対制約として、未交換・役割均衡の順に評価します。同点は固定seedで再現可能に決めます（§10.1）。"
        actions={
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setSeedBump((n) => n + 1)
              say('別のseedで再計算しました')
            }}
          >
            <Shuffle size={15} aria-hidden="true" /> seedを変えて再計算
          </button>
        }
      />

      <div className="card span12">
        <div className="tabs" role="group" aria-label="ラウンドの切り替え">
          {[1, 2].map((n) => (
            <button
              key={n}
              type="button"
              className={roundNo === n ? 'active' : ''}
              aria-pressed={roundNo === n}
              onClick={() => setRoundNo(n)}
            >
              第{n}対話の編成
            </button>
          ))}
          <span className="pill">
            禁止 {pairingConstraints.filter((c) => c.type === 'forbidden').length} 件 / 配慮{' '}
            {pairingConstraints.filter((c) => c.type === 'consideration').length} 件 / 既交換{' '}
            {pairingConstraints.filter((c) => c.type === 'past_pair').length} 件
          </span>
        </div>

        {result.strictFailed ? (
          <div className="alt-plans">
            <div className="notice alert">
              <ShieldAlert size={15} aria-hidden="true" />
              全条件を満たす編成が見つかりませんでした。禁止条件は破らず、候補を提示します（RRN-FR-024）。
            </div>
            {result.alternatives.length === 0 ? (
              <EmptyState>候補も見つかりません。禁止条件の見直しが必要です。</EmptyState>
            ) : (
              result.alternatives.map((alt) => (
                <div className="card alt" key={alt.level}>
                  <div className="card-head">
                    <h2>{alt.label}</h2>
                    <span className="pill">{alt.pairs.length} 組</span>
                  </div>
                  <p className="muted">{alt.relaxed}</p>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      onCommit({ round_no: roundNo, level: alt.level, pairs: alt.pairs })
                      say(`${alt.label} で確定しました`)
                    }}
                  >
                    この候補で確定
                  </button>
                </div>
              ))
            )}
          </div>
        ) : (
          <>
            <div className="pair-list">
              {plan.pairs.map((p) => (
                <div className="pair-row" key={p.pair_no}>
                  <span className="pill">PAIR {String(p.pair_no).padStart(2, '0')}</span>
                  <span className="pair-name">
                    <b>{displayCode(p.speaker_id)}</b>
                    <span className="row-sub">話者</span>
                  </span>
                  <ArrowRight size={15} aria-hidden="true" className="pair-arrow" />
                  <span className="pair-name">
                    <b>{displayCode(p.listener_id)}</b>
                    <span className="row-sub">聞き手</span>
                  </span>
                  <span className="pair-reason row-sub">{p.algorithm_reason}</span>
                </div>
              ))}
            </div>

            <div className="card-head" style={{ marginTop: 18 }}>
              <p className="muted">{plan.reason}</p>
              <StatusTag tone={violations.length === 0 ? 'ok' : 'alert'}>
                {violations.length === 0 ? '制約違反なし' : `${violations.length} 件の違反`}
              </StatusTag>
            </div>
            {violations.length > 0 && (
              <ul className="gate-notes">
                {violations.map((v, i) => (
                  <li key={`${v.pair_no}-${i}`}>
                    <b>PAIR {String(v.pair_no).padStart(2, '0')}</b>
                    {v.message}
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              className="primary full"
              disabled={violations.some((v) => v.level === 'forbidden') || committed}
              onClick={() => {
                onCommit({ round_no: roundNo, level: plan.level, pairs: plan.pairs })
                say(`第${roundNo}対話の編成を確定しました`)
              }}
            >
              {committed ? '確定済み' : 'この編成で確定'}
            </button>
            <p className="muted">
              確定後も教師が手動で組み替えられます。配慮メモは生徒画面・集計・AIへ送りません（§12）。
            </p>
          </>
        )}
      </div>
    </>
  )
}
