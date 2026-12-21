import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiClient, getStoredToken, normalizeApiError, setStoredToken } from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => getStoredToken());
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()));

  const logout = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
  }, []);

  const refreshMe = useCallback(async () => {
    const activeToken = getStoredToken();
    if (!activeToken) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const res = await apiClient.get("/users/me");
      const me = res.data?.data || null;
      setUser(me);
      setLoading(false);
      return me;
    } catch {
      logout();
      setLoading(false);
      return null;
    }
  }, [logout]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (email, password) => {
    try {
      const res = await apiClient.post("/auth/login", { email, password });
      const payload = res.data?.data;
      setStoredToken(payload.access_token);
      setToken(payload.access_token);
      setUser(payload.user);
      return { ok: true, user: payload.user };
    } catch (err) {
      return { ok: false, result: normalizeApiError(err) };
    }
  }, []);

  const register = useCallback(async (email, password) => {
    try {
      const res = await apiClient.post("/auth/register", { email, password });
      return { ok: true, user: res.data?.data };
    } catch (err) {
      return { ok: false, result: normalizeApiError(err) };
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, refreshMe }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
