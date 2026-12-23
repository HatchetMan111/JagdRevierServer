import React, { useState } from "react";

import { api } from "../api";
import { parseCoord } from "../constants";
import { useApp } from "../store";

const FEATURES = [
  ["🗺️", "Offline-Revierkarte", "Standort, Umkreis und Reviergrenze sofort startklar – auch ohne Netz."],
  ["📖", "Jagdtagebuch & Waffen", "Ansitze, Anblick, Wetter und Abschüsse mit Waffe dokumentieren."],
  ["👁️", "Sichtungen & Strecke", "Beobachtungen, Abschüsse und CSV-Streckenliste an einem Ort."],
  ["📶", "Self-hosted & offline", "Alle Daten auf deinem Server; PWA funktioniert komplett offline."],
];

export default function AuthScreen() {
  const { setupRequired, login, register, bootError, online } = useApp();
  const [mode, setMode] = useState(setupRequired ? "setup" : "login");
  const [form, setForm] = useState({
    username: "",
    display_name: "",
    password: "",
    revier_name: "Mein Revier",
    center_lat: "",
    center_lng: "",
    radius_km: "2",
    location_name: "",
  });
  const [geo, setGeo] = useState({
    query: "",
    results: [],
    searching: false,
    locating: false,
    error: "",
    notice: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    setMode(setupRequired ? "setup" : "login");
  }, [setupRequired]);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const setCoord = (key) => (event) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value, location_name: "" }));

  const searchPlace = async () => {
    const q = geo.query.trim();
    if (q.length < 2) {
      setGeo((prev) => ({ ...prev, error: "Bitte mindestens 2 Zeichen für Ort oder PLZ eingeben.", results: [] }));
      return;
    }
    setGeo((prev) => ({ ...prev, searching: true, error: "", notice: "", results: [] }));
    try {
      const res = await api.get(`/api/geo/search?q=${encodeURIComponent(q)}`);
      const results = res?.results || [];
      setGeo((prev) => ({
        ...prev,
        searching: false,
        results,
        error: results.length ? "" : "Kein Ort gefunden – bitte Schreibweise prüfen oder Koordinaten eingeben.",
      }));
    } catch (err) {
      setGeo((prev) => ({
        ...prev,
        searching: false,
        results: [],
        error: err.message || "Ortssuche fehlgeschlagen.",
      }));
    }
  };

  const choosePlace = (place) => {
    setForm((prev) => ({
      ...prev,
      center_lat: Number(place.latitude).toFixed(6),
      center_lng: Number(place.longitude).toFixed(6),
      location_name: place.label,
    }));
    setGeo((prev) => ({
      ...prev,
      results: [],
      notice: `Standort übernommen: ${place.label}`,
      error: "",
    }));
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setGeo((prev) => ({ ...prev, error: "Standortbestimmung wird von diesem Browser nicht unterstützt." }));
      return;
    }
    if (!window.isSecureContext) {
      setGeo((prev) => ({
        ...prev,
        error:
          "Standortzugriff braucht HTTPS (z. B. https://…:8443) oder localhost. Bitte Ort suchen oder Koordinaten eingeben.",
      }));
      return;
    }
    setGeo((prev) => ({ ...prev, locating: true, error: "", notice: "" }));
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((prev) => ({
          ...prev,
          center_lat: position.coords.latitude.toFixed(6),
          center_lng: position.coords.longitude.toFixed(6),
          location_name: "Mein Standort",
        }));
        setGeo((prev) => ({
          ...prev,
          locating: false,
          results: [],
          notice: "Standort übernommen – Karte startet dort.",
        }));
      },
      (err) => {
        let message = "Standort konnte nicht ermittelt werden.";
        if (err.code === 1) message = "Standortzugriff wurde abgelehnt – bitte Ort suchen oder Koordinaten eingeben.";
        if (err.code === 3) message = "Standortbestimmung hat zu lange gedauert.";
        setGeo((prev) => ({ ...prev, locating: false, error: message }));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (form.username.trim().length < 3) {
      setError("Benutzername muss mindestens 3 Zeichen lang sein.");
      return;
    }
    if (form.password.length < 8) {
      setError("Passwort muss mindestens 8 Zeichen lang sein.");
      return;
    }
    let payload;
    if (mode === "setup") {
      const lat = parseCoord(form.center_lat);
      const lng = parseCoord(form.center_lng);
      const radius = parseCoord(String(form.radius_km).replace(",", "."));
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        setError("Bitte Revierstandort festlegen: Ort suchen, Standort verwenden oder Breitengrad eingeben.");
        return;
      }
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
        setError("Bitte einen gültigen Längengrad zwischen -180 und 180 eingeben.");
        return;
      }
      if (!Number.isFinite(radius) || radius < 0.2 || radius > 50) {
        setError("Revierradius muss zwischen 0,2 und 50 km liegen.");
        return;
      }
      payload = {
        username: form.username.trim(),
        display_name: form.display_name.trim() || form.username.trim(),
        password: form.password,
        revier_name: form.revier_name.trim() || "Mein Revier",
        center_lat: Number(lat.toFixed(6)),
        center_lng: Number(lng.toFixed(6)),
        radius_km: Number(radius.toFixed(2)),
        location_name: (form.location_name || form.revier_name || "").trim().slice(0, 120),
      };
    } else {
      payload = { username: form.username.trim(), password: form.password };
    }
    setBusy(true);
    try {
      if (mode === "setup") {
        await register(payload);
      } else {
        await login(payload);
      }
    } catch (err) {
      setError(err.message || "Anmeldung fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-hero">
        <div className="auth-brand">
          <img src="/favicon.svg" alt="" className="auth-logo" />
          <div>
            <span className="auth-brand-name">RevierCockpit</span>
            <span className="auth-brand-sub">Jagd & Revierkarte</span>
          </div>
        </div>
        <h1>Dein Revier. Immer dabei.</h1>
        <p className="auth-lead">
          Offline-Karte, Jagdtagebuch, Waffen, Einrichtungen, Beobachtungen, Strecke und
          Ansitzplanung – self-hosted auf deinem eigenen Server, ohne Cloud-Zwang.
        </p>
        <ul className="auth-features">
          {FEATURES.map(([emoji, title, text]) => (
            <li key={title}>
              <span aria-hidden="true">{emoji}</span>
              <div>
                <strong>{title}</strong>
                <small>{text}</small>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="auth-card-wrap">
        <div className="auth-card">
          <h2>{mode === "setup" ? "Revier einrichten" : "Anmelden"}</h2>
          <p className="auth-card-sub">
            {mode === "setup"
              ? "Lege Admin-Konto, Revierstandort und Umkreis fest – die Karte startet direkt dort."
              : "Melde dich mit deinem Revierkonto an."}
          </p>

          {bootError ? (
            <div className="info-box info-box--warn" role="alert">
              Server nicht erreichbar: {bootError}. Bitte Verbindung prüfen und die Seite neu laden.
            </div>
          ) : null}
          {tokenNote(bootError, online)}
          {error ? (
            <div className="form-error" role="alert">
              {error}
            </div>
          ) : null}

          <form className="form-grid" onSubmit={submit}>
            <label className="field">
              <span className="field-label">Benutzername</span>
              <input
                type="text"
                value={form.username}
                onChange={set("username")}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck="false"
                placeholder="z. B. revierchef"
                required
              />
            </label>

            {mode === "setup" ? (
              <>
                <label className="field">
                  <span className="field-label">Anzeigename</span>
                  <input
                    type="text"
                    value={form.display_name}
                    onChange={set("display_name")}
                    autoComplete="name"
                    placeholder="z. B. Max Mustermann"
                    required
                  />
                </label>
                <label className="field">
                  <span className="field-label">Reviername</span>
                  <input
                    type="text"
                    value={form.revier_name}
                    onChange={set("revier_name")}
                    maxLength={80}
                    placeholder="z. B. Waldrevier Sonnenberg"
                    required
                  />
                </label>

                <div className="setup-location">
                  <h3>Revierstandort & Umkreis</h3>
                  <p className="settings-hint">
                    Die Karte startet am Standort und zeichnet die Reviergrenze als Kreis mit dem
                    gewählten Radius ein.
                  </p>

                  <div className="setup-search-row">
                    <label className="field">
                      <span className="field-label">Ort oder PLZ</span>
                      <input
                        type="text"
                        value={geo.query}
                        onChange={(event) =>
                          setGeo((prev) => ({ ...prev, query: event.target.value, error: "" }))
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            searchPlace();
                          }
                        }}
                        placeholder="z. B. 70173 Stuttgart"
                        maxLength={80}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary setup-search-btn"
                      onClick={searchPlace}
                      disabled={geo.searching}
                    >
                      {geo.searching ? "Suche …" : "Suchen"}
                    </button>
                  </div>

                  {geo.results.length ? (
                    <div className="geo-results" role="listbox" aria-label="Ortsvorschläge">
                      {geo.results.map((place) => (
                        <button
                          key={`${place.latitude}-${place.longitude}-${place.label}`}
                          type="button"
                          className="geo-result"
                          onClick={() => choosePlace(place)}
                        >
                          <strong>{place.name}</strong>
                          <span>
                            {[place.admin1, place.country].filter(Boolean).join(", ")}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <button
                    type="button"
                    className="btn btn-small btn-secondary"
                    onClick={useMyLocation}
                    disabled={geo.locating}
                  >
                    📍 {geo.locating ? "Ermittle Standort …" : "Meinen Standort verwenden"}
                  </button>
                  {geo.error ? <p className="form-warning">{geo.error}</p> : null}
                  {geo.notice ? <p className="form-success">{geo.notice}</p> : null}

                  <div className="form-row-2">
                    <label className="field">
                      <span className="field-label">Breitengrad</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={form.center_lat}
                        onChange={setCoord("center_lat")}
                        placeholder="z. B. 48.7758"
                        required
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Längengrad</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={form.center_lng}
                        onChange={setCoord("center_lng")}
                        placeholder="z. B. 9.1829"
                        required
                      />
                    </label>
                  </div>
                  <div className="form-row-2">
                    <label className="field">
                      <span className="field-label">Revierradius (km)</span>
                      <input
                        type="number"
                        min={0.2}
                        max={50}
                        step={0.1}
                        value={form.radius_km}
                        onChange={set("radius_km")}
                        required
                      />
                    </label>
                    <div className="field setup-location-summary">
                      <span className="field-label">Standort</span>
                      <span className="settings-hint">
                        {form.location_name ||
                          (form.center_lat && form.center_lng
                            ? `${form.center_lat}, ${form.center_lng}`
                            : "Noch nicht gewählt")}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            <label className="field">
              <span className="field-label">Passwort</span>
              <input
                type="password"
                value={form.password}
                onChange={set("password")}
                autoComplete={mode === "setup" ? "new-password" : "current-password"}
                minLength={8}
                placeholder="Mindestens 8 Zeichen"
                required
              />
            </label>

            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy
                ? "Bitte warten …"
                : mode === "setup"
                  ? "Revier einrichten"
                  : "Anmelden"}
            </button>
          </form>

          {mode === "setup" ? (
            <p className="auth-switch">
              Schon eingerichtet?{" "}
              <button type="button" className="link-btn" onClick={() => setMode("login")}>
                Zur Anmeldung
              </button>
            </p>
          ) : null}
          <p className="auth-foot">Self-hosted · Keine Cloud · Deine Daten bleiben bei dir.</p>
        </div>
      </div>
    </div>
  );
}

function tokenNote(bootError, online) {
  if (!online && !bootError) {
    return (
      <div className="info-box info-box--warn">
        Du bist offline. Die Anmeldung benötigt eine Verbindung zum Server.
      </div>
    );
  }
  return null;
}
