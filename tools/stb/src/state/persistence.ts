import { effect } from '@preact/signals-core';
import { rootValues, darkValues } from '@/state/tokens';
import { elementEdits, restoreElementEdits, type ElementEdits } from '@/state/branding';
import { brandingAssets } from '@/state/branding-assets';
import { restoreImages, saveImage } from '@/state/image-store';

const KEY = 'stb.session.v1';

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
    if (data.elements) {
      await restoreElementEdits(data.elements);
      await restoreEditImages(JSON.stringify(data.elements));
    }
    return true;
  } catch {
    return false;
  }
}

async function restoreEditImages(edits: string): Promise<void> {
  try {
    // the ref as it reads inside the JSON, without the quotes around it
    brandingAssets.value = await restoreImages((ref) => edits.includes(JSON.stringify(ref).slice(1, -1)));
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

  const saved = new Map<string, Blob>();
  effect(() => {
    for (const [ref, asset] of brandingAssets.value) {
      if (saved.get(ref) === asset.blob) continue;
      saved.set(ref, asset.blob);
      saveImage(ref, asset).catch((e) => console.warn(`${asset.filename} will not survive a reload`, e));
    }
  });
}
