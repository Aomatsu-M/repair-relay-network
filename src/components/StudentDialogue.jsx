import { useEffect, useState } from 'react'
import { ArrowRight, Timer, Undo2 } from 'lucide-react'
import { Head } from './ui.jsx'
import { repairTypesOrdered, displayCode } from '../lib/data.js'
import { RETRACT_MS } from '../lib/store.js'
import { formatClock, remaining, useElapsedSeconds } from '../lib/useElapsed.js'

/**
 * 対話イベント画面（§9.5 / RRN-FR-010・011）。
 *
 * - 大ボタンは仕様どおり5種のみ（聞き返し／確認／言い換え／例示／理解確認）。
 *   「伝わった／伝わらない」は結果ラベルなので、ここには置かず結果入力へ移した。
 * - 押下ごとに append する。2秒以内の連打は投影側で1イベントへ統合する（RRN-AC-003）。
 * - 10秒以内なら取消チップで打ち消せる（§8.2）。取消もログとして append する。
 * - 文章生成欄は置かない。
 */
export default function StudentDialogue({
  round,
  task,
  meId,
  local,
  session,
  onStart,
  onEnd,
  onRepair,
  onRetract,
  say,
}) {
  const started = local.startedAt
  const elapsed = useElapsedSeconds(started && !local.endedAt ? started : null)
  const left = remaining(session.dialogue_seconds, elapsed)
  const [now, setNow] = useState(() => Date.now())

  // 取消チップの表示可否だけを更新する軽いタイマー
  useEffect(() => {
    if (!started) return undefined
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [started])

  const counts = Object.fromEntries(
    repairTypesOrdered.map((t) => [
      t.id,
      local.liveEvents
        .filter((e) => e.event_type === t.id)
        .reduce((s, e) => s + (e.presses || 1), 0),
    ]),
  )
  const retractable = local.liveEvents.filter((e) => now - e.lastTs < RETRACT_MS)

  if (!started) {
    return (
      <>
        <Head
          eyebrow={`ROUND ${round.round_no} · PAIR ${String(round.pair_no).padStart(2, '0')}`}
          title="話す前に、紙を閉じる。"
          text="端末は記録だけに使います。開始を押すと、教師のタイマーと同じ残り時間が動きます。"
        />
        <div className="card">
          <div className="card-head">
            <h2>{task.title}</h2>
            <span className="pill">
              相手 {displayCode(round.listener_id)} · あなた {displayCode(meId)}
            </span>
          </div>
          <p className="muted">
            対話時間 {formatClock(session.dialogue_seconds)}。会話文は保存しません。
          </p>
          <button type="button" className="primary" onClick={onStart}>
            対話を始める <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <Head
        eyebrow="DIALOGUE LIVE"
        title="画面を見ずに、話そう。"
        text="必要な出来事だけ、大きなボタンで記録します。文章は入力しません。"
      />
      <div className="card">
        <div className="timer">
          <Timer size={22} aria-hidden="true" />
          <div className="big-number" aria-live="off">
            {formatClock(left)}
          </div>
          <span className="muted">
            残り時間 · PAIR {String(round.pair_no).padStart(2, '0')} · ROUND {round.round_no}
          </span>
        </div>

        <div className="events" role="group" aria-label="修復イベントの記録">
          {repairTypesOrdered.map((t) => (
            <button
              key={t.id}
              type="button"
              className={'event ' + (counts[t.id] > 0 ? 'hit' : '')}
              onClick={() => onRepair(t.id)}
              aria-label={`${t.label_ja}（${t.label_en}）をいま記録する。これまで ${counts[t.id]} 回`}
            >
              <span className="event-label">{t.label_ja}</span>
              <span className="event-en">{t.label_en}</span>
              <span className="event-count">{counts[t.id]} 回</span>
            </button>
          ))}
        </div>

        <div className="retract-row" aria-live="polite">
          {retractable.length === 0 ? (
            <p className="muted">
              押し間違えたら、押した直後の {RETRACT_MS / 1000} 秒以内なら取り消せます。
            </p>
          ) : (
            retractable.map((e) => (
              <button
                key={e.id}
                type="button"
                className="chip"
                onClick={() => {
                  onRetract(e.id)
                  say('直前の記録を取り消しました')
                }}
              >
                <Undo2 size={13} aria-hidden="true" />
                {repairTypesOrdered.find((t) => t.id === e.event_type)?.label_ja} を取消
                {e.presses > 1 ? `（${e.presses}回分）` : ''}
              </button>
            ))
          )}
        </div>

        <div className="notice">
          押さなかったことは「修復しなかった」の証拠にはしません（RRN-FR-011）。回数の多さも失敗ではありません。
        </div>

        <button type="button" className="primary" onClick={onEnd}>
          対話を終了して結果を入力 <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </>
  )
}
