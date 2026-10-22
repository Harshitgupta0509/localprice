import { formatNumber } from './Ui';

const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());

export function Breakdown({ values, empty = 'No activity yet.' }: { values: Record<string, number>; empty?: string }) {
  const entries = Object.entries(values).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map(([, count]) => count));
  if (!entries.length) return <p className="hint">{empty}</p>;
  return <ul className="bars">{entries.map(([key, count]) => <li key={key}>
    <span>{label(key)}</span>
    <span className="bar" aria-hidden="true"><i style={{ width: `${(count / max) * 100}%` }} /></span>
    <b className="num">{formatNumber(count)}</b>
  </li>)}</ul>;
}

export function DailyChart({ values }: { values: Record<string, number> }) {
  const entries = Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).slice(-30);
  const max = Math.max(1, ...entries.map(([, count]) => count));
  if (!entries.length) return <p className="hint">No successful operations in this period.</p>;
  return <div className="columns" role="img" aria-label={`Daily successful operations for the last ${entries.length} active days`}>
    {entries.map(([day, count]) => <span key={day} title={`${day}: ${count}`}><i style={{ height: `${Math.max(4, (count / max) * 100)}%` }} /></span>)}
  </div>;
}
