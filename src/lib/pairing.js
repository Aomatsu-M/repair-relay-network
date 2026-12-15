// §10.1 ペアリング優先順位を純関数として実装する。
//   1. 安全・配慮上の禁止条件を絶対制約として適用
//   2. 同時刻に一人一役
//   3. 未交換相手を優先
//   4. 第1ラウンド不成立者には異なる聞き手を優先
//   5. 役割回数の偏りを最小化
//   6. 同点は固定seedの疑似乱数で決め、再現可能にする
// サーバ移行時もこのファイルはそのまま使える（入力が同梱モック40人になっているだけ）。

/** 固定seedの疑似乱数（mulberry32）。同じ seed なら常に同じ編成になる。 */
export function makeRng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const key = (a, b) => [a, b].sort().join('|')

export function buildConstraintSets(constraints) {
  const forbidden = new Set()
  const consideration = new Set()
  const pastPair = new Set()
  for (const c of constraints) {
    const k = key(c.student_a, c.student_b)
    if (c.type === 'forbidden') forbidden.add(k)
    else if (c.type === 'consideration') consideration.add(k)
    else if (c.type === 'past_pair') pastPair.add(k)
  }
  return { forbidden, consideration, pastPair }
}

const LEVELS = [
  {
    level: 0,
    label: '厳格（全条件を満たす）',
    considerationHard: true,
    pastHard: true,
    relaxed: null,
  },
  {
    level: 1,
    label: '候補A：未交換条件を緩める',
    considerationHard: true,
    pastHard: false,
    relaxed: '過去に組んだ相手との再ペアを一部許可します。禁止条件と配慮条件は維持します。',
  },
  {
    level: 2,
    label: '候補B：配慮条件を「可能なら回避」に落とす',
    considerationHard: false,
    pastHard: false,
    relaxed:
      '配慮条件を絶対制約から加点評価に落とします。安全上の禁止条件は絶対に破りません。教師確認が必要です。',
  },
]

function scorePair(a, b, ctx) {
  const k = key(a, b)
  let score = 0
  const reasons = []
  if (!ctx.pastPair.has(k) && !ctx.history.has(k)) {
    score += 100
    reasons.push('未交換')
  }
  if (ctx.failed.has(a) || ctx.failed.has(b)) {
    if (!ctx.history.has(k)) {
      score += 60
      reasons.push('第1対話不成立者に別の相手')
    }
  }
  if (ctx.consideration.has(k)) {
    score -= 120
    reasons.push('配慮条件あり（要教師確認）')
  }
  const ca = ctx.roleCounts[a] ?? 0
  const cb = ctx.roleCounts[b] ?? 0
  if (ca !== cb) {
    score += 25
    reasons.push('役割回数の偏りを解消')
  }
  score += ctx.jitter(k) * 5
  return { score, reasons }
}

function allowed(a, b, ctx) {
  const k = key(a, b)
  if (ctx.forbidden.has(k)) return false
  if (ctx.considerationHard && ctx.consideration.has(k)) return false
  if (ctx.pastHard && (ctx.pastPair.has(k) || ctx.history.has(k))) return false
  return true
}

/** 相互ペア（40人を20組へ）。最も候補の少ない人から確定する貪欲法＋バックトラック。 */
function solveMutual(pool, ctx) {
  if (pool.length === 0) return []
  if (ctx.budget.n-- < 0) return null
  let pivot = pool[0]
  let pivotCands = null
  for (const a of pool) {
    const cands = pool.filter((b) => b !== a && allowed(a, b, ctx))
    if (pivotCands === null || cands.length < pivotCands.length) {
      pivot = a
      pivotCands = cands
      if (cands.length === 0) break
    }
  }
  if (!pivotCands || pivotCands.length === 0) return null
  const ranked = pivotCands
    .map((b) => ({ b, ...scorePair(pivot, b, ctx) }))
    .sort((x, y) => y.score - x.score || (x.b < y.b ? -1 : 1))
  for (const cand of ranked) {
    const rest = pool.filter((x) => x !== pivot && x !== cand.b)
    const sub = solveMutual(rest, ctx)
    if (sub) return [{ a: pivot, b: cand.b, reasons: cand.reasons }, ...sub]
  }
  return null
}

/** 役割固定（第2対話：話者は話者のまま、聞き手だけ交代）。二部マッチング。 */
function solveBipartite(speakers, listeners, ctx) {
  if (speakers.length === 0) return []
  if (ctx.budget.n-- < 0) return null
  let pivot = speakers[0]
  let pivotCands = null
  for (const s of speakers) {
    const cands = listeners.filter((l) => allowed(s, l, ctx))
    if (pivotCands === null || cands.length < pivotCands.length) {
      pivot = s
      pivotCands = cands
      if (cands.length === 0) break
    }
  }
  if (!pivotCands || pivotCands.length === 0) return null
  const ranked = pivotCands
    .map((l) => ({ b: l, ...scorePair(pivot, l, ctx) }))
    .sort((x, y) => y.score - x.score || (x.b < y.b ? -1 : 1))
  for (const cand of ranked) {
    const sub = solveBipartite(
      speakers.filter((s) => s !== pivot),
      listeners.filter((l) => l !== cand.b),
      ctx,
    )
    if (sub) return [{ a: pivot, b: cand.b, reasons: cand.reasons }, ...sub]
  }
  return null
}

