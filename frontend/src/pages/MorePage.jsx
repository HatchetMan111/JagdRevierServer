import React from "react";

import { PageHeader } from "../components/ui";
import { useApp } from "../store";

const MORE_ITEMS = [
  {
    key: "bookings",
    icon: "📅",
    title: "Ansitzplanung",
    text: "Kanzeln und Hochsitze für Zeitfenster reservieren und Überschneidungen vermeiden.",
  },
  {
    key: "tasks",
    icon: "✅",
    title: "Aufgaben",
    text: "Revierarbeiten wie Kirrung auffüllen, Kanzel streichen oder Wildschaden prüfen.",
  },
  {
    key: "damages",
    icon: "🚧",
    title: "Wildschaden",
    text: "Wildschäden, Fallwild und Zaunschäden mit Foto, Ort und Status erfassen.",
  },
  {
    key: "stats",
    icon: "📊",
    title: "Statistik & Abschussplan",
    text: "Jahresabschussplan Soll/Ist pro Wildart, Monatsverlauf und Auswertungen nach Waffe und Revierteil.",
  },
  {
    key: "weapons",
    icon: "🔫",
    title: "Waffen",
    text: "Büchsen, Flinten, Kaliber und Optik pflegen – für Abschüsse und Streckenliste.",
  },
  {
    key: "settings",
    icon: "⚙️",
    title: "Einstellungen",
    text: "Revier, Offline-Karten, PWA-Status, Benutzer und Konto verwalten.",
  },
];

export default function MorePage() {
  const { user } = useApp();
  return (
    <div className="page">
      <PageHeader
        icon="☰"
        title="Mehr"
        subtitle="Ansitz, Aufgaben, Waffen und Einstellungen"
      />
      <div className="more-grid">
        {MORE_ITEMS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            className="more-card"
            onClick={() => {
              window.location.hash = `#/${entry.key}`;
            }}
          >
            <span className="more-card-icon" aria-hidden="true">
              {entry.icon}
            </span>
            <span className="more-card-text">
              <strong>{entry.title}</strong>
              <small>{entry.text}</small>
            </span>
            <span className="more-card-arrow" aria-hidden="true">
              ›
            </span>
          </button>
        ))}
      </div>
      <p className="settings-hint">
        Angemeldet als {user?.display_name} ({user?.role === "admin" ? "Administrator" : user?.role === "guest" ? "Gast" : "Jäger"}).
      </p>
    </div>
  );
}
