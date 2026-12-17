/**
 * Frases grabadas con voz humana para la operadora (IndexedDB, en este navegador).
 * Si una frase está grabada se reproduce la grabación; si no, se usa la voz sintética.
 * Así todos los participantes oyen exactamente la misma voz, en cualquier dispositivo.
 */
const DB = 'rcp-ia-clips';
const STORE = 'clips';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

export async function loadClips(): Promise<Map<string, Blob>> {
  try {
    const db = await open();
    return await new Promise((res, rej) => {
      const out = new Map<string, Blob>();
      const c = db.transaction(STORE).objectStore(STORE).openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return res(out);
        out.set(String(cur.key), cur.value as Blob);
        cur.continue();
      };
      c.onerror = () => rej(c.error);
    });
  } catch {
    return new Map();
  }
}

export const saveClip = (id: string, blob: Blob) => tx('readwrite', (s) => s.put(blob, id));
export const deleteClip = (id: string) => tx('readwrite', (s) => s.delete(id));

const toB64 = (b: Blob) =>
  new Promise<string>((res) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.readAsDataURL(b);
  });

/** Exporta todas las grabaciones a un JSON para pasarlas a otro dispositivo. */
export async function exportClips(): Promise<string> {
  const clips = await loadClips();
  const out: Record<string, string> = {};
  for (const [id, b] of clips) out[id] = await toB64(b);
  return JSON.stringify({ format: 'rcp-ia-clips', version: 1, clips: out });
}

export async function importClips(json: string): Promise<number> {
  const data = JSON.parse(json);
  if (data?.format !== 'rcp-ia-clips') throw new Error('Archivo no válido');
  let n = 0;
  for (const [id, url] of Object.entries<string>(data.clips)) {
    const blob = await (await fetch(url)).blob();
    await saveClip(id, blob);
    n++;
  }
  return n;
}

/**
 * Voz natural incluida en la app: audios pregenerados con un TTS neuronal (scripts/generate-voice.py).
 * Solo se usan los que corresponden al texto actual de cada frase.
 */
export async function loadBundledVoice(phrases: { id: string; text: string }[]): Promise<Map<string, Blob>> {
  try {
    const base = `${import.meta.env.BASE_URL}voice/`;
    const r = await fetch(`${base}manifest.json`);
    if (!r.ok) return new Map();
    const m = (await r.json()) as { phrases: Record<string, { file: string; text: string }> };
    // Se descargan todas al empezar para que la operadora conteste sin esperas de red
    const out = new Map<string, Blob>();
    await Promise.all(
      phrases.map(async (p) => {
        const e = m.phrases[p.id];
        if (!e || e.text !== p.text) return;
        const a = await fetch(base + e.file);
        if (a.ok) out.set(p.id, await a.blob());
      }),
    );
    return out;
  } catch {
    return new Map();
  }
}
