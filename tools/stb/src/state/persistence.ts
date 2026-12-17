import { effect } from '@preact/signals-core';
import { rootValues, darkValues } from '@/state/tokens';
import { elementEdits, restoreElementEdits, type ElementEdits } from '@/state/branding';
import { brandingAssets } from '@/state/branding-assets';
import { assets, setAsset } from '@/state/assets';
import { deleteImage, restoreImages, saveImage } from '@/state/image-store';

const KEY = 'stb.session.v1';
// the logo and the favicon, beside the element images, whose refs start with assets/
const SLOT = 'slot:';

interface SessionData {
  root: [string, string][];
  dark: [string, string][];
  elements?: ElementEdits; // absent in a session saved before element edits were kept
}

export function saveSession(): void {
  const data: SessionData = {
    root: [...rootValues.value.entries()],
    dark: [...darkValues.value.entries()],
    elements: elementEdits(),
  };
  localStorage.setItem(KEY, JSON.stringify(data));
}

/** Call before startAutoSave, which would save the edits not restored yet as none. */
export async function restoreSession(): Promise<boolean> {
  const raw = localStorage.getItem(KEY);
  if (!raw) return false;
  try {
    const data = JSON.parse(raw) as SessionData;
    rootValues.value = new Map(data.root);
    darkValues.value = new Map(data.dark);
    const elements = data.elements ?? {};
    await restoreElementEdits(elements);
    await restoreUploads(JSON.stringify(elements));
    return true;
  } catch {
    return false;
  }
}

async function restoreUploads(edits: string): Promise<void> {
  try {
    const images = await restoreImages((ref) =>
      // an element's ref is in use when an edit has it: as it reads inside the JSON, without the quotes
      ref.startsWith(SLOT) || edits.includes(JSON.stringify(ref).slice(1, -1)));
    for (const { name } of assets.value) {
      const image = images.get(SLOT + name);
      if (image) setAsset(name, image.blob, image.filename);
      images.delete(SLOT + name);
    }
    brandingAssets.value = images;
  } catch (e) {
    console.warn('The uploaded images could not be restored', e);
  }
}

/** Forget every edit; the saved presets stay. Reload right after: the edits are still in memory. */
export async function clearSession(): Promise<void> {
  try {
    await restoreImages(() => false); // none in use: deletes them all
  } catch (e) {
    console.warn('The uploaded images could not be deleted', e);
  }
  localStorage.removeItem(KEY);
}

export function startAutoSave(): void {
  effect(saveSession);

  const saved = new Map<string, Blob | null>();
  let queue = Promise.resolve(); // one at a time, so the last change to an image wins
  function store(ref: string, blob: Blob | null, filename: string | null): void {
    if ((saved.get(ref) ?? null) === blob) return;
    saved.set(ref, blob);
    queue = queue
      .then(() => (blob ? saveImage(ref, { blob, filename: filename ?? ref }) : deleteImage(ref)))
      .catch((e) => console.warn(`The change to ${filename ?? ref} will not survive a reload`, e));
  }
  effect(() => { for (const [ref, a] of brandingAssets.value) store(ref, a.blob, a.filename); });
  effect(() => { for (const a of assets.value) store(SLOT + a.name, a.blob, a.filename); });
}
