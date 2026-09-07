import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';

export type Organization = { id: string; name: string; role: 'OWNER' | 'ADMIN' | 'MEMBER'; accessStatus: 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED'; projectCount?: number; accessRequestedAt?: string | null };
type User = { id: string; name: string; email: string };
type AuthState = { user: User | null; organizations: Organization[]; isPlatformAdmin: boolean; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void> };
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    try {
      const session = await api<{ user: User; isPlatformAdmin: boolean }>('/auth/session');
      const orgs = await api<Organization[]>('/organizations');
      setUser(session.user); setOrganizations(orgs); setIsPlatformAdmin(session.isPlatformAdmin);
    } catch { setUser(null); setOrganizations([]); setIsPlatformAdmin(false); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); localStorage.removeItem('localprice_organization'); setUser(null); setOrganizations([]); setIsPlatformAdmin(false); };
  const value = useMemo(() => ({ user, organizations, isPlatformAdmin, loading, refresh, logout }), [user, organizations, isPlatformAdmin, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('AuthProvider is missing');
  return context;
};
