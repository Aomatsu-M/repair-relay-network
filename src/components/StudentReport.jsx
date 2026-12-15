import { useState } from 'react'
import { EyeOff, Lock } from 'lucide-react'
import { ConfidenceScale, Head, StatusTag } from './ui.jsx'
import { causeCategories, displayCode, repairTypesOrdered } from '../lib/data.js'
import { statusFull, statusTone } from '../lib/scoring.js'

const MAX_CAUSE = 60 // RRN-FR-015

const EXPECTED_CHOICES = [
  { id: 'full', label: 'すべて伝わったと思う' },
  { id: 'partial', label: '一部は伝わったと思う' },
  { id: 'none', label: 'ほとんど伝わらなかったと思う' },
]

/**
 * 独立結果入力（§9.6 / RRN-FR-012・013・014）。
 *
 * 話者用と聞き手用を分離し、双方の提出が揃うまで相手の回答を一切表示しない。
 * 成功判定は必須情報IDの一致で決定論的に行うため、この画面では「達成」を自己申告させない。
 */
export default function StudentReport({ seat, round, task, resolved, meId, onSubmit, say }) {
  const mine = seat === 'speaker' ? resolved.speakerReport : resolved.listenerReport
  const theirs = seat === 'speaker' ? resolved.listenerReport : resolved.speakerReport
  const both = !!(resolved.speakerReport && resolved.listenerReport)

  if (mine) {
    return (
      <ReportResult
        seat={seat}
        round={round}
        task={task}
        resolved={resolved}
        both={both}
        theirs={theirs}
      />
    )
  }

  return seat === 'speaker' ? (
    <SpeakerForm task={task} round={round} meId={meId} onSubmit={onSubmit} say={say} />
  ) : (
    <ListenerForm task={task} round={round} meId={meId} onSubmit={onSubmit} say={say} />
  )
}

/* ------------------------------------------------------------------ */

