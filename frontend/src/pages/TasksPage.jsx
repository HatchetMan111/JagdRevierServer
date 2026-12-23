import React, { useMemo, useState } from "react";

import { CommentsButton } from "../components/Comments";
import { TaskFormModal } from "../components/forms";
import { ConfirmDialog, EmptyState, PageHeader } from "../components/ui";
import { formatDateOnly } from "../constants";
import { useApp } from "../store";

export default function TasksPage() {
  const { items, upsertItem, deleteItem, user, toast } = useApp();
  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const tasks = useMemo(
    () =>
      Object.values(items)
        .filter((item) => !item.deleted && item.kind === "task")
        .sort((a, b) => {
          const ad = a.data?.done ? 1 : 0;
          const bd = b.data?.done ? 1 : 0;
          if (ad !== bd) return ad - bd;
          const da = a.data?.due_date || "9999-12-31";
          const db = b.data?.due_date || "9999-12-31";
          if (da !== db) return da.localeCompare(db);
          return String(a.data?.title || "").localeCompare(String(b.data?.title || ""), "de");
        }),
    [items]
  );

  const openCount = tasks.filter((t) => !t.data?.done).length;
  const doneCount = tasks.length - openCount;
  const canWrite = user && user.role !== "guest";
  const today = new Date().toISOString().slice(0, 10);

  const toggleDone = (item) => {
    const data = { ...(item.data || {}), done: !item.data?.done };
    const saved = upsertItem("task", data, item.id);
    if (saved) toast(data.done ? "Aufgabe erledigt." : "Aufgabe wieder geöffnet.", "success");
  };

  return (
    <div className="page">
      <PageHeader
        icon="✅"
        title="Aufgaben"
        subtitle={`${openCount} offen · ${doneCount} erledigt`}
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
              ＋ Aufgabe
            </button>
          ) : null
        }
      />

      {!tasks.length ? (
        <EmptyState
          emoji="✅"
          title="Keine Aufgaben"
          text="Plane Revierarbeiten wie Kanzel streichen, Kirrung auffüllen oder Wildschaden prüfen."
          action={
            canWrite ? (
              <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
                Erste Aufgabe anlegen
              </button>
            ) : null
          }
        />
      ) : (
        <div className="card-list">
          {tasks.map((item) => {
            const data = item.data || {};
            const overdue = !data.done && data.due_date && data.due_date < today;
            return (
              <article
                key={item.id}
                className={`event-card task-card${data.done ? " event-card--done" : ""}`}
              >
                {canWrite ? (
                  <button
                    type="button"
                    className={`task-check${data.done ? " is-done" : ""}`}
                    aria-label={data.done ? "Aufgabe wieder öffnen" : "Aufgabe als erledigt markieren"}
                    aria-pressed={Boolean(data.done)}
                    onClick={() => toggleDone(item)}
                  >
                    {data.done ? "✓" : ""}
                  </button>
                ) : (
                  <span className={`task-check task-check--readonly${data.done ? " is-done" : ""}`}>
                    {data.done ? "✓" : ""}
                  </span>
                )}
                <div className="event-main">
                  <div className="event-title-row">
                    <h2>{data.title}</h2>
                    {data.due_date ? (
                      <span className={`pill${overdue ? " pill-danger" : ""}`}>
                        {overdue ? "überfällig · " : ""}
                        {formatDateOnly(data.due_date)}
                      </span>
                    ) : null}
                  </div>
                  {data.assignee ? <p className="event-meta">Zuständig: {data.assignee}</p> : null}
                  {data.note ? <p className="event-note">{data.note}</p> : null}
                </div>
                <div className="event-actions">
                  <CommentsButton target={item} />
                  {canWrite ? (
                    <>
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
                    </>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <TaskFormModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        initial={modal?.mode === "edit" ? modal.item : null}
        onSubmit={(data) => {
          const saved =
            modal?.mode === "edit"
              ? upsertItem("task", data, modal.item.id)
              : upsertItem("task", data);
          if (saved) toast(modal?.mode === "edit" ? "Aufgabe aktualisiert." : "Aufgabe gespeichert.", "success");
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Aufgabe löschen?"
        message={deleteTarget?.data?.title ? `„${deleteTarget.data.title}“ wird gelöscht.` : ""}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteItem(deleteTarget.id);
            toast("Aufgabe gelöscht.", "success");
          }
        }}
      />
    </div>
  );
}
