/** 画面をまたいで使う小さな部品。状態を持たない。 */

export function Head({ eyebrow, title, text, actions }) {
  return (
    <div className="hero">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {actions}
    </div>
  )
}

export function Metric({ n, l, d, hint }) {
  return (
    <div className="card span3 metric">
      <div className="label">{l}</div>
      <div className="value">{n}</div>
      {d && <div className="delta">{d}</div>}
      {hint && <div className="muted metric-hint">{hint}</div>}
    </div>
  )
}

/** RRN-FR-031 / §11: 色だけで状態を示さない。必ず語も出す。 */
export function StatusTag({ tone = 'neutral', children }) {
  const cls =
    tone === 'ok' ? 'status ok' : tone === 'alert' ? 'status' : tone === 'warn' ? 'status warn' : 'status neutral'
  const mark = tone === 'ok' ? '●' : tone === 'alert' ? '▲' : tone === 'warn' ? '◆' : '○'
  return (
    <span className={cls}>
      <span aria-hidden="true">{mark}</span> {children}
    </span>
  )
}

/** 横棒グラフ。色に頼らず必ず数値を併記し、読み上げ用の表も置く（C9）。 */
export function BarChart({ rows, caption, unit = '回' }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <div className="bar-chart" role="img" aria-label={caption}>
      {rows.map((r) => (
        <div className="bar-wrap" key={r.id}>
          <span className="bar-value">{r.suppressed ? '—' : r.count}</span>
          <div
            className={'bar ' + (r.suppressed ? 'alt' : '')}
            style={{ height: `${(r.count / max) * 100}%` }}
          />
          <span className="bar-label">{r.label}</span>
        </div>
      ))}
      <table className="visually-hidden">
        <caption>{caption}</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.label}</th>
              <td>
                {r.count}
                {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 1〜4の確信度（§8.1 SpeakerReport.confidence / ListenerReport.confidence）。 */
export function ConfidenceScale({ id, value, onChange, label, disabled = false }) {
  const marks = [
    { v: 1, t: '自信なし' },
    { v: 2, t: 'あまり' },
    { v: 3, t: 'まあまあ' },
    { v: 4, t: '確信あり' },
  ]
  return (
    <fieldset className="field" disabled={disabled}>
      <legend>{label}</legend>
      <div className="scale" role="radiogroup" aria-label={label} id={id}>
        {marks.map((m) => (
          <button
            key={m.v}
            type="button"
            role="radio"
            aria-checked={value === m.v}
            className={'scale-btn ' + (value === m.v ? 'on' : '')}
            onClick={() => onChange(m.v)}
          >
            <b>{m.v}</b>
            <span>{m.t}</span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function EmptyState({ children }) {
  return <div className="empty">{children}</div>
}

export const pct = (x) => `${Math.round(x * 100)}%`
