import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';

export type Organization = { id: string; name: string; role: 'OWNER' | 'ADMIN' | 'MEMBER'; accessStatus: 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED'; projectCount?: number };
type User = { id: string; name: string; email: string };
type AuthState = { user: User | null; organizations: Organization[]; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void> };
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    try {
      const session = await api<{ user: User }>('/auth/session');
      const orgs = await api<Organization[]>('/organizations');
      setUser(session.user); setOrganizations(orgs);
    } catch { setUser(null); setOrganizations([]); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); setOrganizations([]); };
  const value = useMemo(() => ({ user, organizations, loading, refresh, logout }), [user, organizations, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('AuthProvider is missing');
  return context;
};
