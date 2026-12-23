import React, { useEffect, useMemo, useState } from "react";

import { api } from "../api";
import { ConfirmDialog, Field, PageHeader, Spinner } from "../components/ui";
import { APP_VERSION, TILE_LAYERS, formatDateTime, parseCoord } from "../constants";
import { clearTiles, tileStats } from "../db";
import { useApp } from "../store";

const ROLE_LABELS = {
  admin: "Administrator",
  member: "Jäger",
  guest: "Gast (nur Lesen)",
};

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export default function SettingsPage() {
  const {
    revier,
    updateRevier,
    users,
    user,
    logout,
    online,
    syncing,
    lastSync,
    syncNow,
    toast,
  } = useApp();
  const [form, setForm] = useState(() => ({
    name: revier?.name || "",
    center_lat: revier?.center_lat ?? "",
    center_lng: revier?.center_lng ?? "",
    zoom: revier?.zoom ?? 12,
    tile_layer: revier?.tile_layer || "osm",
  }));
  const [stats, setStats] = useState({ count: 0, bytes: 0 });
  const [confirm, setConfirm] = useState(null);
  const [newUser, setNewUser] = useState({
    username: "",
    display_name: "",
    password: "",
    role: "member",
  });
  const [userBusy, setUserBusy] = useState(false);
  const [statsLoading, setStatsLoading] = useState(true);

  useEffect(() => {
    if (!revier) return;
    setForm({
      name: revier.name || "",
      center_lat: revier.center_lat ?? "",
      center_lng: revier.center_lng ?? "",
      zoom: revier.zoom ?? 12,
      tile_layer: revier.tile_layer || "osm",
    });
  }, [revier?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshStats = async () => {
    setStatsLoading(true);
    const next = await tileStats();
    setStats(next);
    setStatsLoading(false);
  };

  useEffect(() => {
    refreshStats();
  }, []);

  const isAdmin = user?.role === "admin";
  const isGuest = user?.role === "guest";
  const secure = typeof window !== "undefined" && window.isSecureContext;

  const saveRevier = (event) => {
    event.preventDefault();
    const name = form.name.trim();
    const lat = parseCoord(form.center_lat);
    const lng = parseCoord(form.center_lng);
    const zoom = Number(form.zoom);
    if (!name) return toast("Bitte einen Reviernamen angeben.", "error");
    if (!Number.isFinite(lat) || lat < -90 || lat > 90)
      return toast("Breitengrad muss zwischen -90 und 90 liegen.", "error");
    if (!Number.isFinite(lng) || lng < -180 || lng > 180)
      return toast("Längengrad muss zwischen -180 und 180 liegen.", "error");
    if (!Number.isInteger(zoom) || zoom < 3 || zoom > 18)
      return toast("Zoom muss zwischen 3 und 18 liegen.", "error");
    updateRevier({
      name,
      center_lat: Number(lat.toFixed(6)),
      center_lng: Number(lng.toFixed(6)),
      zoom,
      tile_layer: form.tile_layer,
    });
    toast("Reviereinstellungen gespeichert.", "success");
  };

  const createUser = async (event) => {
    event.preventDefault();
    if (userBusy) return;
    if (newUser.password.length < 8) {
      toast("Passwort muss mindestens 8 Zeichen lang sein.", "error");
      return;
    }
    setUserBusy(true);
    try {
      await api.post("/api/users", newUser);
      setNewUser({ username: "", display_name: "", password: "", role: "member" });
      await syncNow();
      toast("Benutzer angelegt.", "success");
    } catch (err) {
      toast(err.message || "Benutzer konnte nicht angelegt werden.", "error");
    } finally {
      setUserBusy(false);
    }
  };

  const deleteUser = async (target) => {
    try {
      await api.del(`/api/users/${target.id}`);
      await syncNow();
      toast("Benutzer gelöscht.", "success");
    } catch (err) {
      toast(err.message || "Benutzer konnte nicht gelöscht werden.", "error");
    }
  };

  const members = useMemo(
    () => [...users].sort((a, b) => a.display_name.localeCompare(b.display_name, "de")),
    [users]
  );

  return (
    <div className="page">
      <PageHeader
        icon="⚙️"
        title="Einstellungen"
        subtitle="Revier, Offline-Karten, Benutzer und Konto"
      />

      <div className="settings-grid">
        <section className="settings-card">
          <h2>Revier</h2>
          <form className="form-grid" onSubmit={saveRevier}>
            <Field label="Reviername">
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                maxLength={80}
                disabled={isGuest}
              />
            </Field>
            <div className="form-row-2">
              <Field label="Mitte – Breitengrad">
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.center_lat}
                  onChange={(e) => setForm((prev) => ({ ...prev, center_lat: e.target.value }))}
                  disabled={isGuest}
                />
              </Field>
              <Field label="Mitte – Längengrad">
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.center_lng}
                  onChange={(e) => setForm((prev) => ({ ...prev, center_lng: e.target.value }))}
                  disabled={isGuest}
                />
              </Field>
            </div>
            <div className="form-row-2">
              <Field label="Start-Zoom">
                <input
                  type="number"
                  min={3}
                  max={18}
                  value={form.zoom}
                  onChange={(e) => setForm((prev) => ({ ...prev, zoom: e.target.value }))}
                  disabled={isGuest}
                />
              </Field>
              <Field label="Kartenhintergrund">
                <select
                  value={form.tile_layer}
                  onChange={(e) => setForm((prev) => ({ ...prev, tile_layer: e.target.value }))}
                  disabled={isGuest}
                >
                  {Object.entries(TILE_LAYERS).map(([key, def]) => (
                    <option key={key} value={key}>
                      {def.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="settings-hint">
              Mitte und Zoom werden für Wetterdaten und den 🎯-Knopf auf der Karte verwendet.
            </p>
            <div className="settings-actions">
              <button type="submit" className="btn btn-primary" disabled={isGuest}>
                Revier speichern
              </button>
            </div>
          </form>

          <div className="settings-subblock">
            <h3>Reviergrenze</h3>
            <p className="settings-hint">
              {revier?.boundary?.length >= 3
                ? `${revier.boundary.length} Punkte gespeichert. Zeichnen oder ändern im Kartenpanel (🗺️).`
                : "Noch keine Grenze. Auf der Karte im Panel 🗺️ „Grenze zeichnen“ starten."}
            </p>
            {revier?.boundary?.length >= 3 && !isGuest ? (
              <button
                type="button"
                className="btn btn-small btn-danger-ghost"
                onClick={() =>
                  setConfirm({
                    title: "Reviergrenze löschen?",
                    message: "Die gespeicherte Reviergrenze wird für alle Nutzer entfernt.",
                    confirmLabel: "Grenze löschen",
                    onConfirm: () => {
                      updateRevier({ boundary: [] });
                      toast("Reviergrenze gelöscht.", "success");
                    },
                  })
                }
              >
                Grenze löschen
              </button>
            ) : null}
          </div>
        </section>

        <section className="settings-card">
          <h2>Offline-Karten & PWA</h2>
          {statsLoading ? (
            <Spinner label="Kachel-Cache wird gelesen …" />
          ) : (
            <p className="settings-value">
              {stats.count} Kacheln gespeichert · {formatBytes(stats.bytes)}
            </p>
          )}
          <p className="settings-hint">
            Offline-Karten werden pro Browser in IndexedDB gespeichert. Den Download startest du auf
            der Karte im Panel 🗺️ für den aktuellen Kartenausschnitt.
          </p>
          <div className="settings-actions">
            <button
              type="button"
              className="btn btn-small btn-secondary"
              onClick={refreshStats}
            >
              Aktualisieren
            </button>
            <button
              type="button"
              className="btn btn-small btn-ghost"
              disabled={!stats.count}
              onClick={async () => {
                await clearTiles();
                await refreshStats();
                toast("Offline-Karten-Cache geleert.", "success");
              }}
            >
              Cache leeren
            </button>
          </div>
          <div className={`info-box ${secure ? "info-box--ok" : "info-box--warn"}`}>
            {secure
              ? "HTTPS/localhost aktiv: Service Worker und PWA-Installation stehen zur Verfügung."
              : "LAN-HTTP erkannt: Daten funktionieren offline über IndexedDB, aber vollständiger Offline-Start (Service Worker) und GPS brauchen HTTPS bzw. localhost."}
          </div>
        </section>

        <section className="settings-card">
          <h2>Konto & Synchronisierung</h2>
          <p className="settings-value">
            Angemeldet als <strong>{user?.display_name}</strong> ({user?.username}) ·{" "}
            {ROLE_LABELS[user?.role] || user?.role}
          </p>
          <p className="settings-hint">
            Stand: {lastSync ? formatDateTime(lastSync) : "noch nicht synchronisiert"} ·{" "}
            {online ? "online" : "offline"}
            {syncing ? " · synchronisiert …" : ""}
          </p>
          <div className="settings-actions">
            <button
              type="button"
              className="btn btn-small btn-secondary"
              onClick={() => syncNow()}
              disabled={syncing}
            >
              Jetzt synchronisieren
            </button>
            <button type="button" className="btn btn-small btn-danger-ghost" onClick={logout}>
              Abmelden
            </button>
          </div>
        </section>

        {isAdmin ? (
          <section className="settings-card settings-card--wide">
            <h2>Benutzer</h2>
            <p className="settings-hint">
              Administrator kann alles verwalten. Jäger dürfen erfassen und bearbeiten. Gäste sehen
              nur lesend.
            </p>
            <div className="user-list">
              {members.map((member) => (
                <div key={member.id} className="user-row">
                  <div className="user-avatar" aria-hidden="true">
                    {(member.display_name || member.username || "?").slice(0, 1).toUpperCase()}
                  </div>
                  <div className="user-info">
                    <strong>{member.display_name}</strong>
                    <span>
                      @{member.username} · {ROLE_LABELS[member.role] || member.role}
                    </span>
                  </div>
                  {member.id !== user?.id ? (
                    <button
                      type="button"
                      className="btn btn-small btn-danger-ghost"
                      onClick={() =>
                        setConfirm({
                          title: "Benutzer löschen?",
                          message: `„${member.display_name}“ (@${member.username}) kann danach nicht mehr anmelden. Bestehende Einträge bleiben erhalten.`,
                          confirmLabel: "Benutzer löschen",
                          onConfirm: () => deleteUser(member),
                        })
                      }
                    >
                      Löschen
                    </button>
                  ) : (
                    <span className="pill">Du</span>
                  )}
                </div>
              ))}
            </div>

            <form className="form-grid user-form" onSubmit={createUser}>
              <h3>Neuen Benutzer anlegen</h3>
              <div className="form-row-2">
                <Field label="Benutzername">
                  <input
                    type="text"
                    value={newUser.username}
                    onChange={(e) => setNewUser((p) => ({ ...p, username: e.target.value }))}
                    placeholder="z. B. max.jaeger"
                    autoComplete="off"
                    required
                  />
                </Field>
                <Field label="Anzeigename">
                  <input
                    type="text"
                    value={newUser.display_name}
                    onChange={(e) => setNewUser((p) => ({ ...p, display_name: e.target.value }))}
                    placeholder="z. B. Max Jäger"
                    required
                  />
                </Field>
              </div>
              <div className="form-row-2">
                <Field label="Passwort (min. 8 Zeichen)">
                  <input
                    type="password"
                    value={newUser.password}
                    onChange={(e) => setNewUser((p) => ({ ...p, password: e.target.value }))}
                    minLength={8}
                    autoComplete="new-password"
                    required
                  />
                </Field>
                <Field label="Rolle">
                  <select
                    value={newUser.role}
                    onChange={(e) => setNewUser((p) => ({ ...p, role: e.target.value }))}
                  >
                    <option value="member">Jäger</option>
                    <option value="guest">Gast (nur Lesen)</option>
                    <option value="admin">Administrator</option>
                  </select>
                </Field>
              </div>
              <div className="settings-actions">
                <button type="submit" className="btn btn-primary" disabled={userBusy}>
                  {userBusy ? "Lege an …" : "Benutzer anlegen"}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="settings-card">
          <h2>Über RevierCockpit</h2>
          <p className="settings-value">Version {APP_VERSION}</p>
          <p className="settings-hint">
            Self-hosted Revierverwaltung auf eigenem Proxmox-LXC. Alle Daten liegen auf deinem
            Server; Offline-Änderungen werden beim nächsten Kontakt synchronisiert.
          </p>
          <p className="settings-hint">
            Karten: © OpenStreetMap-Mitwirkende (ODbL), OpenTopoMap (CC-BY-SA). Wetter:
            Open-Meteo.
          </p>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel || "Bestätigen"}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm?.onConfirm?.()}
      />
    </div>
  );
}
