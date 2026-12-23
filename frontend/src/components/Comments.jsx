import React, { useMemo, useState } from "react";

import { formatDateTime } from "../constants";
import { useApp } from "../store";
import { Modal } from "./ui";

export function CommentsButton({ target }) {
  const { items, upsertItem, deleteItem, user, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");

  const comments = useMemo(
    () =>
      Object.values(items)
        .filter(
          (item) =>
            !item.deleted &&
            item.kind === "comment" &&
            item.data?.target_id === target?.id
        )
        .sort((a, b) => String(a.data?.created_at || "").localeCompare(String(b.data?.created_at || ""))),
    [items, target?.id]
  );

  const canWrite = user && user.role !== "guest";

  const submit = (event) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return toast("Bitte einen Kommentar schreiben.", "error");
    if (trimmed.length > 800) return toast("Kommentar ist zu lang (max. 800 Zeichen).", "error");
    const saved = upsertItem("comment", {
      target_id: target.id,
      target_kind: target.kind,
      text: trimmed,
      author: user?.display_name || user?.username || "Unbekannt",
      created_at: new Date().toISOString(),
    });
    if (saved) {
      setText("");
      toast("Kommentar gespeichert.", "success");
    }
  };

  return (
    <>
      <button
        type="button"
        className="btn btn-small btn-secondary comments-btn"
        aria-label={`Kommentare (${comments.length})`}
        onClick={() => setOpen(true)}
      >
        💬 {comments.length ? comments.length : "Kommentar"}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Kommentare"
        subtitle="Team-Notizen zu diesem Eintrag (werden synchronisiert)"
        size="sm"
      >
        {comments.length ? (
          <div className="comment-list">
            {comments.map((comment) => (
              <article key={comment.id} className="comment-item">
                <div className="comment-head">
                  <strong>{comment.data?.author || "Unbekannt"}</strong>
                  <span>{formatDateTime(comment.data?.created_at)}</span>
                </div>
                <p>{comment.data?.text}</p>
                {canWrite ? (
                  <button
                    type="button"
                    className="btn btn-small btn-danger-ghost comment-delete"
                    onClick={() => {
                      deleteItem(comment.id);
                      toast("Kommentar gelöscht.", "success");
                    }}
                  >
                    Löschen
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <p className="form-hint-box">Noch keine Kommentare – schreibe die erste Team-Notiz.</p>
        )}
        {canWrite ? (
          <form className="form-grid comment-form" onSubmit={submit}>
            <label className="field">
              <span className="field-label">Neuer Kommentar</span>
              <textarea
                rows={3}
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={800}
                placeholder="z. B. „Bitte Kanzel vor dem Wochenende kontrollieren.“"
              />
            </label>
            <button type="submit" className="btn btn-primary">
              Kommentar speichern
            </button>
          </form>
        ) : (
          <p className="form-hint-box">Gast-Konten können nur lesen.</p>
        )}
      </Modal>
    </>
  );
}
