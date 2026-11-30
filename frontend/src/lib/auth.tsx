/*
 * Auth state.
 *
 * The session lives in HttpOnly cookies, so React never holds a
 * token. The readable dv_session marker cookie ("1") tells the app
 * whether a session might exist: when it is absent the user is
 * certainly logged out, so the boot /auth/me call is skipped (this
 * also keeps a logged-out landing load from firing auth calls).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { authApi, type User } from "./client";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{
    totp_required: boolean;
    pre_token?: string;
  }>;
  verifyTotp: (pre_token: string, code: string) => Promise<void>;
  register: (email: string, password: string) => Promise<string>;
  verifyEmail: (email: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function hasSessionMarker(): boolean {
  return document.cookie
    .split(";")
    .some((c) => c.trim().startsWith("dv_session="));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    if (!hasSessionMarker()) {
      setUser(null);
      return;
    }
    try {
      setUser(await authApi.me());
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refreshUser().finally(() => setLoading(false));
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authApi.login(email, password);
    if (res.totp_required) {
      return { totp_required: true, pre_token: res.pre_token };
    }
    await refreshUser();
    return { totp_required: false };
  }, [refreshUser]);

  const verifyTotp = useCallback(
    async (pre_token: string, code: string) => {
      await authApi.verifyTotp(pre_token, code);
      await refreshUser();
    },
    [refreshUser],
  );

  const register = useCallback(async (email: string, password: string) => {
    const res = await authApi.register(email, password);
    return res.message;
  }, []);

  const verifyEmail = useCallback(async (email: string, code: string) => {
    await authApi.verifyEmail(email, code);
    await refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      login,
      verifyTotp,
      register,
      verifyEmail,
      logout,
      refreshUser,
    }),
    [user, loading, login, verifyTotp, register, verifyEmail, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
