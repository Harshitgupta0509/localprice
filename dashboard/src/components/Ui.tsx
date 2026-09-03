import type { ReactNode } from 'react';

export const PageHeader = ({ title, description, action }: { title: string; description: string; action?: ReactNode }) => <header className="page-header"><div><h1>{title}</h1><p>{description}</p></div>{action}</header>;
export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => <section className={`card ${className}`}>{children}</section>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export const ErrorNotice = ({ message }: { message: string }) => <div className="notice error">{message}</div>;
export const Status = ({ value }: { value: string }) => <span className={`status ${value.toLowerCase()}`}>{value}</span>;
