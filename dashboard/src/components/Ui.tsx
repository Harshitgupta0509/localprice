import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Info, X, type LucideIcon } from 'lucide-react';

export const formatNumber = (value: number | null | undefined) => value === null || value === undefined ? '—' : value.toLocaleString('en-IN');
export const formatDate = (value: string | null | undefined) => value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const formatDateTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const errorMessage = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback;

export const PageHeader = ({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) =>
  <header className="page-header"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="page-actions">{actions}</div>}</header>;

export const Panel = ({ title, description, actions, children, className = '', flush = false }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean;
}) => <section className={`panel ${flush ? 'flush' : ''} ${className}`}>
  {(title || actions) && <div className="panel-head"><div>{title && <h2>{title}</h2>}{description && <p>{description}</p>}</div>{actions && <div className="panel-actions">{actions}</div>}</div>}
  {children}
</section>;

const tones: Record<string, string> = {
  APPROVED: 'ok', ACTIVE: 'ok', LIVE: 'ok', VERIFIED: 'ok', VERY_USEFUL: 'ok', USEFUL: 'ok',
  PENDING: 'warn', TEST: 'accent', NOT_SURE: 'warn', EXPIRED: 'neutral', ARCHIVED: 'neutral', LOCALIZED: 'accent', FX: 'neutral',
  DISABLED: 'bad', REVOKED: 'bad', INVALIDATED: 'bad', NOT_USEFUL: 'bad',
};
const labels: Record<string, string> = { VERY_USEFUL: 'Very useful', USEFUL: 'Useful', NOT_SURE: 'Not sure', NOT_USEFUL: 'Not useful', LOCALIZED: 'Localized', FX: 'FX' };
export const Badge = ({ value, tone, children }: { value?: string; tone?: string; children?: ReactNode }) => {
  const key = value?.toUpperCase() ?? '';
  return <span className={`badge ${tone ?? tones[key] ?? 'neutral'}`}>{children ?? labels[key] ?? (key ? key.charAt(0) + key.slice(1).toLowerCase() : '')}</span>;
};

export const Notice = ({ tone = 'info', title, children, action }: { tone?: 'info' | 'ok' | 'warn' | 'bad'; title?: ReactNode; children?: ReactNode; action?: ReactNode }) => {
  const Icon = { info: Info, ok: CheckCircle2, warn: AlertTriangle, bad: AlertTriangle }[tone];
  return <div className={`notice ${tone}`} role={tone === 'bad' ? 'alert' : 'status'}><Icon size={18} aria-hidden="true" /><div>{title && <strong>{title}</strong>}{children && <div>{children}</div>}</div>{action}</div>;
};

export const EmptyState = ({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) =>
  <div className="empty"><span className="empty-icon"><Icon size={20} aria-hidden="true" /></span><strong>{title}</strong>{children && <p>{children}</p>}{action}</div>;

export const Skeleton = ({ rows = 3 }: { rows?: number }) => <div className="skeleton" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, index) => <span key={index} />)}</div>;

export const Meter = ({ used, limit, label }: { used: number; limit: number; label: string }) => {
  // A zero limit means usage is stopped on purpose, not an overrun.
  const ratio = limit > 0 ? Math.min(1, used / limit) : 0;
  const tone = limit <= 0 ? 'off' : ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'ok';
  return <div className={`meter ${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)}><i style={{ transform: `scaleX(${ratio})` }} /></div>;
};

export const CopyButton = ({ value, label = 'Copy', className = 'button' }: { value: string; label?: string; className?: string }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(false), 1800); return () => window.clearTimeout(timer); }, [copied]);
  return <button type="button" className={className} onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true)).catch(() => undefined)}>
    {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copied ? 'Copied' : label}
  </button>;
};

// Native <dialog> keeps focus trapping, Escape and the backdrop standard.
export const Dialog = ({ open, title, children, onClose, footer, wide = false }: { open: boolean; title: string; children: ReactNode; onClose: () => void; footer?: ReactNode; wide?: boolean }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className={`dialog ${wide ? 'wide' : ''}`} onClose={onClose} aria-labelledby="dialog-title">
    {open && <>
      <div className="dialog-head"><h2 id="dialog-title">{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button></div>
      <div className="dialog-body">{children}</div>
      {footer && <div className="dialog-foot">{footer}</div>}
    </>}
  </dialog>;
};

export type ConfirmRequest = { title: string; body: ReactNode; confirmLabel: string; danger?: boolean; run: () => Promise<void> };
export const useConfirm = () => {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { if (!busy) setRequest(null); };
  const confirm = async () => {
    if (!request) return;
    setBusy(true);
    try { await request.run(); setRequest(null); } finally { setBusy(false); }
  };
  const element = <Dialog open={Boolean(request)} title={request?.title ?? ''} onClose={close} footer={<>
    <button type="button" className="button" onClick={close} disabled={busy}>Cancel</button>
    <button type="button" className={`button ${request?.danger ? 'danger' : 'primary'}`} onClick={() => void confirm()} disabled={busy}>{busy ? 'Working…' : request?.confirmLabel}</button>
  </>}>{request?.body}</Dialog>;
  return { ask: setRequest, element };
};

export const SecretDialog = ({ secret, onClose, audience }: { secret: string; onClose: () => void; audience: string }) =>
  <Dialog open={Boolean(secret)} title="Copy this API key now" onClose={onClose} footer={<button type="button" className="button primary" onClick={onClose}>I have saved it</button>}>
    <p>This is the only time the full key is shown. {audience}</p>
    <div className="secret-field"><code>{secret}</code><CopyButton value={secret} label="Copy key" className="button primary" /></div>
    <p className="hint">Store it in a backend environment variable or secret manager. Never put it in browser or mobile app code.</p>
  </Dialog>;
