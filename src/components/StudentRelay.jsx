import { ArrowRight, FilePenLine, Shuffle } from 'lucide-react'
import { Head, StatusTag } from './ui.jsx'
import { displayCode, repairTypesOrdered } from '../lib/data.js'
import { statusFull, statusTone } from '../lib/scoring.js'

/**
 * リレー画面（§9.7・9.8 / RRN-FR-020〜022・025）。
 *
 * 1. 第1対話の結果が確定してから、次の相手・役割・変更条件を返す
 * 2. 第1対話の文はここに出さない。紙で言い換えを作るための問いだけを出す（RRN-FR-022）
 * 3. 紙の再計画を終えてから第2対話へ入場できる
 * 4. 第2対話が終わったら第1↔第2を並べて比較する（RRN-FR-025）
 */
export default function StudentRelay({
  r1,
  r2,
  task,
  relayPlan,
  accepted,
  onAccept,
  onReplanDone,
  onEnterRound2,
  replanDone,
}) {
  if (!r1.outcome.submitted) {
    return (
      <>
        <Head
          eyebrow="RELAY"
          title="まだ、リレーできません。"
          text="第1対話の結果が双方の提出で確定してから、次の相手を決めます。"
        />
        <div className="card">
          <p className="muted">
            話者と聞き手の両方が結果を提出すると、必須情報の一致率から成立・不成立が決まり、
            不成立または低確信のペアが優先的に別の相手へ回されます（RRN-FR-020）。
          </p>
        </div>
      </>
    )
  }

  const missed = task.required_facts.filter(
    (f) => !(r1.listenerReport.understood_facts || []).includes(f.id),
  )
  const assignment = accepted || relayPlan

  return (
    <>
      <Head
        eyebrow="RELAY ASSIGNMENT"
        title="同じ意味を、別の相手へ。"
        text="伝える中核の意味は変えません。相手と条件だけを変えて、もう一度伝えます。"
      />

      <div className="grid">
        <div className="card span5">
          <div className="card-head">
            <h2>第1対話の結果</h2>
            <StatusTag tone={statusTone(r1.outcome.status)}>
              {statusFull(r1.outcome.status)}
            </StatusTag>
          </div>
          <div className="big-number">
            {r1.outcome.hit} / {r1.outcome.total}
          </div>
          <p className="muted">必須情報の一致 {Math.round(r1.outcome.fact_match_score * 100)}%</p>
        </div>

        <div className="card span7">
          <div className="card-head">
            <h2>次の相手・役割・変更条件</h2>
            <span className="pill">
              <Shuffle size={12} aria-hidden="true" /> RRN-FR-021 / FR-023
            </span>
          </div>
          {assignment ? (
            <div className="list">
              <div className="row">
                <div className="row-title">次の聞き手</div>
                <b>{displayCode(assignment.listener_id)}</b>
              </div>
              <div className="row">
                <div className="row-title">あなたの役割</div>
                <b>話者のまま（中核の意味は変えない）</b>
              </div>
              <div className="row">
                <div className="row-title">変更する条件</div>
                <b>聞き手を交代</b>
              </div>
            </div>
          ) : (
            <p className="muted">編成を計算中です。</p>
          )}
          {assignment && (
            <>
              <p className="muted">{assignment.algorithm_reason}</p>
              <div className="notice">追加の制約: {task.relay_variant}</div>
            </>
          )}
        </div>

        <div className="card span12">
          <div className="card-head">
            <h2>紙で再計画する</h2>
            <span className="pill">画面には改善文を出しません</span>
          </div>
          <div className="paper-box left">
            <div className="paper-icon" aria-hidden="true">
              <FilePenLine />
            </div>
            <b>届かなかった必須情報</b>
            <ul className="paper-todo">
              {missed.length === 0 ? (
                <li>
                  <b>すべて届きました</b>
                  <span className="row-sub">
                    次は条件が変わります。同じ説明が通用するとは限りません。
                  </span>
                </li>
              ) : (
                missed.map((f) => (
                  <li key={f.id}>
                    <b>
                      {f.id} · {f.label}
                    </b>
                    <span className="row-sub">
                      この情報を、別の語・別の順番でどう言い直すかを紙に書く。
                    </span>
                  </li>
                ))
              )}
            </ul>
            <b>紙に書く問い</b>
            <ol className="paper-todo">
              <li>
                <b>何を変えるか</b>
                <span className="row-sub">語を変えるのか、順番を変えるのか、例を足すのか。</span>
              </li>
              <li>
                <b>どこで確認するか</b>
                <span className="row-sub">
                  相手が分かっているかを確かめる質問を、どのタイミングで入れるか。
                </span>
              </li>
              <li>
                <b>使う修復</b>
                <span className="row-sub">
                  {repairTypesOrdered.map((t) => t.label_ja).join(' / ')} のどれを準備するか。
                </span>
              </li>
            </ol>
          </div>

          <div className="confirm-actions">
            <button
              type="button"
              className="ghost"
              disabled={replanDone}
              onClick={onReplanDone}
            >
              {replanDone ? '再計画は記録済み' : '紙の再計画が終わった'}
            </button>
            <button
              type="button"
              className="primary"
              disabled={!replanDone || !assignment}
              onClick={() => {
                if (!accepted) onAccept(assignment)
                onEnterRound2()
              }}
            >
              第2対話へ入場 <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
          {!replanDone && (
            <p className="muted" aria-live="polite">
              紙の再計画を終えるまで第2対話へ進めません（RRN-FR-022）。
            </p>
          )}
        </div>

        {r2 && r2.outcome.submitted && (
          <div className="card span12">
            <div className="card-head">
              <h2>第1対話と第2対話の比較</h2>
              <span className="pill">RRN-FR-025</span>
            </div>
            <div className="table-scroll">
              <table className="table">
                <caption className="visually-hidden">第1対話と第2対話の比較</caption>
                <thead>
                  <tr>
                    <th scope="col">項目</th>
                    <th scope="col">第1対話</th>
                    <th scope="col">第2対話</th>
                    <th scope="col">変化</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">判定</th>
                    <td>{statusFull(r1.outcome.status)}</td>
                    <td>{statusFull(r2.outcome.status)}</td>
                    <td>—</td>
                  </tr>
                  <tr>
                    <th scope="row">必須情報の一致</th>
                    <td>
                      {r1.outcome.hit} / {r1.outcome.total}
                    </td>
                    <td>
                      {r2.outcome.hit} / {r2.outcome.total}
                    </td>
                    <td>
                      {r2.outcome.hit - r1.outcome.hit >= 0 ? '+' : ''}
                      {r2.outcome.hit - r1.outcome.hit} 件
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">修復イベント</th>
                    <td>{countPresses(r1)} 回</td>
                    <td>{countPresses(r2)} 回</td>
                    <td>
                      {countPresses(r2) - countPresses(r1) >= 0 ? '+' : ''}
                      {countPresses(r2) - countPresses(r1)} 回
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">話者の見立てと結果</th>
                    <td>{agreeLabel(r1.outcome.agreement_state)}</td>
                    <td>{agreeLabel(r2.outcome.agreement_state)}</td>
                    <td>—</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="muted">
              修復回数の増減は良し悪しではありません。伝わった必須情報の数と合わせて読みます（§12）。
            </p>
          </div>
        )}
      </div>
    </>
  )
}

function countPresses(r) {
  return r.events.reduce((s, e) => s + (e.presses || 1), 0)
}

function agreeLabel(state) {
  return (
    {
      agreement_match: '一致',
      agreement_speaker_optimistic: '食い違い（話者が楽観）',
      agreement_speaker_pessimistic: '食い違い（話者が悲観）',
      agreement_pending: '提出待ち',
    }[state] || state
  )
}
