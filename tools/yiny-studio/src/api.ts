import type {
  CardDefinition,
  EffectDefinition,
  StarterDeckDefinition,
  StoryFlagDefinition,
  UniverseGlossary,
  UniverseManifest,
  UniverseTheme,
} from '../../../src/data/types';

export interface StudioUniverseBundle {
  manifest: UniverseManifest;
  glossary: UniverseGlossary;
  theme: UniverseTheme;
  cards: CardDefinition[];
  decks: StarterDeckDefinition[];
  artFiles: string[];
  emblemExists: boolean;
}

export interface StudioWorkspacePayload {
  universes: StudioUniverseBundle[];
  effects: Record<string, EffectDefinition>;
  sharedCards: CardDefinition[];
  storyFlags: StoryFlagDefinition[];
  sharedArtFiles: string[];
}

export interface CreateUniverseRequest {
  id: string;
  title: string;
  tagline?: string;
  mode: 'BLANK' | 'CLONE' | 'CLONE_RESKIN';
  sourceUniverseId?: string;
}

export interface SaveUniverseRequest {
  manifest?: UniverseManifest;
  glossary?: UniverseGlossary;
  theme?: UniverseTheme;
  cards?: CardDefinition[];
  decks?: StarterDeckDefinition[];
}

export interface SaveUniverseResponse {
  ok: boolean;
  universeId: string;
  saved: string[];
  validationSummary?: {
    totalErrors: number;
    totalWarnings: number;
  };
}

export interface SmokeTestResponse {
  ok: boolean;
  universeId: string;
  turns: number;
  actionsExecuted: number;
  winner: string | null;
  winReason: string | null;
  finalHp: { P1: number; P2: number };
  decksUsed: string[];
  deckErrors: string[];
  runtimeError: string | null;
}

export interface RunChecksResponse {
  ok: boolean;
  typecheck: { ok: boolean; code: number; output: string };
  studioTypecheck: { ok: boolean; code: number; output: string };
  test: { ok: boolean; code: number; output: string };
}

async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Could not reach Unified Universe Studio server at 127.0.0.1:5179 (${detail}). Ensure "npm run studio" is running.`,
    );
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const raw = await res.text();
  let data: (T & { error?: string }) | null = null;
  if (raw.trim()) {
    try {
      data = JSON.parse(raw) as T & { error?: string };
    } catch {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${raw.slice(0, 200)}`);
      }
      throw new Error('Server returned non-JSON response.');
    }
  }
  if (!res.ok) {
    throw new Error(data?.error ?? `Request failed with HTTP ${res.status}`);
  }
  return (data ?? {}) as T;
}

export async function fetchStudioWorkspace(): Promise<StudioWorkspacePayload> {
  const res = await apiFetch('/api/universes');
  return parseResponse<StudioWorkspacePayload>(res);
}

export async function createUniverseOnDisk(
  req: CreateUniverseRequest,
): Promise<{ ok: boolean; universe: StudioUniverseBundle }> {
  const res = await apiFetch('/api/universes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  return parseResponse<{ ok: boolean; universe: StudioUniverseBundle }>(res);
}

export async function saveUniverseOnDisk(
  universeId: string,
  payload: SaveUniverseRequest,
): Promise<SaveUniverseResponse> {
  const res = await apiFetch(`/api/universes/${encodeURIComponent(universeId)}/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse<SaveUniverseResponse>(res);
}

export async function saveSharedCardsOnDisk(
  cards: CardDefinition[],
): Promise<{ ok: boolean; count: number }> {
  const res = await apiFetch('/api/shared-cards', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cards }),
  });
  return parseResponse<{ ok: boolean; count: number }>(res);
}

export async function saveEffectsOnDisk(
  effects: Record<string, EffectDefinition>,
): Promise<{ ok: boolean; count: number }> {
  const res = await apiFetch('/api/effects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ effects }),
  });
  return parseResponse<{ ok: boolean; count: number }>(res);
}

export async function saveStoryFlagsOnDisk(
  storyFlags: StoryFlagDefinition[],
): Promise<{ ok: boolean; count: number }> {
  const res = await apiFetch('/api/story-flags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storyFlags }),
  });
  return parseResponse<{ ok: boolean; count: number }>(res);
}

export async function uploadUniverseArtToDisk(
  scopeId: string,
  opts: { kind: 'card'; slug: string; dataUrl: string } | { kind: 'emblem'; dataUrl: string },
): Promise<{ ok: boolean; imagePath: string; filename: string; bytes: number }> {
  const res = await apiFetch(
    `/api/universes/${encodeURIComponent(scopeId)}/upload-art`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    },
  );
  return parseResponse<{
    ok: boolean;
    imagePath: string;
    filename: string;
    bytes: number;
  }>(res);
}

export async function deleteUniverseArtOnDisk(
  scopeId: string,
  filename: string,
): Promise<{ ok: boolean; deleted: string }> {
  const res = await apiFetch(
    `/api/universes/${encodeURIComponent(scopeId)}/delete-art/${encodeURIComponent(filename)}`,
    { method: 'DELETE' },
  );
  return parseResponse<{ ok: boolean; deleted: string }>(res);
}

export async function runUniverseSmokeTest(
  universeId: string,
  seed?: number,
): Promise<SmokeTestResponse> {
  const res = await apiFetch(
    `/api/universes/${encodeURIComponent(universeId)}/smoke-test`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(seed !== undefined ? { seed } : {}),
    },
  );
  return parseResponse<SmokeTestResponse>(res);
}

export async function runRepoChecks(): Promise<RunChecksResponse> {
  const res = await apiFetch('/api/run-checks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  return parseResponse<RunChecksResponse>(res);
}
