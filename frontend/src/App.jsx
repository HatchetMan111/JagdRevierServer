import React, { useCallback, useEffect, useState } from "react";

import AuthScreen from "./components/AuthScreen";
import MapView from "./components/MapView";
import { Modal, ToastStack } from "./components/ui";
import {
  APP_VERSION,
  formatDateTime,
  formatTemperature,
  formatWind,
  moonInfo,
  weatherInfo,
  windArrowRotation,
  windDirection,
} from "./constants";
import BookingsPage from "./pages/BookingsPage";
import DamagesPage from "./pages/DamagesPage";
import DiaryPage from "./pages/DiaryPage";
import KillsPage from "./pages/KillsPage";
import MorePage from "./pages/MorePage";
import SettingsPage from "./pages/SettingsPage";
import SightingsPage from "./pages/SightingsPage";
import StatsPage from "./pages/StatsPage";
import TasksPage from "./pages/TasksPage";
import WeaponsPage from "./pages/WeaponsPage";
import { checkDueBookingReminders, remindersEnabled } from "./reminders";
import { useApp } from "./store";

const SIDEBAR_ITEMS = [
  { key: "map", label: "Karte", icon: "🗺️" },
  { key: "diary", label: "Jagdtagebuch", icon: "📖" },
  { key: "sightings", label: "Sichtungen", icon: "👁️" },
  { key: "kills", label: "Strecke", icon: "🎯" },
  { key: "bookings", label: "Ansitz", icon: "📅" },
  { key: "tasks", label: "Aufgaben", icon: "✅" },
  { key: "damages", label: "Wildschaden", icon: "🚧" },
  { key: "stats", label: "Statistik", icon: "📊" },
  { key: "weapons", label: "Waffen", icon: "🔫" },
];

const BOTTOM_ITEMS = [
  { key: "map", label: "Karte", icon: "🗺️" },
  { key: "diary", label: "Tagebuch", icon: "📖" },
  { key: "sightings", label: "Sichtungen", icon: "👁️" },
  { key: "kills", label: "Strecke", icon: "🎯" },
  { key: "more", label: "Mehr", icon: "☰" },
];

const MORE_TABS = ["bookings", "tasks", "damages", "stats", "weapons", "settings"];
const ALL_TABS = ["map", "diary", "sightings", "kills", "bookings", "tasks", "damages", "stats", "weapons", "settings", "more"];

