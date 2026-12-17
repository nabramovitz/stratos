import { describe, it, expect } from 'vitest';
import { saveImage, restoreImages } from '@/state/image-store';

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
});
