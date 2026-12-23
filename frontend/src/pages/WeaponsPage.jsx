import React, { useMemo, useState } from "react";

import { WeaponFormModal } from "../components/forms";
import { ConfirmDialog, EmptyState, PageHeader } from "../components/ui";
import { useApp } from "../store";

function weaponEmoji(type) {
  if (type === "Bogen" || type === "Armbrust") return "🏹";
  return "🔫";
}

export default function WeaponsPage() {
  const { items, upsertItem, deleteItem, user, toast } = useApp();
  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const weapons = useMemo(
    () =>
      Object.values(items)
        .filter((item) => !item.deleted && item.kind === "weapon")
        .sort((a, b) => String(a.data?.name || "").localeCompare(String(b.data?.name || ""), "de")),
    [items]
  );

  const kills = useMemo(
    () => Object.values(items).filter((item) => !item.deleted && item.kind === "kill"),
    [items]
  );

  const killCounts = useMemo(() => {
    const counts = new Map();
    for (const kill of kills) {
      const id = kill.data?.weapon_id;
      if (id) counts.set(id, (counts.get(id) || 0) + 1);
    }
    return counts;
  }, [kills]);

  const totalKills = useMemo(
    () => kills.filter((kill) => Boolean(kill.data?.weapon_id)).length,
    [kills]
  );

  const canWrite = user && user.role !== "guest";

  return (
    <div className="page">
      <PageHeader
        icon="🔫"
        title="Waffen"
        subtitle="Jagdwaffen, Kaliber und Optik für die Abschussdokumentation"
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
              ＋ Waffe
            </button>
          ) : null
        }
      />

      {weapons.length > 0 ? (
        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-value">{weapons.length}</span>
            <span className="stat-label">Waffen im Revier</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{totalKills}</span>
            <span className="stat-label">Abschüsse mit Waffe</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{kills.length}</span>
            <span className="stat-label">Streckeneinträge gesamt</span>
          </div>
        </div>
      ) : null}

      {!weapons.length ? (
        <EmptyState
          emoji="🔫"
          title="Noch keine Waffen angelegt"
          text="Lege deine Büchsen, Flinten und Kaliber an. Beim Erfassen eines Abschusses auf der Strecke wählst du die verwendete Waffe aus – die Streckenliste exportiert sie mit."
          action={
            canWrite ? (
              <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
                Erste Waffe anlegen
              </button>
            ) : null
          }
        />
      ) : (
        <div className="card-list">
          {weapons.map((item) => {
            const data = item.data || {};
            const useCount = killCounts.get(item.id) || 0;
            return (
              <article key={item.id} className="event-card weapon-card">
                <div className="event-emoji" aria-hidden="true">
                  {weaponEmoji(data.weapon_type)}
                </div>
                <div className="event-main">
                  <div className="event-title-row">
                    <h2>{data.name}</h2>
                    <span className="pill">{data.weapon_type || "Waffe"}</span>
                  </div>
                  <p className="event-meta">
                    {data.caliber ? `Kaliber ${data.caliber}` : "Kaliber nicht erfasst"}
                    {data.optic ? ` · Optik ${data.optic}` : ""}
                    {data.serial ? ` · SN ${data.serial}` : ""}
                  </p>
                  {data.notes ? <p className="event-note">{data.notes}</p> : null}
                  <p className="event-coords">
                    {useCount > 0
                      ? `${useCount} Abschuss${useCount === 1 ? "" : "e"} mit dieser Waffe dokumentiert`
                      : "Noch kein Abschuss mit dieser Waffe erfasst"}
                  </p>
                </div>
                {canWrite ? (
                  <div className="event-actions">
                    <button
                      type="button"
                      className="btn btn-small btn-secondary"
                      onClick={() => setModal({ mode: "edit", item })}
                    >
                      Bearbeiten
                    </button>
                    <button
                      type="button"
                      className="btn btn-small btn-danger-ghost"
                      onClick={() => setDeleteTarget(item)}
                    >
                      Löschen
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      <WeaponFormModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        initial={modal?.mode === "edit" ? modal.item : null}
        onSubmit={(data) => {
          const saved =
            modal?.mode === "edit"
              ? upsertItem("weapon", data, modal.item.id)
              : upsertItem("weapon", data);
          if (saved) toast(modal?.mode === "edit" ? "Waffe aktualisiert." : "Waffe gespeichert.", "success");
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Waffe löschen?"
        message={
          deleteTarget
            ? `„${deleteTarget.data?.name}“ wird gelöscht. Bereits erfasste Abschüsse behalten den Waffennamen als Schnappschuss.`
            : ""
        }
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteItem(deleteTarget.id);
            toast("Waffe gelöscht.", "success");
          }
        }}
      />
    </div>
  );
}
