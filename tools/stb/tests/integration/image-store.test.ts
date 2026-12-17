import { describe, it, expect, vi } from 'vitest';
import { assets, clearAsset, setAsset } from '@/state/assets';
import { brandingAssets } from '@/state/branding-assets';
import { saveImage, restoreImages } from '@/state/image-store';
import { restoreSession, startAutoSave } from '@/state/persistence';

// In a real browser: jsdom has no IndexedDB.
describe('image store', () => {
  it('brings back the images still in use and deletes the others', async () => {
    await saveImage('assets/used.png', { blob: new Blob(['used'], { type: 'image/png' }), filename: 'used.png' });
    await saveImage('assets/old.png', { blob: new Blob(['old'], { type: 'image/png' }), filename: 'old.png' });

    const images = await restoreImages((ref) => ref === 'assets/used.png');
    expect([...images.keys()]).toEqual(['assets/used.png']);
    const used = images.get('assets/used.png')!;
    expect(used.filename).toBe('used.png');
    expect(used.blob.type).toBe('image/png');
    expect(await used.blob.text()).toBe('used');

    expect([...(await restoreImages(() => true)).keys()]).toEqual(['assets/used.png']);
  });

  it('keeps the logo and the favicon until they are cleared', async () => {
    const stored = async () => [...(await restoreImages(() => true)).keys()].filter((k) => k.startsWith('slot:'));
    await saveImage('slot:logo', { blob: new Blob(['logo'], { type: 'image/svg+xml' }), filename: 'logo.svg' });
    localStorage.setItem('stb.session.v1', JSON.stringify({ root: [], dark: [] }));

    await restoreSession();
    const logo = assets.value.find((a) => a.name === 'logo')!;
    expect(logo.filename).toBe('logo.svg');
    expect(await logo.blob!.text()).toBe('logo');
    expect(brandingAssets.value.size).toBe(0); // not an element's image

    startAutoSave();
    setAsset('favicon', new Blob(['icon']), 'favicon.svg');
    await vi.waitFor(async () => expect(await stored()).toEqual(['slot:favicon', 'slot:logo']));
    clearAsset('logo');
    await vi.waitFor(async () => expect(await stored()).toEqual(['slot:favicon']));
  });
});
