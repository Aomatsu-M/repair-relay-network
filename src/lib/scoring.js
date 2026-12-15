// RRN-FR-016 / RRN-AC-005: 成功判定は必須情報IDの一致に基づく決定論的処理。
// 教師の上書き（teacher_override）は別レコードとして持ち、決定論的結果を消さない。

import { statusCodes, outcomeCodeById } from './data.js'

export const EXPECTED_RANK = { none: 0, partial: 1, full: 2 }
export const STATUS_RANK = { not_conveyed: 0, conveyed_partial: 1, conveyed_full: 2 }

/** 必須情報IDの一致率。表記揺れの判定はしない（§8.2）。 */
export function factMatchScore(understoodFacts, requiredFacts) {
  const required = requiredFacts.map((f) => f.id)
  if (required.length === 0) return 0
  const got = new Set(understoodFacts ?? [])
  const hit = required.filter((id) => got.has(id)).length
  return hit / required.length
}

/** 一致率 → outcome_codes(group=status) の閾値判定。success_rule を優先し、無ければコード表の範囲。 */
export function statusFromRate(rate, successRule) {
  const full = successRule?.full_threshold ?? 1
  const partial = successRule?.partial_threshold ?? 0.6
  if (rate >= full) return 'conveyed_full'
  if (rate >= partial) return 'conveyed_partial'
  return 'not_conveyed'
}

/** 話者の自己予測と決定論的結果の突合（RRN-FR-032 の確認キュー材料）。 */
export function agreementState(expectedSuccess, statusId) {
  if (!expectedSuccess || !statusId) return 'agreement_pending'
  const s = EXPECTED_RANK[expectedSuccess]
  const a = STATUS_RANK[statusId]
  if (s === a) return 'agreement_match'
  return s > a ? 'agreement_speaker_optimistic' : 'agreement_speaker_pessimistic'
}

/**
 * 1ラウンド分の結果。双方提出が揃うまで status を計算しない（RRN-FR-014 / AC-004）。
 * @returns {{submitted:boolean, fact_match_score:number|null, status:string|null,
 *            agreement_state:string, hit:number, total:number, teacher_override:object|null}}
 */
export function calcOutcome({ task, speakerReport, listenerReport, override = null }) {
  const total = task?.required_facts?.length ?? 0
  if (!speakerReport || !listenerReport) {
    return {
      submitted: false,
      fact_match_score: null,
      status: null,
      agreement_state: 'agreement_pending',
      hit: 0,
      total,
      teacher_override: override,
    }
  }
  const rate = factMatchScore(listenerReport.understood_facts, task.required_facts)
  const status = statusFromRate(rate, task.success_rule)
  return {
    submitted: true,
    fact_match_score: rate,
    status,
    agreement_state: agreementState(speakerReport.expected_success, status),
    hit: Math.round(rate * total),
    total,
    teacher_override: override,
  }
}

export const statusLabel = (id) => outcomeCodeById[id]?.label_short ?? '提出待ち'
export const statusTone = (id) => outcomeCodeById[id]?.tone ?? 'neutral'
export const statusFull = (id) => outcomeCodeById[id]?.label_ja ?? '双方の提出待ち'
export const statusOptions = statusCodes

/** AI候補の採否。confidence 0.75 未満・abstain・同意なしは未分類のまま（§7 / RRN-AC-007）。 */
export function aiCandidateState(candidate, consentFreeTextAi = true) {
  if (!consentFreeTextAi) return { accepted: false, reason: '同意なしのためAIへ送っていない' }
  if (!candidate) return { accepted: false, reason: '記述なし・未分類' }
  if (candidate.abstain) return { accepted: false, reason: 'AIが棄却（abstain）' }
  if ((candidate.confidence ?? 0) < 0.75)
    return { accepted: false, reason: `低信頼 ${candidate.confidence} → 教師確認` }
  return { accepted: true, reason: `候補 ${candidate.confidence}` }
}
