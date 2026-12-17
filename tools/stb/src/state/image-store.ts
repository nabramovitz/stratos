import type { BrandingAsset } from '@/state/branding-assets';

// Uploaded images, kept across reloads. IndexedDB rather than
// localStorage: images soon pass its 5 MB limit. The bytes are stored, not the
// Blob, because WebKit refuses Blobs in private windows.
const STORE = 'images';
interface StoredImage { filename: string; type: string; data: ArrayBuffer }

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let db: Promise<IDBDatabase> | undefined;

async function imageStore(): Promise<IDBObjectStore> {
  if (!db) {
    const open = indexedDB.open('stb', 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    db = result(open);
  }
  return (await db).transaction(STORE, 'readwrite').objectStore(STORE);
}

export async function saveImage(ref: string, { blob, filename }: BrandingAsset): Promise<void> {
  const image: StoredImage = { filename, type: blob.type, data: await blob.arrayBuffer() };
  await result((await imageStore()).put(image, ref));
}

export async function deleteImage(ref: string): Promise<void> {
  await result((await imageStore()).delete(ref));
}

/** The stored images still in use; the others are deleted, so they cannot pile up. */
export async function restoreImages(inUse: (ref: string) => boolean): Promise<Map<string, BrandingAsset>> {
  const store = await imageStore();
  const [refs, stored] = await Promise.all([
    result(store.getAllKeys()) as Promise<string[]>,
    result(store.getAll()) as Promise<StoredImage[]>,
  ]);
  const images = new Map<string, BrandingAsset>();
  await Promise.all(refs.map(async (ref, i) => {
    const { filename, type, data } = stored[i]!;
    if (inUse(ref)) images.set(ref, { filename, blob: new Blob([data], { type }) });
    else await result(store.delete(ref));
  }));
  return images;
}