function SpeakerForm({ task, round, meId, onSubmit, say }) {
  const [expected, setExpected] = useState('')
  const [difficult, setDifficult] = useState('')
  const [repairs, setRepairs] = useState([])
  const [confidence, setConfidence] = useState(0)
  const [cause, setCause] = useState('')
  const [category, setCategory] = useState('')
  const [sending, setSending] = useState(false)

  const toggle = (id) =>
    setRepairs((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const ready = expected !== '' && confidence > 0 && difficult !== ''

  const submit = () => {
    if (!ready || sending) return // 多重押下を防ぐ
    setSending(true)
    onSubmit({
      id: `${round.id}-SR`,
      round_id: round.id,
      student_id: meId,
      expected_success: expected,
      difficult_element: difficult === 'none' ? null : difficult,
      repair_types: repairs,
      confidence,
      short_cause: cause.trim() ? cause.trim().slice(0, MAX_CAUSE) : null,
      cause_category_id: category || null,
      // AI は使わない。分類が付かなければ未分類のまま教師確認へ回る（RRN-AC-007）
      ai_candidate: null,
      submitted_at: new Date().toISOString(),
    })
    say('話者の回答を確定しました。相手の提出が揃うまで結果は出ません')
  }

  return (
    <>
      <Head
        eyebrow="SPEAKER · PRIVATE"
        title="相手の回答は、まだ見えません。"
        text="達成／未達は自己申告ではなく、聞き手が受け取った必須情報の一致で機械的に決めます。"
      />
      <div className="card">
        <fieldset className="field">
          <legend>相手にはどこまで伝わったと思う？（あなたの見立て）</legend>
          <div className="option-grid three" role="radiogroup" aria-label="伝達の見立て">
            {EXPECTED_CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={expected === c.id}
                className={'option ' + (expected === c.id ? 'on' : '')}
                onClick={() => setExpected(c.id)}
              >
                <span className="option-mark" aria-hidden="true">
                  {expected === c.id ? '●' : '○'}
                </span>
                {c.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="field">
          <label htmlFor="difficult-select">いちばん難しかった必須情報</label>
          <select
            id="difficult-select"
            value={difficult}
            onChange={(e) => setDifficult(e.target.value)}
            required
          >
            <option value="">選んでください</option>
            {task.required_facts.map((f) => (
              <option key={f.id} value={f.id}>
                {f.id} · {f.label}
              </option>
            ))}
            <option value="none">特になし</option>
          </select>
        </div>

        <fieldset className="field">
          <legend>使った修復（複数可）</legend>
          <div className="check-grid">
            {repairTypesOrdered.map((t) => (
              <label key={t.id} className="check" htmlFor={`sp-${t.id}`}>
                <input
                  id={`sp-${t.id}`}
                  type="checkbox"
                  checked={repairs.includes(t.id)}
                  onChange={() => toggle(t.id)}
                />
                <span>
                  <b>{t.label_ja}</b>
                  <span className="row-sub">{t.label_en}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <ConfidenceScale
          id="speaker-confidence"
          label="この見立てへの確信度（1〜4）"
          value={confidence}
          onChange={setConfidence}
        />

        <div className="field">
          <label htmlFor="cause-text">うまくいかなかった原因（任意 · {MAX_CAUSE}字以内）</label>
          <textarea
            id="cause-text"
            rows="2"
            maxLength={MAX_CAUSE}
            value={cause}
            onChange={(e) => setCause(e.target.value)}
            placeholder="会話全文は書きません。原因だけを短く。"
          />
          <p className="muted" aria-live="polite">
            {cause.length} / {MAX_CAUSE} 字
          </p>
        </div>

        <div className="field">
          <label htmlFor="cause-category">原因のカテゴリ（自分で選ぶ · 任意）</label>
          <select
            id="cause-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">選ばない（未分類のまま先生が確認）</option>
            {causeCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label_ja}
              </option>
            ))}
          </select>
        </div>

        <div className="notice">
          <Lock size={15} aria-hidden="true" />
          確定すると相手の提出を待ちます。改善文はアプリが出しません。紙で考えます。
        </div>

        <button type="button" className="primary" disabled={!ready || sending} onClick={submit}>
          回答を確定
        </button>
        {!ready && (
          <p className="muted" aria-live="polite">
            見立て・難しかった必須情報・確信度を選ぶと確定できます。
          </p>
        )}
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */

function ListenerForm({ task, round, meId, onSubmit, say }) {
  const [facts, setFacts] = useState([])
  const [confidence, setConfidence] = useState(0)
  const [requested, setRequested] = useState([])
  const [sending, setSending] = useState(false)

  const toggleFact = (id) =>
    setFacts((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  const toggleReq = (id) =>
    setRequested((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const ready = confidence > 0

  const submit = () => {
    if (!ready || sending) return // 多重押下を防ぐ
    setSending(true)
    onSubmit({
      id: `${round.id}-LR`,
      round_id: round.id,
      student_id: meId,
      understood_facts: facts,
      confidence,
      repair_requested_types: requested,
      submitted_at: new Date().toISOString(),
    })
    say('聞き手の回答を確定しました')
  }

  return (
    <>
      <Head
        eyebrow="LISTENER · PRIVATE"
        title="分かったふりを、しない。"
        text="受け取れた情報だけにチェックを入れます。話者の回答は見えません。"
      />
      <div className="card">
        <fieldset className="field">
          <legend>受け取れた情報にだけチェック（{task.required_facts.length} 件中）</legend>
          <div className="check-grid">
            {task.required_facts.map((f) => (
              <label key={f.id} className="check" htmlFor={`lf-${f.id}`}>
                <input
                  id={`lf-${f.id}`}
                  type="checkbox"
                  checked={facts.includes(f.id)}
                  onChange={() => toggleFact(f.id)}
                />
                <span>
                  <b>{f.id}</b>
                  <span className="row-sub">{f.label}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="muted">
            自信がないものはチェックしないでください。一致率で判定するため、当てずっぽうは結果を歪めます。
          </p>
        </fieldset>

        <ConfidenceScale
          id="listener-confidence"
          label="受け取った内容への確信度（1〜4）"
          value={confidence}
          onChange={setConfidence}
        />

        <fieldset className="field">
          <legend>相手に求めた修復（複数可・任意）</legend>
          <div className="check-grid">
            {repairTypesOrdered.map((t) => (
              <label key={t.id} className="check" htmlFor={`lr-${t.id}`}>
                <input
                  id={`lr-${t.id}`}
                  type="checkbox"
                  checked={requested.includes(t.id)}
                  onChange={() => toggleReq(t.id)}
                />
                <span>
                  <b>{t.label_ja}</b>
                  <span className="row-sub">{t.label_en}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="notice">
          聞き取れなかったことは、あなたの能力の評価にはなりません。話者の説明不足かもしれません。
        </div>

        <button type="button" className="primary" disabled={!ready || sending} onClick={submit}>
          回答を確定
        </button>
        {!ready && (
          <p className="muted" aria-live="polite">
            確信度を選ぶと確定できます（1件もチェックしない選択も有効です）。
          </p>
        )}
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */

function ReportResult({ seat, round, task, resolved, both, theirs }) {
  const { outcome } = resolved

  if (!both) {
    return (
      <>
        <Head
          eyebrow="WAITING"
          title="相手の提出を待っています。"
          text="双方が出すまで、相手の回答も判定結果も表示しません（RRN-FR-014 / RRN-AC-004）。"
        />
        <div className="card">
          <div className="paper-box">
            <div className="paper-icon" aria-hidden="true">
              <EyeOff />
            </div>
            <b>
              {seat === 'speaker' ? '聞き手' : '話者'}（
              {displayCode(seat === 'speaker' ? round.listener_id : round.speaker_id)}）が未提出
            </b>
            <p className="muted">
              あなたの回答は確定済みです。上書きはできません。
            </p>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <Head
        eyebrow="RESULT"
        title="必須情報の一致で、機械的に。"
        text="教師の主観でも自己申告でもなく、必須情報IDの一致率で判定しています（RRN-FR-016）。"
      />
      <div className="grid">
        <div className="card span5">
          <div className="card-head">
            <h2>判定</h2>
            <StatusTag tone={statusTone(outcome.status)}>{statusFull(outcome.status)}</StatusTag>
          </div>
          <div className="big-number">
            {outcome.hit} / {outcome.total}
          </div>
          <p className="muted">
            必須情報の一致 {Math.round(outcome.fact_match_score * 100)}%（成立ライン{' '}
            {Math.round((task.success_rule.partial_threshold ?? 0.6) * 100)}%）
          </p>
          <div className="progress">
            <i style={{ width: `${outcome.fact_match_score * 100}%` }} />
          </div>
        </div>

        <div className="card span7">
          <div className="card-head">
            <h2>必須情報ごとの結果</h2>
            <span className="pill">聞き手が受け取れたか</span>
          </div>
          <div className="list">
            {task.required_facts.map((f) => {
              const got = (resolved.listenerReport.understood_facts || []).includes(f.id)
              return (
                <div className="row" key={f.id}>
                  <div>
                    <div className="row-title">
                      {f.id} · {f.label}
                    </div>
                  </div>
                  <span className={'verdict ' + (got ? 'ok' : 'ng')}>
                    <span aria-hidden="true">{got ? '○' : '×'}</span>
                    {got ? '届いた' : '届かなかった'}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="card span12">
          <div className="card-head">
            <h2>相手の回答（双方提出済みなので開示）</h2>
            <span className="pill">
              {seat === 'speaker' ? '聞き手' : '話者'} {displayCode(theirs.student_id)}
            </span>
          </div>
          {seat === 'speaker' ? (
            <ul className="gate-notes plain">
              <li>
                <b>受け取れた情報</b>
                {(theirs.understood_facts || []).join(', ') || 'なし'}
              </li>
              <li>
                <b>聞き手の確信度</b>
                {theirs.confidence} / 4
              </li>
              <li>
                <b>求めた修復</b>
                {(theirs.repair_requested_types || [])
                  .map((id) => repairTypesOrdered.find((t) => t.id === id)?.label_ja)
                  .join('、') || 'なし'}
              </li>
            </ul>
          ) : (
            <ul className="gate-notes plain">
              <li>
                <b>話者の見立て</b>
                {EXPECTED_CHOICES.find((c) => c.id === theirs.expected_success)?.label || '—'}
              </li>
              <li>
                <b>難しかった必須情報</b>
                {theirs.difficult_element || '特になし'}
              </li>
              <li>
                <b>使った修復</b>
                {(theirs.repair_types || [])
                  .map((id) => repairTypesOrdered.find((t) => t.id === id)?.label_ja)
                  .join('、') || 'なし'}
              </li>
            </ul>
          )}
        </div>
      </div>
    </>
  )
}
