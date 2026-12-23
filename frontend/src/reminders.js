const STORAGE_KEY = "rc_booking_reminders";
const LEAD_MINUTES = 30;

export function remindersEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setRemindersEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    /* localStorage optional */
  }
}

export function notificationsSupported() {
  return (
    typeof window !== "undefined" &&
    typeof Notification !== "undefined" &&
    window.isSecureContext
  );
}

export async function enableReminders() {
  if (!notificationsSupported()) {
    return { ok: false, error: "Benachrichtigungen brauchen HTTPS (Port 8443) und Browser-Unterstützung." };
  }
  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") {
    return { ok: false, error: "Benachrichtigungen wurden nicht erlaubt." };
  }
  setRemindersEnabled(true);
  return { ok: true };
}

function notify(title, body) {
  try {
    if (navigator.serviceWorker?.ready) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, { body, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png" }))
        .catch(() => {
          try {
            new Notification(title, { body, icon: "/icons/icon-192.png" });
          } catch {
            /* ignore */
          }
        });
    } else {
      new Notification(title, { body, icon: "/icons/icon-192.png" });
    }
  } catch {
    /* ignore */
  }
}

export function checkDueBookingReminders(items, nowMs = Date.now(), leadMinutes = LEAD_MINUTES) {
  if (!remindersEnabled() || !notificationsSupported() || Notification.permission !== "granted") {
    return 0;
  }
  let shown = 0;
  const leadMs = leadMinutes * 60000;
  for (const item of items) {
    if (!item || item.deleted || item.kind !== "booking") continue;
    const d = item.data || {};
    const start = new Date(d.start_at).getTime();
    const end = new Date(d.end_at).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end < nowMs) continue;
    const diff = start - nowMs;
    if (diff <= 0 || diff > leadMs) continue;
    const key = `rc_reminded_${item.id}_${start}`;
    try {
      if (localStorage.getItem(key)) continue;
      localStorage.setItem(key, new Date().toISOString());
    } catch {
      /* ignore */
    }
    const marker = d.marker_name || "Einrichtung";
    const time = new Date(start).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    notify(
      `Ansitz in ${Math.max(1, Math.round(diff / 60000))} Min.: ${marker}`,
      `${d.hunter || "Jäger"} · Beginn ${time}${d.note ? ` · ${d.note}` : ""}`
    );
    shown += 1;
  }
  return shown;
}