function tabFromHash() {
  const raw = (window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
  return ALL_TABS.includes(raw) ? raw : "map";
}

function SunTime({ iso }) {
  if (!iso) return "—";
  const match = String(iso).match(/T(\d{2}:\d{2})/);
  return match ? match[1] : iso;
}

export default function App() {
  const {
    booted,
    user,
    revier,
    items,
    weather,
    online,
    syncing,
    pendingCount,
    lastSync,
    bootError,
    syncNow,
    toasts,
    logout,
  } = useApp();
  const [tab, setTab] = useState(tabFromHash);
  const [weatherOpen, setWeatherOpen] = useState(false);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((next) => {
    setTab(next);
    if (window.location.hash !== `#/${next}`) {
      window.location.hash = `#/${next}`;
    }
    const content = document.querySelector(".content");
    if (content) content.scrollTop = 0;
  }, []);

  useEffect(() => {
    if (!user || !remindersEnabled()) return undefined;
    const run = () => {
      checkDueBookingReminders(Object.values(items || {}));
    };
    run();
    const interval = setInterval(run, 60000);
    return () => clearInterval(interval);
  }, [user, items]);

  const moon = moonInfo();
  const wInfo = weather ? weatherInfo(weather.code) : null;

  if (!booted) {
    return (
      <div className="boot-screen">
        <img src="/favicon.svg" alt="" className="boot-logo" />
        <h1>RevierCockpit</h1>
        <div className="spinner-wrap">
          <span className="spinner" aria-hidden="true" />
          <span>Wird geladen …</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen />
        <ToastStack toasts={toasts} />
      </>
    );
  }

  if (!revier) {
    return (
      <div className="boot-screen">
        <img src="/favicon.svg" alt="" className="boot-logo" />
        <h1>RevierCockpit</h1>
        {online ? (
          <div className="spinner-wrap">
            <span className="spinner" aria-hidden="true" />
            <span>Revier wird geladen …</span>
          </div>
        ) : (
          <p className="boot-error">
            Offline und noch keine Revierdaten lokal gespeichert. Bitte einmal online anmelden.
          </p>
        )}
      </div>
    );
  }

  const renderPage = () => {
    if (tab === "diary") return <DiaryPage />;
    if (tab === "sightings") return <SightingsPage />;
    if (tab === "kills") return <KillsPage />;
    if (tab === "bookings") return <BookingsPage />;
    if (tab === "tasks") return <TasksPage />;
    if (tab === "damages") return <DamagesPage />;
    if (tab === "stats") return <StatsPage />;
    if (tab === "weapons") return <WeaponsPage />;
    if (tab === "settings") return <SettingsPage />;
    if (tab === "more") return <MorePage />;
    return <MapView />;
  };

  const syncLabel = !online
    ? "Offline"
    : syncing
      ? "Synchronisiert …"
      : pendingCount > 0
        ? `${pendingCount} wartet`
        : "Synchron";
  const syncClass = !online
    ? "sync-chip is-offline"
    : syncing || pendingCount > 0
      ? "sync-chip is-pending"
      : "sync-chip is-ok";

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Hauptnavigation">
        <div className="sidebar-brand">
          <img src="/favicon.svg" alt="" className="sidebar-logo" />
          <div>
            <strong>RevierCockpit</strong>
            <span>{revier.name}</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          {SIDEBAR_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-item${tab === item.key ? " is-active" : ""}`}
              onClick={() => navigate(item.key)}
              aria-current={tab === item.key ? "page" : undefined}
            >
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          <button
            type="button"
            className={`nav-item${tab === "settings" ? " is-active" : ""}`}
            onClick={() => navigate("settings")}
            aria-current={tab === "settings" ? "page" : undefined}
          >
            <span aria-hidden="true">⚙️</span>
            <span>Einstellungen</span>
          </button>
          <div className="sidebar-user">
            <div className="user-avatar" aria-hidden="true">
              {(user.display_name || user.username || "?").slice(0, 1).toUpperCase()}
            </div>
            <div className="sidebar-user-info">
              <strong>{user.display_name}</strong>
              <span>{user.role === "admin" ? "Administrator" : user.role === "guest" ? "Gast" : "Jäger"}</span>
            </div>
            <button type="button" className="icon-btn icon-btn--light" onClick={logout} aria-label="Abmelden" title="Abmelden">
              ⎋
            </button>
          </div>
          <span className="sidebar-version">v{APP_VERSION}</span>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-left">
            <img src="/favicon.svg" alt="" className="topbar-logo" />
            <div className="topbar-title">
              <strong>{revier.name}</strong>
              <span>RevierCockpit</span>
            </div>
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className="weather-chip"
              onClick={() => setWeatherOpen(true)}
              aria-label="Wetter und Mondphase anzeigen"
              title="Wetter & Mondphase"
            >
              {weather ? <span aria-hidden="true">{wInfo.emoji}</span> : null}
              {weather ? (
                <span className="weather-temp">
                  {Math.round(Number(weather.temp))}°
                </span>
              ) : null}
              {weather ? (
                <span className="weather-wind-chip" title={`Wind ${formatWind(weather.wind, weather.wind_dir)}`}>
                  <span
                    className="wind-arrow"
                    aria-hidden="true"
                    style={{ transform: `rotate(${windArrowRotation(weather.wind_dir)}deg)` }}
                  >
                    ↑
                  </span>
                  <span className="weather-wind-label">{windDirection(weather.wind_dir)}</span>
                </span>
              ) : null}
              <span aria-hidden="true">{moon.emoji}</span>
            </button>
            <button
              type="button"
              className={syncClass}
              onClick={() => {
                if (online) syncNow();
              }}
              title={lastSync ? `Zuletzt: ${formatDateTime(lastSync)}` : "Synchronisierung"}
              aria-label={`Synchronisierung: ${syncLabel}`}
            >
              <span className="sync-dot" aria-hidden="true" />
              <span className="sync-text">{syncLabel}</span>
            </button>
            <button
              type="button"
              className="topbar-user"
              onClick={() => navigate("settings")}
              aria-label="Einstellungen und Konto"
              title="Einstellungen & Konto"
            >
              {(user.display_name || user.username || "?").slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>

        {(!online || pendingCount > 0) && (
          <div className={`status-banner${online ? "" : " is-offline"}`} role="status">
            {!online
              ? pendingCount > 0
                ? `Offline – ${pendingCount} Änderung${pendingCount === 1 ? "" : "en"} lokal gespeichert und ${pendingCount === 1 ? "wird" : "werden"} synchronisiert, sobald Verbindung besteht.`
                : "Offline – Änderungen werden lokal gespeichert und später synchronisiert."
              : `${pendingCount} Änderung${pendingCount === 1 ? "" : "en"} warten auf Synchronisierung.`}
          </div>
        )}
        {online && bootError ? (
          <div className="status-banner is-offline" role="status">
            {bootError}
          </div>
        ) : null}

        <main className={`content${tab === "map" ? " content--map" : ""}`}>{renderPage()}</main>

        <nav className="bottom-nav" aria-label="Navigation">
          {BOTTOM_ITEMS.map((item) => {
            const active =
              tab === item.key || (item.key === "more" && MORE_TABS.includes(tab));
            return (
              <button
                key={item.key}
                type="button"
                className={`bottom-nav-item${active ? " is-active" : ""}`}
                onClick={() => navigate(item.key)}
                aria-current={active ? "page" : undefined}
              >
                <span className="bottom-nav-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <Modal
        open={weatherOpen}
        onClose={() => setWeatherOpen(false)}
        title="Wetter & Mond"
        subtitle="Für die Mitte des Reviers"
        size="sm"
      >
        <div className="weather-panel">
          <div className="weather-now">
            <span className="weather-big-emoji" aria-hidden="true">
              {wInfo ? wInfo.emoji : "🌤️"}
            </span>
            <div>
              <strong>{weather ? formatTemperature(weather.temp) : "Keine Wetterdaten"}</strong>
              <span>
                {weather
                  ? `${wInfo.label} · gefühlt ${Math.round(Number(weather.feels))} °C`
                  : "Wird geladen, sobald eine Verbindung besteht."}
              </span>
            </div>
          </div>
          {weather ? (
            <dl className="weather-grid">
              <div>
                <dt>Wind</dt>
                <dd className="weather-wind-value">
                  <span
                    className="wind-arrow"
                    aria-hidden="true"
                    style={{ transform: `rotate(${windArrowRotation(weather.wind_dir)}deg)` }}
                  >
                    ↑
                  </span>{" "}
                  {formatWind(weather.wind, weather.wind_dir)}
                </dd>
              </div>
              <div>
                <dt>Niederschlag</dt>
                <dd>{Number(weather.precipitation || 0).toFixed(1).replace(".", ",")} mm</dd>
              </div>
              <div>
                <dt>Sonnenaufgang</dt>
                <dd>{SunTime(weather.sunrise)}</dd>
              </div>
              <div>
                <dt>Sonnenuntergang</dt>
                <dd>{SunTime(weather.sunset)}</dd>
              </div>
            </dl>
          ) : null}
          <div className="moon-box">
            <span className="moon-emoji" aria-hidden="true">
              {moon.emoji}
            </span>
            <div>
              <strong>{moon.name}</strong>
              <span>{moon.illumination} % beleuchtet</span>
            </div>
          </div>
          {weather ? (
            <p className="weather-foot">
              Wetterstand: {formatDateTime(weather.fetched_at)} · Quelle: Open-Meteo
            </p>
          ) : null}
        </div>
      </Modal>

      <ToastStack toasts={toasts} />
    </div>
  );
}
