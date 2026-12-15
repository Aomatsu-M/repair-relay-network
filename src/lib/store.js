// C5 永続化: localStorage への append-only イベントログ。
// 画面状態は「ログを畳み込んだ結果（projection）」として導出する。上書き更新はしない。

const KEY = 'rrn.eventlog.v1'

/** §8.2: 連打は2秒以内を1イベントにまとめる */
export const DEBOUNCE_MS = 2000
/** §8.2: 誤タップの取消を許可する時間 */
export const RETRACT_MS = 10000

export function loadLog() {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function appendEntries(log, entries) {
  const list = Array.isArray(entries) ? entries : [entries]
  let seq = log.length
  const added = list.map((e) => ({ seq: ++seq, ts: e.at ?? Date.now(), ...e }))
  const next = [...log, ...added]
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* 保存できなくても操作は止めない（§11 オフライン方針） */
  }
  return next
}

export function clearLog() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* noop */
  }
  return []
}

const emptyRound = () => ({
  startedAt: null,
  endedAt: null,
  events: [],
  retracted: new Set(),
  speakerReports: [],
  listenerReports: [],
  replanDone: false,
  liveEvents: [],
  speakerReport: null,
  listenerReport: null,
  bothSubmitted: false,
})

/**
 * ログを畳み込んで現在状態を作る。
 * RRN-FR-011: 修復イベントは押下ごとに append。取消は retract エントリで打ち消す（ログ自体は消さない）。
 * RRN-FR-014: reports は版の配列。相手の版が0件なら非公開のまま。
 */
export function project(log) {
  const state = {
    rounds: {},
    relay: null,
    transfers: {},
    teacherPhase: 0,
    pairingPlan: null,
    reviewed: {},
    overrides: {},
    simDate: null,
  }
  const round = (id) => {
    if (!state.rounds[id]) state.rounds[id] = emptyRound()
    return state.rounds[id]
  }

  for (const e of log) {
    switch (e.kind) {
      case 'dialogue_start': {
        const r = round(e.roundId)
        if (!r.startedAt) r.startedAt = e.ts
        break
      }
      case 'dialogue_end': {
        const r = round(e.roundId)
        if (!r.endedAt) r.endedAt = e.ts
        break
      }
      case 'repair_event': {
        // RRN-FR-011: 押下ごとに append する。回数・時刻・押下者を必ず残す。
        // §8.2 / RRN-AC-003: 同一生徒・同一種別で直前の押下との差が 2000ms 未満なら 1 イベントへ統合する。
        // 統合してもログ自体は消さない（mergedIds に押下IDを積む）。
        const r = round(e.roundId)
        let prev = null
        for (let i = r.events.length - 1; i >= 0; i -= 1) {
          const x = r.events[i]
          if (x.student_id === e.studentId && x.event_type === e.eventType) {
            prev = x
            break
          }
        }
        if (prev && e.ts - prev.lastTs < DEBOUNCE_MS) {
          prev.presses += 1
          prev.lastTs = e.ts
          prev.mergedIds.push(e.eventId)
          break
        }
        r.events.push({
          id: e.eventId,
          round_id: e.roundId,
          student_id: e.studentId,
          event_type: e.eventType,
          timestamp: new Date(e.ts).toISOString(),
          ts: e.ts,
          lastTs: e.ts,
          presses: 1,
          mergedIds: [e.eventId],
          source: e.source ?? 'device',
        })
        break
      }
      case 'repair_retract':
        round(e.roundId).retracted.add(e.targetId)
        break
      case 'speaker_report':
        round(e.roundId).speakerReports.push({ ...e.payload, version: e.version, ts: e.ts })
        break
      case 'listener_report':
        round(e.roundId).listenerReports.push({ ...e.payload, version: e.version, ts: e.ts })
        break
      case 'replan_done':
        round(e.roundId).replanDone = true
        break
      case 'relay_accept':
        state.relay = { ...e.assignment, ts: e.ts }
        break
      case 'transfer_result':
        state.transfers[e.attemptId] = {
          outcome: e.outcome,
          note: e.note ?? '',
          due_date: e.dueDate ?? null,
          carried_over_from: e.carriedFrom ?? null,
          ts: e.ts,
        }
        break
      case 'teacher_phase':
        state.teacherPhase = e.phase
        break
      case 'pairing_commit':
        state.pairingPlan = e.plan
        break
      case 'review_done':
        state.reviewed[e.roundId] = true
        break
      case 'teacher_override':
        state.overrides[e.roundId] = { status: e.status, note: e.note ?? '', ts: e.ts }
        break
      case 'sim_date':
        state.simDate = e.date
        break
      default:
        break
    }
  }

  for (const r of Object.values(state.rounds)) {
    r.liveEvents = r.events.filter((ev) => !r.retracted.has(ev.id))
    r.speakerReport = r.speakerReports.at(-1) ?? null
    r.listenerReport = r.listenerReports.at(-1) ?? null
    r.bothSubmitted = Boolean(r.speakerReport && r.listenerReport)
  }
  return state
}

export const roundState = (state, roundId) => state.rounds[roundId] ?? emptyRound()
