import { signal } from '@preact/signals-core';
import type { BrandingModel, ElementNode, Facets, ScopedBlock } from '@/metadata/types';

export const brandingModel = signal<BrandingModel | null>(null);

// Pristine copy of the loaded model — the "delete my edits" baseline. Close
// puts the editor away; resetNode restores THIS. Kept outside the signal so
// edits can never touch it.
let pristineModel: BrandingModel | null = null;

// The scene whose model is in brandingModel, the scenes left earlier (with their
// edits), and the load in flight, if any.
let modelScene = '';
const leftScenes = new Map<string, { model: BrandingModel; pristine: BrandingModel | null }>();
let pending: { scene: string; done: Promise<void> } | null = null;

function showModel(scene: string, model: BrandingModel | null, pristine: BrandingModel | null): void {
  const current = brandingModel.peek();
  if (current && modelScene !== scene) leftScenes.set(modelScene, { model: current, pristine: pristineModel });
  pending = null;
  modelScene = scene;
  pristineModel = pristine;
  brandingModel.value = model;
}

async function fetchBrandingModel(scene: string): Promise<BrandingModel | null> {
  // A scene may ship no branding-model.json; the dev server then answers with a
  // 404 page or the SPA HTML fallback. Guard so a missing/non-JSON model clears
  // the signal instead of throwing and leaving the previous scene's model loaded.
  try {
    const res = await fetch(`/snapshots/v1/${scene}/branding-model.json`);
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || !contentType.includes('json')) return null;
    return (await res.json()) as BrandingModel;
  } catch {
    return null;
  }
}

/**
 * Make `scene`'s model the current one. Every pane and the navigator call this,
 * so it must never drop edits: a scene already loaded stays as it is, and one
 * visited before comes back with its edits. The last scene asked for wins.
 * Panes call it inside an effect, hence peek(): reading .value here would make
 * every edit reload the preview.
 */
export function loadBrandingModel(scene: string): Promise<void> {
  if (pending?.scene === scene) return pending.done;
  if (modelScene === scene && brandingModel.peek()) {
    pending = null;
    return Promise.resolve();
  }
  const left = leftScenes.get(scene);
  if (left) {
    showModel(scene, left.model, left.pristine);
    return Promise.resolve();
  }
  const load = {
    scene,
    done: fetchBrandingModel(scene).then((model) => {
      if (pending === load) showModel(scene, model, model && structuredClone(model));
    }),
  };
  pending = load;
  return load.done;
}

type ElementEdit = Pick<ElementNode, 'facets' | 'facetsDark' | 'visibility' | 'scopedBlock'>;
/** Scene → element → the fields an edit can change. */
export type ElementEdits = Record<string, Record<string, ElementEdit>>;

// Saved edits with no place in this build's snapshots: the element or the page
// is gone, or its model did not load. Saved again as they are, never dropped.
const unplaced: ElementEdits = {};

// Nodes are compared one by one: the CSS emitter sorts them in place, and a new
// order is not an edit.
function editsOf(model: BrandingModel, pristine: BrandingModel | null): Record<string, ElementEdit> {
  const original = new Map(pristine?.nodes.map((n) => [n.snapshotId, JSON.stringify(n)]));
  return Object.fromEntries(model.nodes
    .filter((n) => JSON.stringify(n) !== original.get(n.snapshotId))
    .map(({ snapshotId, facets, facetsDark, visibility, scopedBlock }) => [snapshotId, {
      facets,
      ...(facetsDark !== undefined ? { facetsDark } : {}),
      ...(visibility !== undefined ? { visibility } : {}),
      ...(scopedBlock !== undefined ? { scopedBlock } : {}),
    }]));
}

