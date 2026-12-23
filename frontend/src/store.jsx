import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { api } from "./api";
import { clearUserData, kvGet, kvSet } from "./db";
import { uuid } from "./constants";

const AppContext = createContext(null);

const EMPTY_DATA = {
  revier: null,
  items: {},
  users: [],
  dirtyItems: [],
  dirtyRevier: false,
  lastSync: null,
};

export function AppProvider({ children }) {
  const [booted, setBooted] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [user, setUser] = useState(null);
  const [data, setData] = useState(EMPTY_DATA);
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const [syncing, setSyncing] = useState(false);
  const [bootError, setBootError] = useState(null);
  const [weather, setWeather] = useState(null);
  const [toasts, setToasts] = useState([]);

  const dataRef = useRef(EMPTY_DATA);
  const userRef = useRef(null);
  const onlineRef = useRef(online);
  const syncingRef = useRef(false);
  const syncTimerRef = useRef(null);

  const toast = useCallback((message, type = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const persist = useCallback(() => {
    kvSet("state", { user: userRef.current, data: dataRef.current });
  }, []);

  const applyData = useCallback(
    (next) => {
      dataRef.current = next;
      setData(next);
      persist();
    },
    [persist]
  );

  const setUserBoth = useCallback(
    (nextUser) => {
      userRef.current = nextUser;
      setUser(nextUser);
      persist();
    },
    [persist]
  );

  const setOnlineBoth = useCallback((value) => {
    onlineRef.current = value;
    setOnline(value);
  }, []);

  const syncNow = useCallback(async () => {
    if (syncingRef.current || !userRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    const current = dataRef.current;
    const dirtyList = (current.dirtyItems || [])
      .map((id) => current.items[id])
      .filter(Boolean);
    const hasChanges =
      dirtyList.length > 0 || Boolean(current.dirtyRevier && current.revier);
    try {
      let response;
      if (hasChanges) {
        const payload = { items: dirtyList };
        if (current.dirtyRevier && current.revier) payload.revier = current.revier;
        response = await api.post("/api/sync", payload);
      } else {
        response = await api.get("/api/sync");
      }

      const latest = dataRef.current;
      const serverItems = {};
      for (const item of response.items || []) serverItems[item.id] = item;
      const mergedItems = { ...serverItems };
      const remainingDirty = new Set();
      for (const id of latest.dirtyItems || []) {
        const localItem = latest.items[id];
        if (!localItem) continue;
        const serverItem = serverItems[id];
        if (!serverItem || String(localItem.updated_at) > String(serverItem.updated_at)) {
          mergedItems[id] = localItem;
          remainingDirty.add(id);
        }
      }

      let mergedRevier = response.revier || latest.revier;
      let dirtyRevier = false;
      if (
        latest.dirtyRevier &&
        latest.revier &&
        mergedRevier &&
        String(latest.revier.updated_at) > String(mergedRevier.updated_at)
      ) {
        mergedRevier = latest.revier;
        dirtyRevier = true;
      }

      applyData({
        revier: mergedRevier,
        items: mergedItems,
        users: response.users || latest.users || [],
        dirtyItems: [...remainingDirty],
        dirtyRevier,
        lastSync: response.server_time || new Date().toISOString(),
      });
      setOnlineBoth(true);
      setSetupRequired(false);
    } catch (err) {
      if (err.status === 401) {
        setUserBoth(null);
        toast("Sitzung abgelaufen – bitte neu anmelden.", "error");
      } else if (err.network) {
        setOnlineBoth(false);
      } else {
        toast(err.message || "Synchronisierung fehlgeschlagen.", "error");
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [applyData, setOnlineBoth, setUserBoth, toast]);

  const queueSync = useCallback(() => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null;
      if (onlineRef.current) syncNow();
    }, 450);
  }, [syncNow]);

  // Boot: lokalen Stand laden, dann Server-Status abfragen.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cached = await kvGet("state");
      if (cached && cached.data) {
        const merged = { ...EMPTY_DATA, ...cached.data };
        dataRef.current = merged;
        if (!cancelled) setData(merged);
        if (cached.user) {
          userRef.current = cached.user;
          if (!cancelled) setUser(cached.user);
        }
      }
      const cachedWeather = await kvGet("weather");
      if (cachedWeather && !cancelled) setWeather(cachedWeather);
      try {
        const status = await api.get("/api/auth/status");
        if (cancelled) return;
        setOnlineBoth(true);
        setSetupRequired(Boolean(status.setup_required));
        setBootError(null);
        if (status.authenticated && status.user) {
          setUserBoth(status.user);
        } else if (userRef.current) {
          setUserBoth(null);
        }
      } catch (err) {
        if (cancelled) return;
        setBootError(err.message || "Server nicht erreichbar.");
        if (err.network || err.status === undefined) setOnlineBoth(false);
      } finally {
        if (!cancelled) setBooted(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setOnlineBoth, setUserBoth]);

  // Nach Login / Boot synchronisieren.
  useEffect(() => {
    if (booted && user) syncNow();
  }, [booted, user, syncNow]);

  // Online-/Offline-Ereignisse.
  useEffect(() => {
    const handleOnline = () => {
      setOnlineBoth(true);
      if (userRef.current) {
        syncNow();
      } else {
        api
          .get("/api/auth/status")
          .then((status) => {
            setSetupRequired(Boolean(status.setup_required));
            setBootError(null);
            if (status.authenticated && status.user) setUserBoth(status.user);
          })
          .catch(() => {});
      }
    };
    const handleOffline = () => setOnlineBoth(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [setOnlineBoth, setUserBoth, syncNow]);

  // Periodisch + beim Zurückkehren in den Tab synchronisieren.
  useEffect(() => {
    if (!user) return undefined;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible" && onlineRef.current) syncNow();
    }, 30000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && onlineRef.current && userRef.current) {
        syncNow();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user, syncNow]);

  const register = useCallback(
    async (payload) => {
      const res = await api.post("/api/auth/register", payload);
      setUserBoth(res.user);
      setSetupRequired(false);
      setBootError(null);
      await syncNow();
      return res.user;
    },
    [setUserBoth, syncNow]
  );

  const login = useCallback(
    async (payload) => {
      const res = await api.post("/api/auth/login", payload);
      setUserBoth(res.user);
      setSetupRequired(false);
      setBootError(null);
      await syncNow();
      return res.user;
    },
    [setUserBoth, syncNow]
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/api/auth/logout");
    } catch {
      /* auch offline abmelden */
    }
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = null;
    userRef.current = null;
    setUser(null);
    dataRef.current = EMPTY_DATA;
    setData(EMPTY_DATA);
    setWeather(null);
    await clearUserData();
  }, []);

  const guardWrite = useCallback(() => {
    const currentUser = userRef.current;
    if (!currentUser) return false;
    if (currentUser.role === "guest") {
      toast("Gast-Konten dürfen nur lesen.", "error");
      return false;
    }
    return true;
  }, [toast]);

  const upsertItem = useCallback(
    (kind, itemData, existingId = null) => {
      if (!guardWrite()) return null;
      const currentUser = userRef.current;
      const current = dataRef.current;
      const id = existingId || uuid();
      const existing = current.items[id];
      const item = {
        id,
        kind,
        data: itemData,
        updated_at: new Date().toISOString(),
        deleted: false,
        created_by: existing?.created_by || currentUser.id,
        updated_by: currentUser.id,
      };
      const dirtyItems = current.dirtyItems.includes(id)
        ? current.dirtyItems
        : [...current.dirtyItems, id];
      applyData({
        ...current,
        items: { ...current.items, [id]: item },
        dirtyItems,
      });
      if (onlineRef.current) queueSync();
      else toast("Offline gespeichert – wird bei Verbindung synchronisiert.", "info");
      return item;
    },
    [applyData, guardWrite, queueSync, toast]
  );

  const deleteItem = useCallback(
    (id) => {
      if (!guardWrite()) return false;
      const current = dataRef.current;
      const existing = current.items[id];
      if (!existing) return false;
      const item = {
        ...existing,
        deleted: true,
        updated_at: new Date().toISOString(),
        updated_by: userRef.current.id,
      };
      const dirtyItems = current.dirtyItems.includes(id)
        ? current.dirtyItems
        : [...current.dirtyItems, id];
      applyData({
        ...current,
        items: { ...current.items, [id]: item },
        dirtyItems,
      });
      if (onlineRef.current) queueSync();
      else toast("Offline gelöscht – wird bei Verbindung synchronisiert.", "info");
      return true;
    },
    [applyData, guardWrite, queueSync, toast]
  );

  const updateRevier = useCallback(
    (patch) => {
      if (!guardWrite()) return null;
      const current = dataRef.current;
      const revier = {
        ...(current.revier || {}),
        ...patch,
        updated_at: new Date().toISOString(),
      };
      applyData({ ...current, revier, dirtyRevier: true });
      if (onlineRef.current) queueSync();
      else toast("Offline gespeichert – wird bei Verbindung synchronisiert.", "info");
      return revier;
    },
    [applyData, guardWrite, queueSync, toast]
  );

  const loadWeather = useCallback(async () => {
    const rev = dataRef.current.revier;
    if (!rev) return;
    const lat = rev.center_lat;
    const lng = rev.center_lng;
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
        `&longitude=${encodeURIComponent(lng)}` +
        "&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m" +
        "&daily=sunrise,sunset&timezone=Europe%2FBerlin&forecast_days=1";
      const res = await fetch(url);
      if (!res.ok) return;
      const json = await res.json();
      const cur = json.current || {};
      const daily = json.daily || {};
      const w = {
        temp: cur.temperature_2m,
        feels: cur.apparent_temperature,
        precipitation: cur.precipitation,
        code: cur.weather_code,
        wind: cur.wind_speed_10m,
        wind_dir: cur.wind_direction_10m,
        sunrise: daily.sunrise?.[0] || null,
        sunset: daily.sunset?.[0] || null,
        fetched_at: new Date().toISOString(),
      };
      setWeather(w);
      kvSet("weather", w);
    } catch {
      /* Wetter ist optional; gecachter Stand bleibt sichtbar */
    }
  }, []);

  useEffect(() => {
    if (!user || !data.revier) return;
    loadWeather();
  }, [user, data.revier?.center_lat, data.revier?.center_lng, loadWeather]);

  const pendingCount =
    (data.dirtyItems?.length || 0) + (data.dirtyRevier ? 1 : 0);

  const value = {
    booted,
    setupRequired,
    bootError,
    user,
    revier: data.revier,
    items: data.items,
    users: data.users,
    pendingCount,
    lastSync: data.lastSync,
    online,
    syncing,
    weather,
    toasts,
    toast,
    register,
    login,
    logout,
    upsertItem,
    deleteItem,
    updateRevier,
    syncNow,
    reloadWeather: loadWeather,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp muss innerhalb des AppProvider verwendet werden.");
  return ctx;
}
