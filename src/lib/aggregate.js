// C7 集計: 同梱モック39人＋操作中の本人1人の実データから集計する。
// §12: 学級投影は匿名。人数の少ないセルは秘匿し、修復回数を能力順位へ変換しない。

import {
  rounds,
  repairEvents,
  speakerReportByRound,
  listenerReportByRound,
  taskById,
  repairTypesOrdered,
  transferAttempts,
  MY_ROUND_IDS,
} from './data.js'
import { calcOutcome, aiCandidateState } from './scoring.js'
import { roundState } from './store.js'

export const MIN_CELL = 5 // 5人未満のセルは秘匿する

/**
 * 本人の入力があればモックを差し替え、無ければモックのまま。
 * ただし本人が参加するラウンドはモックの提出物を一切使わない。
 * 相手の提出が実際に届くまで結果を出さないため（RRN-FR-014 / RRN-AC-004）。
 */
export function resolveRound(round, state) {
  const local = roundState(state, round.id)
  const mine = MY_ROUND_IDS.has(round.id)
  const fallback = (mockValue) => (mine ? null : (mockValue ?? null))
  const speakerReport = local.speakerReport ?? fallback(speakerReportByRound[round.id])
  const listenerReport = local.listenerReport ?? fallback(listenerReportByRound[round.id])
  const events = local.liveEvents.length
    ? local.liveEvents
    : mine
      ? []
      : repairEvents.filter((e) => e.round_id === round.id)
  const outcome = calcOutcome({
    task: taskById[round.task_id],
    speakerReport,
    listenerReport,
    override: state.overrides[round.id] ?? null,
  })
  return { round, speakerReport, listenerReport, events, outcome, isLocal: local.bothSubmitted }
}

export function resolveAll(state, extraRounds = []) {
  return [...rounds, ...extraRounds].map((r) => resolveRound(r, state))
}

const isSuccess = (o) => o.status === 'conveyed_full' || o.status === 'conveyed_partial'

export function roundSummary(resolved, roundNo) {
  const list = resolved.filter((r) => r.round.round_no === roundNo && r.outcome.submitted)
  const full = list.filter((r) => r.outcome.status === 'conveyed_full').length
  const partial = list.filter((r) => r.outcome.status === 'conveyed_partial').length
  const none = list.filter((r) => r.outcome.status === 'not_conveyed').length
  const n = list.length
  return {
    n,
    full,
    partial,
    none,
    successRate: n ? (full + partial) / n : 0,
    fullRate: n ? full / n : 0,
    meanMatch: n ? list.reduce((s, r) => s + r.outcome.fact_match_score, 0) / n : 0,
    suppressed: n < MIN_CELL,
  }
}

/** 修復タイプ別の押下数と、そのタイプを使ったラウンドの成功率。 */
export function repairTypeStats(resolved) {
  return repairTypesOrdered.map((t) => {
    const withType = resolved.filter(
      (r) => r.outcome.submitted && r.events.some((e) => e.event_type === t.id),
    )
    const count = resolved.reduce(
      (s, r) => s + r.events.filter((e) => e.event_type === t.id).length,
      0,
    )
    const ok = withType.filter((r) => isSuccess(r.outcome)).length
    return {
      ...t,
      count,
      rounds: withType.length,
      successRate: withType.length ? ok / withType.length : 0,
      suppressed: withType.length < MIN_CELL,
    }
  })
}

/** RRN-FR-032 / FR-033: 重要度順・最大10件の教師確認キュー。 */
export function reviewQueue(resolved, state, limit = 10) {
  const items = []
  for (const r of resolved) {
    const { round, outcome, speakerReport } = r
    if (outcome.agreement_state === 'agreement_speaker_optimistic')
      items.push({ r, priority: 1, kind: '食い違い（話者が楽観）', detail: '話者は成功と見たが不成立' })
    else if (outcome.agreement_state === 'agreement_speaker_pessimistic')
      items.push({ r, priority: 3, kind: '食い違い（話者が悲観）', detail: '実際は伝わっていた' })
    if (outcome.status === 'not_conveyed' && round.round_no === 2) {
      const src = resolved.find((x) => x.round.id === round.source_round_id)
      if (src && src.outcome.status === 'not_conveyed')
        items.push({ r, priority: 2, kind: '2回連続不成立', detail: '第1・第2とも不成立' })
    }
    const ai = aiCandidateState(speakerReport?.ai_candidate)
    if (speakerReport?.ai_candidate && !ai.accepted)
      items.push({ r, priority: 4, kind: 'AI低信頼', detail: ai.reason })
  }
  return items
    .filter((i) => !state.reviewed[i.r.round.id])
    .sort((a, b) => a.priority - b.priority || a.r.round.pair_no - b.r.round.pair_no)
    .slice(0, limit)
}

/** 第1→第2の変化（RRN-FR-025）。 */
export function relayComparison(resolved) {
  const r1 = roundSummary(resolved, 1)
  const r2 = roundSummary(resolved, 2)
  const events1 = resolved
    .filter((r) => r.round.round_no === 1)
    .reduce((s, r) => s + r.events.length, 0)
  const events2 = resolved
    .filter((r) => r.round.round_no === 2)
    .reduce((s, r) => s + r.events.length, 0)
  const agree = (no) => {
    const list = resolved.filter((r) => r.round.round_no === no && r.outcome.submitted)
    const m = list.filter((r) => r.outcome.agreement_state === 'agreement_match').length
    return list.length ? m / list.length : 0
  }
  return {
    r1,
    r2,
    deltaPt: Math.round((r2.successRate - r1.successRate) * 100),
    events1,
    events2,
    agree1: agree(1),
    agree2: agree(2),
  }
}

/** C8 遅延転移: モック80件＋本人の入力を重ねる。 */
export function transferSummary(state) {
  const merged = transferAttempts.map((t) => ({ ...t, ...(state.transfers[t.id] ?? {}) }))
  const count = (o) => merged.filter((t) => t.outcome === o).length
  return {
    merged,
    total: merged.length,
    success_unsupported: count('success_unsupported'),
    success_supported: count('success_supported'),
    relapse: count('relapse'),
    pending: count('pending'),
  }
}

export const pct = (x) => `${Math.round(x * 100)}%`
