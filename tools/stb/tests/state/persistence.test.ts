import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { saveSession, restoreSession } from '@/state/persistence';
import { rootValues, darkValues, resetTokens } from '@/state/tokens';

describe('session persistence', () => {
  beforeEach(() => {
    resetTokens();
    localStorage.clear();
  });

  it('saveSession round-trips via restoreSession', async () => {
    rootValues.value = new Map([['--color-brand-500', '#abc']]);
    darkValues.value = new Map([['--color-brand-500', '#def']]);
    saveSession();
    resetTokens();
    expect(await restoreSession()).toBe(true);
    expect(rootValues.value.get('--color-brand-500')).toBe('#abc');
    expect(darkValues.value.get('--color-brand-500')).toBe('#def');
  });

  it('restoreSession returns false when nothing saved', async () => {
    expect(await restoreSession()).toBe(false);
  });
});

describe('element edits across a reload', () => {
  const pages: Record<string, unknown> = {
    login: { scene: 'login', nodes: [
      { snapshotId: 'a.title', role: 'heading', name: 'Title', description: 'title', facets: { content: { text: 'Sign in' } } },
      { snapshotId: 'a.button', role: 'button', name: 'Button', description: 'button', facets: {} },
    ] },
    list: { scene: 'list', nodes: [
      { snapshotId: 'b.page', role: 'region', name: 'List', description: 'list', facets: {} },
    ] },
  };

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const page = pages[url.split('/').at(-2)!];
      return page
        ? new Response(JSON.stringify(page), { headers: { 'content-type': 'application/json' } })
        : new Response('', { status: 404 });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  /** A reload: the same storage, every module's state new. */
  async function reload() {
    vi.resetModules();
    return {
      session: await import('@/state/persistence'),
      branding: await import('@/state/branding'),
    };
  }
  const savedEdits = () => JSON.parse(localStorage.getItem('stb.session.v1')!).elements;

  it('brings back the edits of every page, and export and reset still work', async () => {
    const before = await reload();
    before.session.startAutoSave();
    await before.branding.loadBrandingModel('login');
    before.branding.setNodeFacets('a.title', { content: { text: 'Acme' } });
    before.branding.setNodeVisibility('a.button', false);
    await before.branding.loadBrandingModel('list');
    before.branding.setNodeScopedBlock('b.page', 'color: red');

    const { session, branding } = await reload();
    expect(await session.restoreSession()).toBe(true);
    await branding.loadBrandingModel('login');
    expect(branding.nodeFor('a.title')?.facets.content?.text).toBe('Acme');
    expect(branding.nodeFor('a.button')?.visibility).toBe(false);
    // the other page was not opened since the reload
    const list = branding.exportModels().find((m) => m.scene === 'list');
    expect(list?.nodes[0]?.scopedBlock).toBe('color: red');
    expect(branding.resetNode('a.title')?.facets.content?.text).toBe('Sign in');
  });

  it('saves only edited elements, and forgets one that is reset', async () => {
    const { session, branding } = await reload();
    session.startAutoSave();
    await branding.loadBrandingModel('login');
    expect(savedEdits()).toEqual({});
    branding.setNodeScopedBlock('a.button', 'color: red');
    expect(savedEdits()).toEqual({ login: { 'a.button': { facets: {}, scopedBlock: 'color: red' } } });
    branding.resetNode('a.button');
    expect(savedEdits()).toEqual({});
  });

  it('keeps edits it cannot place: a missing element or a page that does not load', async () => {
    const elements = {
      login: { 'a.gone': { facets: {}, scopedBlock: 'color: red' } },
      removed: { 'c.page': { facets: {}, scopedBlock: 'color: blue' } },
    };
    localStorage.setItem('stb.session.v1', JSON.stringify({ root: [], dark: [], elements }));
    const { session, branding } = await reload();
    await session.restoreSession();
    session.startAutoSave();
    await branding.loadBrandingModel('login');
    expect(savedEdits()).toEqual(elements);
  });

  it('clearSession forgets the edits and the tokens, and keeps the saved presets', async () => {
    const before = await reload();
    before.session.startAutoSave();
    await before.branding.loadBrandingModel('login');
    before.branding.setNodeScopedBlock('a.button', 'color: red');
    localStorage.setItem('stb.saved-presets.v1', '[]');
    vi.spyOn(console, 'warn').mockImplementation(() => {}); // jsdom has no IndexedDB
    await before.session.clearSession();

    const { session, branding } = await reload();
    expect(await session.restoreSession()).toBe(false);
    await branding.loadBrandingModel('login');
    expect(branding.nodeFor('a.button')?.scopedBlock).toBeUndefined();
    expect(localStorage.getItem('stb.saved-presets.v1')).toBe('[]');
  });

  it('restores a session saved before element edits were kept', async () => {
    localStorage.setItem('stb.session.v1', JSON.stringify({ root: [['--x', '#000']], dark: [] }));
    const { session } = await reload();
    expect(await session.restoreSession()).toBe(true);
  });
});
