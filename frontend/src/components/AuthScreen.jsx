import React, { useState } from "react";

import { useApp } from "../store";

const FEATURES = [
  ["🗺️", "Offline-Revierkarte", "Kanzeln, Hochsitze, Kameras, Fallen und Grenzen – auch ohne Netz."],
  ["👁️", "Sichtungen & Strecke", "Beobachtungen, Abschüsse und CSV-Streckenliste an einem Ort."],
  ["📅", "Ansitz & Aufgaben", "Zeitfenster reservieren und Revierarbeit im Team organisieren."],
  ["📶", "Self-hosted & synchron", "Alle Daten auf deinem Server; Änderungen werden offline vorgemerkt."],
];

export default function AuthScreen() {
  const { setupRequired, login, register, bootError, online } = useApp();
  const [mode, setMode] = useState(setupRequired ? "setup" : "login");
  const [form, setForm] = useState({
    username: "",
    display_name: "",
    password: "",
    revier_name: "Mein Revier",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    setMode(setupRequired ? "setup" : "login");
  }, [setupRequired]);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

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
    setBusy(true);
    try {
      if (mode === "setup") {
        await register({
          username: form.username.trim(),
          display_name: form.display_name.trim() || form.username.trim(),
          password: form.password,
          revier_name: form.revier_name.trim() || "Mein Revier",
        });
      } else {
        await login({ username: form.username.trim(), password: form.password });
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
          Offline-Karte, Einrichtungen, Beobachtungen, Strecke und Ansitzplanung – self-hosted auf
          deinem eigenen Server, ohne Cloud-Zwang.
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
              ? "Richte das erste Administratorkonto und dein Revier ein."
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