/** The scenes not on screen that have edits. */
function editedLeftScenes(): { scene: string; model: BrandingModel; edits: Record<string, ElementEdit> }[] {
  return [...leftScenes]
    .filter(([scene]) => scene !== modelScene)
    .map(([scene, { model, pristine }]) => ({ scene, model, edits: editsOf(model, pristine) }))
    .filter(({ edits }) => Object.keys(edits).length > 0);
}

/**
 * The models an export covers: every page left with edits, then the current
 * page, last so that its values win.
 */
export function exportModels(): BrandingModel[] {
  const models = editedLeftScenes().map(({ model }) => model);
  if (brandingModel.value) models.push(brandingModel.value);
  return models;
}

/** Every edit, for the saved session. */
export function elementEdits(): ElementEdits {
  const all: ElementEdits = { ...unplaced };
  const scenes = editedLeftScenes();
  const model = brandingModel.value;
  if (model) scenes.push({ scene: modelScene, model, edits: editsOf(model, pristineModel) });
  for (const { scene, edits } of scenes) {
    if (Object.keys(edits).length > 0) all[scene] = { ...all[scene], ...edits };
  }
  return all;
}

/**
 * Put saved edits back on the original models, as scenes left with edits. Call
 * before the first pane loads a scene.
 */
export async function restoreElementEdits(saved: ElementEdits): Promise<void> {
  await Promise.all(Object.entries(saved).map(async ([scene, edits]) => {
    const pristine = await fetchBrandingModel(scene);
    const rest = { ...edits };
    if (pristine) {
      const model = structuredClone(pristine);
      model.nodes = model.nodes.map((n) => {
        const edit = rest[n.snapshotId];
        delete rest[n.snapshotId];
        return edit ? { ...n, ...edit } : n;
      });
      leftScenes.set(scene, { model, pristine });
    }
    if (Object.keys(rest).length > 0) unplaced[scene] = rest;
  }));
}

/** Discard every edit on one element — facets, dark bundle, scoped block,
 *  visibility — restoring the node exactly as the generated model shipped it.
 *  Returns the restored node so callers can re-project its tokens. */
export function resetNode(snapshotId: string): ElementNode | undefined {
  const m = brandingModel.value;
  const p = pristineModel?.nodes.find((n) => n.snapshotId === snapshotId);
  if (!m || !p) return undefined;
  const restored = structuredClone(p);
  brandingModel.value = {
    ...m,
    nodes: m.nodes.map((n) => (n.snapshotId === snapshotId ? restored : n)),
  };
  return restored;
}

export function nodeFor(snapshotId: string): ElementNode | undefined {
  return brandingModel.value?.nodes.find((n) => n.snapshotId === snapshotId);
}

/** Update node.facets in a single signal write. */
export function setNodeFacets(snapshotId: string, facets: Facets): void {
  const m = brandingModel.value;
  if (!m) return;
  brandingModel.value = {
    ...m,
    nodes: m.nodes.map((n) => (n.snapshotId === snapshotId ? { ...n, facets } : n)),
  };
}

/** Update node.facetsDark (parallel dark bundle) in a single signal write. */
export function setNodeFacetsDark(snapshotId: string, facetsDark: Facets): void {
  const m = brandingModel.value;
  if (!m) return;
  brandingModel.value = {
    ...m,
    nodes: m.nodes.map((n) => (n.snapshotId === snapshotId ? { ...n, facetsDark } : n)),
  };
}

export function setNodeVisibility(snapshotId: string, shown: boolean): void {
  const m = brandingModel.value;
  if (!m) return;
  brandingModel.value = {
    ...m,
    nodes: m.nodes.map((n) => (n.snapshotId === snapshotId ? { ...n, visibility: shown } : n)),
  };
}

export function setNodeScopedBlock(snapshotId: string, scopedBlock: ScopedBlock): void {
  const m = brandingModel.value;
  if (!m) return;
  brandingModel.value = {
    ...m,
    nodes: m.nodes.map((n) => (n.snapshotId === snapshotId ? { ...n, scopedBlock } : n)),
  };
}
