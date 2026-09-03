import { Card } from './Ui';
export function Breakdown({ title, values }: { title: string; values: Record<string, number> }) {
  const max = Math.max(1, ...Object.values(values));
  return <Card><h2>{title}</h2>{Object.keys(values).length ? Object.entries(values).map(([label, count]) =>
    <div className="chart-row" key={label}><span>{label.replaceAll('_', ' ')}</span><div><i style={{ width: `${count / max * 100}%` }} /></div><b>{count.toLocaleString()}</b></div>) : <p className="muted">No activity yet.</p>}</Card>;
}
