// 教材データ等/03 を alias @data 経由で直参照する。src/ にデータを置かない。
import tasks from '@data/tasks.json'
import repairTypes from '@data/repair_types.json'
import outcomeCodes from '@data/outcome_codes.json'
import causeCategories from '@data/cause_categories.json'
import sessions from '@data/sessions.json'
import students from '@data/students.mock.json'
import pairingConstraints from '@data/pairing_constraints.mock.json'
import rounds from '@data/rounds.mock.json'
import repairEvents from '@data/repair_events.mock.json'
import speakerReports from '@data/speaker_reports.mock.json'
import listenerReports from '@data/listener_reports.mock.json'
import transferAttempts from '@data/transfer_attempts.mock.json'

export {
  tasks,
  repairTypes,
  outcomeCodes,
  causeCategories,
  students,
  pairingConstraints,
  rounds,
  repairEvents,
  speakerReports,
  listenerReports,
  transferAttempts,
}

export const session = sessions[0]

const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]))

export const taskById = byId(tasks)
export const studentById = byId(students)
export const roundById = byId(rounds)
export const repairTypeById = byId(repairTypes)
export const outcomeCodeById = byId(outcomeCodes)
export const causeCategoryById = byId(causeCategories)

export const repairTypesOrdered = [...repairTypes].sort((a, b) => a.order - b.order)
export const statusCodes = outcomeCodes.filter((c) => c.group === 'status')

export const speakerReportByRound = byId(
  speakerReports.map((r) => ({ ...r, id: r.round_id })),
)
export const listenerReportByRound = byId(
  listenerReports.map((r) => ({ ...r, id: r.round_id })),
)

/** 操作している本人。ペア01の話者。他39人は同梱モックとして扱う。 */
export const ME_ID = 'stu-2c-001'
export const me = studentById[ME_ID]

/** 本人が関与するラウンド（第1＝話者、第2＝リレー後の別聞き手）。 */
export const myRound1 = rounds.find((r) => r.round_no === 1 && r.speaker_id === ME_ID)
export const myRound2Seed = rounds.find((r) => r.round_no === 2 && r.speaker_id === ME_ID)

/**
 * 本人が参加するラウンド。ここだけは同梱モックの提出物を使わず、
 * この端末から実際に提出されたものだけを見る。
 * これにより RRN-FR-014（双方提出まで相手の回答を見せない）が本物の状態機械になる。
 */
export const MY_ROUND_IDS = new Set([myRound1?.id, myRound2Seed?.id].filter(Boolean))

/** この端末の割り当て。話者側／聞き手側のどちらの入力画面を出すかを決める。 */
export const DEVICE_SEATS = [
  { id: 'speaker', label: '話者として使う', studentId: ME_ID },
  { id: 'listener', label: '聞き手として使う', studentId: myRound1?.listener_id ?? null },
]

export function displayCode(id) {
  return studentById[id]?.display_code ?? id
}

export function eventsOfRound(roundId) {
  return repairEvents.filter((e) => e.round_id === roundId)
}