/**
 * 1案分の編成を作る。
 * @returns {{ok:boolean, level:number, label:string, relaxed:string|null, pairs:Array, reason:string}}
 */
export function buildPairing({
  students,
  constraints,
  history = [],
  failedSpeakers = [],
  roleCounts = {},
  seed = 1,
  roundNo = 1,
  fixedRoles = null,
  levelSpec = LEVELS[0],
}) {
  const sets = buildConstraintSets(constraints)
  const rng = makeRng(seed + roundNo * 977 + levelSpec.level * 31)
  const jitterCache = new Map()
  const ctx = {
    ...sets,
    history: new Set(history),
    failed: new Set(failedSpeakers),
    roleCounts,
    considerationHard: levelSpec.considerationHard,
    pastHard: levelSpec.pastHard,
    budget: { n: 60000 },
    jitter: (k) => {
      if (!jitterCache.has(k)) jitterCache.set(k, rng())
      return jitterCache.get(k)
    },
  }

  const ids = students.map((s) => s.id)
  let raw
  if (fixedRoles) {
    const speakers = ids.filter((id) => fixedRoles[id] === 'speaker')
    const listeners = ids.filter((id) => fixedRoles[id] === 'listener')
    raw = solveBipartite(speakers, listeners, ctx)
  } else {
    raw = solveMutual(ids, ctx)
  }

  if (!raw) {
    return {
      ok: false,
      level: levelSpec.level,
      label: levelSpec.label,
      relaxed: levelSpec.relaxed,
      pairs: [],
      reason:
        '禁止条件を破らずに全員を組める編成が見つかりませんでした（バックトラック上限に到達）。',
    }
  }

  const pairs = raw.map((p, i) => {
    let speaker = p.a
    let listener = p.b
    if (fixedRoles) {
      // 役割は固定
    } else {
      const ca = roleCounts[p.a] ?? 0
      const cb = roleCounts[p.b] ?? 0
      if (cb < ca) {
        speaker = p.b
        listener = p.a
      } else if (ca === cb && ctx.jitter(key(p.a, p.b)) > 0.5) {
        speaker = p.b
        listener = p.a
      }
    }
    const reasons = [...p.reasons]
    if (fixedRoles) reasons.push('役割維持（第2対話は聞き手を交代）')
    else reasons.push('役割回数の少ない側を話者に割当')
    return {
      pair_no: i + 1,
      speaker_id: speaker,
      listener_id: listener,
      changed_condition: roundNo === 2 ? 'listener_changed' : null,
      algorithm_reason: reasons.join(' / '),
    }
  })

  return {
    ok: true,
    level: levelSpec.level,
    label: levelSpec.label,
    relaxed: levelSpec.relaxed,
    pairs,
    reason: `禁止条件 ${sets.forbidden.size} 件を全て回避。${pairs.length} 組を編成。`,
  }
}

/**
 * RRN-FR-024: 厳格条件で組めないときは、勝手に条件を破らず候補2案と理由を返す。
 * @returns {{plan:object|null, alternatives:Array, strictFailed:boolean}}
 */
export function planPairing(opts) {
  const strict = buildPairing({ ...opts, levelSpec: LEVELS[0] })
  if (strict.ok) return { plan: strict, alternatives: [], strictFailed: false }
  const alternatives = [LEVELS[1], LEVELS[2]]
    .map((levelSpec) => buildPairing({ ...opts, levelSpec }))
    .filter((p) => p.ok)
  return { plan: null, alternatives, strictFailed: true }
}

/** ペア一覧の禁止条件チェック（コミット前バリデーション。§8.2）。 */
export function validatePairs(pairs, constraints) {
  const { forbidden, consideration } = buildConstraintSets(constraints)
  const seen = new Set()
  const violations = []
  for (const p of pairs) {
    const k = key(p.speaker_id, p.listener_id)
    if (forbidden.has(k))
      violations.push({ pair_no: p.pair_no, level: 'forbidden', message: '禁止組合せ' })
    if (consideration.has(k))
      violations.push({ pair_no: p.pair_no, level: 'consideration', message: '配慮条件つき' })
    for (const id of [p.speaker_id, p.listener_id]) {
      if (seen.has(id))
        violations.push({ pair_no: p.pair_no, level: 'duplicate', message: '一人一役違反' })
      seen.add(id)
    }
  }
  return violations
}
