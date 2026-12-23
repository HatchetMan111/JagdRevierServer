import { openDB } from "idb";

const DB_NAME = "reviercockpit";
const DB_VERSION = 1;
let dbPromise = null;

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
        if (!db.objectStoreNames.contains("tiles")) db.createObjectStore("tiles");
      },
    });
  }
  return dbPromise;
}

export async function kvGet(key) {
  try {
    const db = await getDB();
    return await db.get("kv", key);
  } catch {
    return undefined;
  }
}

export async function kvSet(key, value) {
  try {
    const db = await getDB();
    await db.put("kv", value, key);
  } catch {
    /* IndexedDB kann im privaten Modus fehlen – App bleibt online nutzbar */
  }
}

export async function kvDel(key) {
  try {
    const db = await getDB();
    await db.delete("kv", key);
  } catch {
    /* ignore */
  }
}

export async function getTile(url) {
  try {
    const db = await getDB();
    const entry = await db.get("tiles", url);
    return entry?.blob || null;
  } catch {
    return null;
  }
}

export async function putTile(url, blob) {
  try {
    const db = await getDB();
    await db.put("tiles", { url, blob, ts: Date.now() }, url);
  } catch {
    /* ignore */
  }
}

export async function clearTiles() {
  try {
    const db = await getDB();
    await db.clear("tiles");
  } catch {
    /* ignore */
  }
}

export async function tileStats() {
  try {
    const db = await getDB();
    let count = 0;
    let bytes = 0;
    const tx = db.transaction("tiles", "readonly");
    let cursor = await tx.store.openCursor();
    while (cursor) {
      count += 1;
      bytes += cursor.value?.blob?.size || 0;
      cursor = await cursor.continue();
    }
    return { count, bytes };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export async function clearUserData() {
  await kvDel("state");
  await kvDel("weather");
}
