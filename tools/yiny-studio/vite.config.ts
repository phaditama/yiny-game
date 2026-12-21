import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';

const studioRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(studioRoot, '../..');
const dataDir = path.join(repoRoot, 'src', 'data');
const universesDataDir = path.join(dataDir, 'universes');
const effectsPath = path.join(dataDir, 'effects.json');
const sharedCardsPath = path.join(dataDir, 'sharedCards.json');
const storyFlagsPath = path.join(dataDir, 'storyFlags.json');
const publicUniversesDir = path.join(repoRoot, 'public', 'universes');

const UNIVERSE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ART_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ART_FILENAME_RE = /^[a-z0-9-]+\.webp$/;
const UNIVERSE_ART_PATH_RE = /^\/universes\/[a-z0-9-]+\/art\/[a-z0-9-]+\.webp$/;
const UNIVERSE_EMBLEM_PATH_RE = /^\/universes\/[a-z0-9-]+\/emblem\.webp$/;
const STORY_FLAG_ID_RE = /^[A-Z0-9_]+$/;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8 MB

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        // Drain remaining bytes instead of calling req.destroy(), so the server
        // can send a clean HTTP 413 JSON response without dropping the socket.
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(
          new HttpError(
            413,
            `Request payload exceeds the ${Math.round(MAX_BODY_BYTES / (1024 * 1024))} MB limit.`,
          ),
        );
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw.trim() ? JSON.parse(raw) : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON body.'));
      }
    });
    req.on('error', (err) => reject(new HttpError(400, err.message)));
  });
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const formatted = `${JSON.stringify(data, null, 2)}\n`;
  fs.writeFileSync(tmpPath, formatted, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function writeBufferAtomic(filePath: string, buf: Buffer): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  }
}

function listWebpFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath)
    .filter((f) => ART_FILENAME_RE.test(f))
    .sort();
}

function isValidWebpBuffer(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  return (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function assertSafePathInside(baseDir: string, targetPath: string): void {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)
  ) {
    throw new Error('Path traversal rejected.');
  }
}

interface RawUniversePackDisk {
  manifest: Record<string, unknown>;
  glossary: Record<string, unknown>;
  theme: Record<string, unknown>;
  cards: Array<Record<string, unknown>>;
  decks: Array<Record<string, unknown>>;
  artFiles: string[];
  emblemExists: boolean;
}

function readUniversePackFromDisk(universeId: string): RawUniversePackDisk | null {
  if (!UNIVERSE_SLUG_RE.test(universeId)) return null;
  const dir = path.join(universesDataDir, universeId);
  assertSafePathInside(universesDataDir, dir);
  const files = ['manifest.json', 'glossary.json', 'theme.json', 'cards.json', 'decks.json'];
  if (!files.every((f) => fs.existsSync(path.join(dir, f)))) {
    return null;
  }

  const artDir = path.join(publicUniversesDir, universeId, 'art');
  const emblemPath = path.join(publicUniversesDir, universeId, 'emblem.webp');

  return {
    manifest: JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')),
    glossary: JSON.parse(fs.readFileSync(path.join(dir, 'glossary.json'), 'utf8')),
    theme: JSON.parse(fs.readFileSync(path.join(dir, 'theme.json'), 'utf8')),
    cards: JSON.parse(fs.readFileSync(path.join(dir, 'cards.json'), 'utf8')),
    decks: JSON.parse(fs.readFileSync(path.join(dir, 'decks.json'), 'utf8')),
    artFiles: listWebpFiles(artDir),
    emblemExists: fs.existsSync(emblemPath),
  };
}

function listAllUniversesFromDisk(): RawUniversePackDisk[] {
  if (!fs.existsSync(universesDataDir)) return [];
  const entries = fs
    .readdirSync(universesDataDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && UNIVERSE_SLUG_RE.test(d.name))
    .map((d) => d.name)
    .sort((a, b) => {
      if (a === 'high-fantasy') return -1;
      if (b === 'high-fantasy') return 1;
      return a.localeCompare(b);
    });

  const packs: RawUniversePackDisk[] = [];
  for (const slug of entries) {
    const pack = readUniversePackFromDisk(slug);
    if (pack) packs.push(pack);
  }
  return packs;
}

function validateCardsSecurity(
  cards: unknown,
  expectedScope?: 'UNIVERSE' | 'SHARED',
): string | null {
  if (!Array.isArray(cards)) return 'Expected a JSON array of cards.';
  const seenIds = new Set<string>();
  for (const item of cards) {
    if (!item || typeof item !== 'object') return 'Every card entry must be an object.';
    const card = item as Record<string, unknown>;
    if (typeof card.id !== 'string' || !card.id.trim()) {
      return 'Every card must have a non-empty string id.';
    }
    if (seenIds.has(card.id)) {
      return `Duplicate card ID detected: "${card.id}".`;
    }
    seenIds.add(card.id);
    if (expectedScope && card.scope !== expectedScope) {
      return `Card "${card.id}" must have scope "${expectedScope}".`;
    }
    if (card.imagePath !== undefined && card.imagePath !== '') {
      if (typeof card.imagePath !== 'string') {
        return `Card "${card.id}" has a non-string imagePath.`;
      }
      if (card.imagePath.startsWith('data:')) {
        return `Card "${card.id}" cannot store Base64 data URIs in imagePath.`;
      }
      if (card.imagePath.includes('..')) {
        return `Card "${card.id}" contains an unsafe path in imagePath.`;
      }
      if (!UNIVERSE_ART_PATH_RE.test(card.imagePath)) {
        return `Card "${card.id}" imagePath must match /universes/<universeId|shared>/art/<slug>.webp.`;
      }
    }
  }
  return null;
}

function validateManifestSecurity(
  manifest: unknown,
  expectedId: string,
): string | null {
  if (!manifest || typeof manifest !== 'object') {
    return 'Manifest must be an object.';
  }
  const m = manifest as Record<string, unknown>;
  if (m.id !== expectedId) {
    return `Manifest id "${String(m.id)}" cannot be changed from "${expectedId}".`;
  }
  if (typeof m.title !== 'string' || !m.title.trim()) {
    return 'Manifest must have a non-empty title.';
  }
  if (m.skinOverrides && typeof m.skinOverrides === 'object') {
    for (const [cardId, override] of Object.entries(
      m.skinOverrides as Record<string, Record<string, unknown>>,
    )) {
      if (override?.imagePath !== undefined && override.imagePath !== '') {
        if (
          typeof override.imagePath !== 'string' ||
          override.imagePath.startsWith('data:') ||
          override.imagePath.includes('..') ||
          !UNIVERSE_ART_PATH_RE.test(override.imagePath)
        ) {
          return `Skin override for "${cardId}" has an invalid imagePath.`;
        }
      }
    }
  }
  return null;
}

function validateThemeSecurity(theme: unknown): string | null {
  if (!theme || typeof theme !== 'object') return 'Theme must be an object.';
  const t = theme as Record<string, unknown>;
  if (t.centerEmblemPath !== undefined && t.centerEmblemPath !== '') {
    if (
      typeof t.centerEmblemPath !== 'string' ||
      t.centerEmblemPath.startsWith('data:') ||
      t.centerEmblemPath.includes('..') ||
      !UNIVERSE_EMBLEM_PATH_RE.test(t.centerEmblemPath)
    ) {
      return 'centerEmblemPath must match /universes/<universeId>/emblem.webp.';
    }
  }
  return null;
}

function deriveUniquePrefix(
  slug: string,
  existingPrefixes: Set<string>,
): string {
  const tokens = slug.split('-').filter(Boolean);
  let base =
    tokens.length >= 2
      ? `${tokens[0][0]}${tokens[1][0]}`.toUpperCase()
      : slug.slice(0, 2).toUpperCase();
  base = base.replace(/[^A-Z0-9]/g, 'U');
  if (base.length < 2) base = `${base}U`;
  if (!existingPrefixes.has(base)) return base;

  for (let i = 1; i <= 99; i += 1) {
    const candidate = `${base}${i}`;
    if (!existingPrefixes.has(candidate)) return candidate;
  }
  return `U${Date.now().toString(36).toUpperCase().slice(-3)}`;
}

function buildBlankUniversePack(id: string, title: string, tagline: string) {
  const manifest = {
    id,
    title,
    tagline: tagline || 'A newly forged Universe in the YINY Multiverse.',
    universeVersion: '1.0.0',
    minEngineVersion: '1.0.0',
    access: { manual: true },
    priority: 10,
    fallbackUniverseId: 'high-fantasy',
    sharedPoolPolicy: 'ALL',
    assetsBasePath: `/universes/${id}`,
  };

  const glossary = {
    affinities: [
      { index: 0, label: 'Aqua', key: 'aqua', color: '#38bdf8', iconKey: 'water' },
      { index: 1, label: 'Blaze', key: 'blaze', color: '#fb923c', iconKey: 'fire' },
      { index: 2, label: 'Aero', key: 'aero', color: '#34d399', iconKey: 'wind' },
      { index: 3, label: 'Terra', key: 'terra', color: '#fbbf24', iconKey: 'earth' },
    ],
    tags: [
      { index: 0, label: 'Vanguard', key: 'vanguard' },
      { index: 1, label: 'Mystic', key: 'mystic' },
      { index: 2, label: 'Brute', key: 'brute' },
      { index: 3, label: 'Wild', key: 'wild' },
      { index: 4, label: 'Ascendant', key: 'ascendant' },
    ],
    categories: {
      normalUnit: 'Normal Unit',
      specialUnit: 'Special Unit',
      evolvedUnit: 'Evolved Unit',
      spell: 'Spell',
      field: 'Field',
      trap: 'Trap',
    },
    subtypes: {
      instant: 'Instant',
      relic: 'Relic',
      aura: 'Aura',
      snare: 'Snare',
      counter: 'Counter',
    },
    playerTitle: 'Duelist',
    verbs: {
      deploy: 'Deploy',
      conceal: 'Conceal',
      promote: 'Promote',
      rankUp: 'Rank Up',
      evolve: 'Evolve',
      destroy: 'destroy',
      exile: 'exile',
    },
  };

  const theme = {
    baseMatTint: '#0b1120',
    borderAccent: '#6366f1',
    midlineGlow: '#818cf8',
    cardBackCrestTint: '#a5b4fc',
    frameAccents: {
      normalUnit: '#cbd5e1',
      specialUnit: '#f59e0b',
      evolvedUnit: '#a855f7',
      spell: '#10b981',
      field: '#14b8a6',
      trap: '#ec4899',
    },
    ambientFx: 'NONE',
    terrainTints: {
      '0': 'rgba(14, 116, 144, 0.38)',
      '1': 'rgba(194, 65, 12, 0.38)',
      '2': 'rgba(16, 185, 129, 0.34)',
      '3': 'rgba(180, 83, 9, 0.36)',
    },
  };

  return {
    manifest,
    glossary,
    theme,
    cards: [] as Array<Record<string, unknown>>,
    decks: [] as Array<Record<string, unknown>>,
  };
}

function buildClonedUniversePack(
  id: string,
  title: string,
  tagline: string,
  source: RawUniversePackDisk,
  clearArtForReskin: boolean,
  allExistingPacks: RawUniversePackDisk[],
) {
  const existingPrefixes = new Set<string>();
  for (const p of allExistingPacks) {
    for (const c of p.cards) {
      const cid = String(c.id ?? '');
      const prefix = cid.split('-')[0];
      if (prefix) existingPrefixes.add(prefix);
    }
  }
  const newPrefix = deriveUniquePrefix(id, existingPrefixes);

  const idMap = new Map<string, string>();
  let normalIdx = 1;
  let evoIdx = 1;
  for (const card of source.cards) {
    const oldId = String(card.id);
    const isEvo = card.category === 'Evolved Unit';
    const nextId = isEvo
      ? `${newPrefix}-E${evoIdx++}`
      : `${newPrefix}-${String(normalIdx++).padStart(2, '0')}`;
    idMap.set(oldId, nextId);
  }

  const cards = source.cards.map((card) => {
    const oldId = String(card.id);
    const nextId = idMap.get(oldId) ?? oldId;
    const cloned: Record<string, unknown> = {
      ...card,
      id: nextId,
      printIds: [nextId],
      scope: 'UNIVERSE',
      universeId: id,
    };
    if (clearArtForReskin) {
      delete cloned.imagePath;
    }
    if (Array.isArray(card.materials)) {
      cloned.materials = card.materials.map((m) => idMap.get(String(m)) ?? String(m));
    }
    return cloned;
  });

  const decks = source.decks.map((deck, idx) => {
    const remapEntry = (entry: Record<string, unknown>) => {
      const oldCardId = String(entry.cardId);
      const nextCardId = idMap.get(oldCardId) ?? oldCardId;
      return {
        cardId: nextCardId,
        printId: nextCardId,
        quantity: Number(entry.quantity) || 1,
      };
    };
    return {
      ...deck,
      id: `${id}-deck-${idx + 1}`,
      universeId: id,
      reserveZone: Array.isArray(deck.reserveZone)
        ? (deck.reserveZone as Array<Record<string, unknown>>).map(remapEntry)
        : [],
      evolutionZone: Array.isArray(deck.evolutionZone)
        ? (deck.evolutionZone as Array<Record<string, unknown>>).map(remapEntry)
        : [],
    };
  });

  const manifest = {
    ...source.manifest,
    id,
    title,
    tagline:
      tagline ||
      (clearArtForReskin
        ? `Reskinned from ${String(source.manifest.title ?? source.manifest.id)}`
        : `Cloned from ${String(source.manifest.title ?? source.manifest.id)}`),
    universeVersion: '1.0.0',
    access: { manual: true },
    priority: 10,
    fallbackUniverseId: 'high-fantasy',
    assetsBasePath: `/universes/${id}`,
    skinOverrides: clearArtForReskin ? {} : source.manifest.skinOverrides ?? {},
  };

  const theme = { ...source.theme };
  if (clearArtForReskin) {
    delete theme.centerEmblemPath;
  }

  return {
    manifest,
    glossary: JSON.parse(JSON.stringify(source.glossary)),
    theme,
    cards,
    decks,
  };
}

function collectArtReferences(targetPath: string): string[] {
  const refs: string[] = [];

  if (fs.existsSync(sharedCardsPath)) {
    const sharedCards = JSON.parse(fs.readFileSync(sharedCardsPath, 'utf8')) as Array<{
      id: string;
      name: string;
      imagePath?: string;
    }>;
    for (const c of sharedCards) {
      if (c.imagePath === targetPath) {
        refs.push(`Shared: ${c.id} (${c.name})`);
      }
    }
  }

  for (const pack of listAllUniversesFromDisk()) {
    const uid = String(pack.manifest.id);
    if (pack.theme.centerEmblemPath === targetPath) {
      refs.push(`${uid}: Theme Center Emblem`);
    }
    for (const c of pack.cards) {
      if (c.imagePath === targetPath) {
        refs.push(`${uid}: ${String(c.id)} (${String(c.name)})`);
      }
    }
    const overrides = pack.manifest.skinOverrides as
      | Record<string, { imagePath?: string }>
      | undefined;
    if (overrides) {
      for (const [cardId, ov] of Object.entries(overrides)) {
        if (ov?.imagePath === targetPath) {
          refs.push(`${uid}: Skin override for ${cardId}`);
        }
      }
    }
  }

  return refs;
}

function runSubprocess(
  command: string,
  args: string[],
): Promise<{ ok: boolean; code: number; output: string }> {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const child = spawn(isWin ? 'cmd.exe' : command, isWin ? ['/c', command, ...args] : args, {
      cwd: repoRoot,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks: string[] = [];
    child.stdout.on('data', (d: Buffer) => chunks.push(d.toString('utf8')));
    child.stderr.on('data', (d: Buffer) => chunks.push(d.toString('utf8')));
    child.on('close', (code) => {
      resolve({
        ok: code === 0,
        code: code ?? 1,
        output: chunks.join('').trim().slice(-6000),
      });
    });
    child.on('error', (err) => {
      resolve({ ok: false, code: 1, output: String(err) });
    });
  });
}

function toFsModuleUrl(absPath: string): string {
  const normalized = absPath.replace(/\\/g, '/');
  return `/@fs/${normalized.startsWith('/') ? normalized.slice(1) : normalized}`;
}

async function runUniverseSmokeTest(
  server: ViteDevServer,
  universeId: string,
  seed: number,
) {
  const pack = readUniversePackFromDisk(universeId);
  if (!pack) {
    return {
      ok: false,
      universeId,
      turns: 0,
      actionsExecuted: 0,
      winner: null as string | null,
      winReason: null as string | null,
      finalHp: { P1: 0, P2: 0 },
      decksUsed: [] as string[],
      deckErrors: [`Universe "${universeId}" not found.`],
      runtimeError: null as string | null,
    };
  }

  const sharedCards = JSON.parse(fs.readFileSync(sharedCardsPath, 'utf8'));
  const effectsMap = JSON.parse(fs.readFileSync(effectsPath, 'utf8'));

  const loaderMod = await server.ssrLoadModule(
    toFsModuleUrl(path.join(repoRoot, 'src', 'data', 'universeLoader.ts')),
  );
  const engineMod = await server.ssrLoadModule(
    toFsModuleUrl(path.join(repoRoot, 'src', 'engine', 'index.ts')),
  );
  const botMod = await server.ssrLoadModule(
    toFsModuleUrl(path.join(repoRoot, 'src', 'ai', 'bot.ts')),
  );

  const poolIndex = loaderMod.buildUniverseCardIndex(pack, sharedCards);
  const resolveCard = (id: string) => poolIndex.byIdOrPrintId.get(id);

  const deckErrors: string[] = [];
  const validDecks: Array<{
    name: string;
    reserveCardIds: string[];
    evolutionCardIds: string[];
  }> = [];

  for (const rawDeck of pack.decks) {
    const reserveCardIds: string[] = [];
    const evolutionCardIds: string[] = [];
    const rEntries = (rawDeck.reserveZone as Array<{ cardId: string; quantity: number }>) ?? [];
    const eEntries = (rawDeck.evolutionZone as Array<{ cardId: string; quantity: number }>) ?? [];
    for (const e of rEntries) {
      for (let i = 0; i < (e.quantity ?? 0); i += 1) reserveCardIds.push(e.cardId);
    }
    for (const e of eEntries) {
      for (let i = 0; i < (e.quantity ?? 0); i += 1) evolutionCardIds.push(e.cardId);
    }

    const deckName = String(rawDeck.name ?? rawDeck.id ?? 'Unnamed Deck');
    const check = engineMod.validateDeckList(
      { universeId, reserveCardIds, evolutionCardIds },
      resolveCard,
    );

    const customCodeCards = [...new Set([...reserveCardIds, ...evolutionCardIds])]
      .map((id) => resolveCard(id))
      .filter((c): c is { name: string; effectId?: string | null } => Boolean(c))
      .filter((c) => {
        if (!c.effectId) return false;
        const eff = effectsMap[c.effectId];
        return !eff || eff.mode === 'CUSTOM_CODE';
      })
      .map((c) => c.name);

    if (customCodeCards.length > 0) {
      deckErrors.push(
        `Deck "${deckName}" contains Needs Engine Code cards: ${customCodeCards.join(', ')}.`,
      );
    }

    if (!check.valid) {
      for (const err of check.errors) {
        deckErrors.push(`Deck "${deckName}": ${err}`);
      }
    } else if (customCodeCards.length === 0) {
      validDecks.push({ name: deckName, reserveCardIds, evolutionCardIds });
    }
  }

  if (validDecks.length === 0) {
    return {
      ok: false,
      universeId,
      turns: 0,
      actionsExecuted: 0,
      winner: null as string | null,
      winReason: null as string | null,
      finalHp: { P1: 0, P2: 0 },
      decksUsed: [] as string[],
      deckErrors:
        deckErrors.length > 0
          ? deckErrors
          : ['No valid starter decks found in decks.json (need at least 1 valid 20–30 card deck).'],
      runtimeError: null as string | null,
    };
  }

  const p1Deck = validDecks[0];
  const p2Deck = validDecks[1] ?? validDecks[0];

  try {
    return loaderMod.withRuntimeCardIndex(poolIndex, () => {
      let state = engineMod.createGame({
        seed,
        shuffle: true,
        player0Name: p1Deck.name,
        player1Name: p2Deck.name,
        player0Deck: {
          universeId,
          reserveCardIds: p1Deck.reserveCardIds,
          evolutionCardIds: p1Deck.evolutionCardIds,
        },
        player1Deck: {
          universeId,
          reserveCardIds: p2Deck.reserveCardIds,
          evolutionCardIds: p2Deck.evolutionCardIds,
        },
      });

      const MAX_TURNS = 120;
      const MAX_ACTIONS = 900;
      let actionsExecuted = 0;

      while (
        state.winner === null &&
        state.turnNumber <= MAX_TURNS &&
        actionsExecuted < MAX_ACTIONS
      ) {
        const actor = state.pendingPrompt?.playerId ?? state.activePlayer;
        const action = botMod.chooseBotAction(state, actor);
        try {
          state = engineMod.dispatch(state, action);
        } catch (err) {
          return {
            ok: false,
            universeId,
            turns: state.turnNumber,
            actionsExecuted,
            winner: null as string | null,
            winReason: null as string | null,
            finalHp: { P1: state.players[0].hp, P2: state.players[1].hp },
            decksUsed: [p1Deck.name, p2Deck.name],
            deckErrors,
            runtimeError: `Illegal bot action (${action.type}) on turn ${state.turnNumber}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          };
        }
        actionsExecuted += 1;
      }

      if (state.winner === null) {
        return {
          ok: false,
          universeId,
          turns: state.turnNumber,
          actionsExecuted,
          winner: null as string | null,
          winReason: null as string | null,
          finalHp: { P1: state.players[0].hp, P2: state.players[1].hp },
          decksUsed: [p1Deck.name, p2Deck.name],
          deckErrors,
          runtimeError: `Match hit safety cap (${state.turnNumber} turns / ${actionsExecuted} actions) without concluding.`,
        };
      }

      const winnerLabel = state.winner === 0 ? `P1 (${p1Deck.name})` : `P2 (${p2Deck.name})`;
      return {
        ok: true,
        universeId,
        turns: state.turnNumber,
        actionsExecuted,
        winner: winnerLabel,
        winReason: (state.winReason ?? 'HP_ZERO') as string,
        finalHp: { P1: state.players[0].hp, P2: state.players[1].hp },
        decksUsed: [p1Deck.name, p2Deck.name],
        deckErrors,
        runtimeError: null as string | null,
      };
    });
  } catch (err) {
    return {
      ok: false,
      universeId,
      turns: 0,
      actionsExecuted: 0,
      winner: null as string | null,
      winReason: null as string | null,
      finalHp: { P1: 0, P2: 0 },
      decksUsed: [p1Deck.name, p2Deck.name],
      deckErrors,
      runtimeError: err instanceof Error ? err.message : String(err),
    };
  }
}

function unifiedUniverseStudioApiPlugin(): Plugin {
  return {
    name: 'yiny-unified-universe-studio-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? '';
        if (!rawUrl.startsWith('/api/')) {
          next();
          return;
        }

        const urlPath = rawUrl.split('?')[0];

        try {
          // 1. GET /api/universes
          if (req.method === 'GET' && urlPath === '/api/universes') {
            const universes = listAllUniversesFromDisk();
            const effects = fs.existsSync(effectsPath)
              ? JSON.parse(fs.readFileSync(effectsPath, 'utf8'))
              : {};
            const sharedCards = fs.existsSync(sharedCardsPath)
              ? JSON.parse(fs.readFileSync(sharedCardsPath, 'utf8'))
              : [];
            const storyFlags = fs.existsSync(storyFlagsPath)
              ? JSON.parse(fs.readFileSync(storyFlagsPath, 'utf8'))
              : [];
            const sharedArtFiles = listWebpFiles(
              path.join(publicUniversesDir, 'shared', 'art'),
            );

            sendJson(res, 200, {
              universes,
              effects,
              sharedCards,
              storyFlags,
              sharedArtFiles,
            });
            return;
          }

          // 2. POST /api/universes (Scaffold BLANK | CLONE | CLONE_RESKIN)
          if (req.method === 'POST' && urlPath === '/api/universes') {
            const body = (await readJsonBody(req)) as {
              id?: string;
              title?: string;
              tagline?: string;
              mode?: 'BLANK' | 'CLONE' | 'CLONE_RESKIN';
              sourceUniverseId?: string;
            };
            const id = String(body.id ?? '').trim().toLowerCase();
            const title = String(body.title ?? '').trim();
            const tagline = String(body.tagline ?? '').trim();
            const mode = body.mode ?? 'BLANK';

            if (!UNIVERSE_SLUG_RE.test(id) || id === 'shared') {
              sendJson(res, 400, {
                error: 'Universe ID must be lowercase kebab-case (a-z, 0-9, -) and cannot be "shared".',
              });
              return;
            }
            if (!title) {
              sendJson(res, 400, { error: 'Universe title is required.' });
              return;
            }

            const targetDir = path.join(universesDataDir, id);
            assertSafePathInside(universesDataDir, targetDir);
            if (fs.existsSync(targetDir)) {
              sendJson(res, 409, { error: `Universe "${id}" already exists.` });
              return;
            }

            let created: {
              manifest: Record<string, unknown>;
              glossary: Record<string, unknown>;
              theme: Record<string, unknown>;
              cards: Array<Record<string, unknown>>;
              decks: Array<Record<string, unknown>>;
            };

            if (mode === 'CLONE' || mode === 'CLONE_RESKIN') {
              const sourceId = String(body.sourceUniverseId ?? 'high-fantasy').trim();
              const sourcePack = readUniversePackFromDisk(sourceId);
              if (!sourcePack) {
                sendJson(res, 404, {
                  error: `Source Universe "${sourceId}" not found.`,
                });
                return;
              }
              created = buildClonedUniversePack(
                id,
                title,
                tagline,
                sourcePack,
                mode === 'CLONE_RESKIN',
                listAllUniversesFromDisk(),
              );
            } else {
              created = buildBlankUniversePack(id, title, tagline);
            }

            fs.mkdirSync(targetDir, { recursive: true });
            const artDir = path.join(publicUniversesDir, id, 'art');
            fs.mkdirSync(artDir, { recursive: true });

            writeJsonAtomic(path.join(targetDir, 'manifest.json'), created.manifest);
            writeJsonAtomic(path.join(targetDir, 'glossary.json'), created.glossary);
            writeJsonAtomic(path.join(targetDir, 'theme.json'), created.theme);
            writeJsonAtomic(path.join(targetDir, 'cards.json'), created.cards);
            writeJsonAtomic(path.join(targetDir, 'decks.json'), created.decks);

            sendJson(res, 200, {
              ok: true,
              universe: readUniversePackFromDisk(id),
            });
            return;
          }

          // 3. POST /api/universes/:id/save
          const saveMatch = /^\/api\/universes\/([^/]+)\/save$/.exec(urlPath);
          if (req.method === 'POST' && saveMatch) {
            const universeId = decodeURIComponent(saveMatch[1]);
            if (!UNIVERSE_SLUG_RE.test(universeId)) {
              sendJson(res, 400, { error: 'Invalid Universe ID.' });
              return;
            }
            const targetDir = path.join(universesDataDir, universeId);
            assertSafePathInside(universesDataDir, targetDir);
            if (!fs.existsSync(targetDir)) {
              sendJson(res, 404, { error: `Universe "${universeId}" not found.` });
              return;
            }

            const body = (await readJsonBody(req)) as {
              manifest?: Record<string, unknown>;
              glossary?: Record<string, unknown>;
              theme?: Record<string, unknown>;
              cards?: Array<Record<string, unknown>>;
              decks?: Array<Record<string, unknown>>;
            };

            if (body.manifest !== undefined) {
              const err = validateManifestSecurity(body.manifest, universeId);
              if (err) {
                sendJson(res, 400, { error: err });
                return;
              }
            }
            if (body.theme !== undefined) {
              const err = validateThemeSecurity(body.theme);
              if (err) {
                sendJson(res, 400, { error: err });
                return;
              }
            }
            if (body.cards !== undefined) {
              const err = validateCardsSecurity(body.cards, 'UNIVERSE');
              if (err) {
                sendJson(res, 400, { error: err });
                return;
              }
            }
            if (body.decks !== undefined && !Array.isArray(body.decks)) {
              sendJson(res, 400, { error: 'Decks must be an array.' });
              return;
            }

            // Run Blueprint validator summary when cards are included
            let validationSummary: { totalErrors: number; totalWarnings: number } | undefined;
            if (body.cards !== undefined) {
              const validatorMod = await server.ssrLoadModule(
                toFsModuleUrl(path.join(repoRoot, 'src', 'engine', 'effectValidator.ts')),
              );
              const sharedCards = fs.existsSync(sharedCardsPath)
                ? JSON.parse(fs.readFileSync(sharedCardsPath, 'utf8'))
                : [];
              const effectsMap = fs.existsSync(effectsPath)
                ? JSON.parse(fs.readFileSync(effectsPath, 'utf8'))
                : {};
              const combined = [...body.cards, ...sharedCards];
              let totalErrors = 0;
              let totalWarnings = 0;
              for (const card of body.cards) {
                const resCheck = validatorMod.validateCardDefinition(card, combined, effectsMap);
                totalErrors += resCheck.errors.length;
                totalWarnings += resCheck.warnings.length;
              }
              validationSummary = { totalErrors, totalWarnings };
            }

            const saved: string[] = [];
            if (body.manifest !== undefined) {
              writeJsonAtomic(path.join(targetDir, 'manifest.json'), body.manifest);
              saved.push('manifest');
            }
            if (body.glossary !== undefined) {
              writeJsonAtomic(path.join(targetDir, 'glossary.json'), body.glossary);
              saved.push('glossary');
            }
            if (body.theme !== undefined) {
              writeJsonAtomic(path.join(targetDir, 'theme.json'), body.theme);
              saved.push('theme');
            }
            if (body.cards !== undefined) {
              writeJsonAtomic(path.join(targetDir, 'cards.json'), body.cards);
              saved.push('cards');
            }
            if (body.decks !== undefined) {
              writeJsonAtomic(path.join(targetDir, 'decks.json'), body.decks);
              saved.push('decks');
            }

            sendJson(res, 200, { ok: true, universeId, saved, validationSummary });
            return;
          }

          // 4. POST /api/shared-cards
          if (req.method === 'POST' && urlPath === '/api/shared-cards') {
            const body = (await readJsonBody(req)) as { cards?: unknown };
            const err = validateCardsSecurity(body.cards, 'SHARED');
            if (err) {
              sendJson(res, 400, { error: err });
              return;
            }
            writeJsonAtomic(sharedCardsPath, body.cards);
            sendJson(res, 200, { ok: true, count: (body.cards as unknown[]).length });
            return;
          }

          // 5. POST /api/effects
          if (req.method === 'POST' && urlPath === '/api/effects') {
            const body = (await readJsonBody(req)) as {
              effects?: Record<string, Record<string, unknown>>;
            };
            if (!body.effects || typeof body.effects !== 'object' || Array.isArray(body.effects)) {
              sendJson(res, 400, { error: 'Expected { effects: Record<string, EffectDefinition> }.' });
              return;
            }
            for (const [key, eff] of Object.entries(body.effects)) {
              if (!eff || typeof eff !== 'object' || eff.id !== key) {
                sendJson(res, 400, { error: `Effect key "${key}" does not match effect.id.` });
                return;
              }
            }
            writeJsonAtomic(effectsPath, body.effects);
            sendJson(res, 200, { ok: true, count: Object.keys(body.effects).length });
            return;
          }

          // 6. POST /api/story-flags
          if (req.method === 'POST' && urlPath === '/api/story-flags') {
            const body = (await readJsonBody(req)) as { storyFlags?: unknown };
            if (!Array.isArray(body.storyFlags)) {
              sendJson(res, 400, { error: 'Expected { storyFlags: StoryFlagDefinition[] }.' });
              return;
            }
            const seen = new Set<string>();
            for (const entry of body.storyFlags) {
              if (!entry || typeof entry !== 'object') {
                sendJson(res, 400, { error: 'Every story flag must be an object.' });
                return;
              }
              const f = entry as Record<string, unknown>;
              if (typeof f.id !== 'string' || !STORY_FLAG_ID_RE.test(f.id)) {
                sendJson(res, 400, {
                  error: `Story flag ID "${String(f.id)}" must be UPPER_SNAKE_CASE.`,
                });
                return;
              }
              if (seen.has(f.id)) {
                sendJson(res, 400, { error: `Duplicate story flag ID "${f.id}".` });
                return;
              }
              seen.add(f.id);
              if (typeof f.label !== 'string' || !f.label.trim()) {
                sendJson(res, 400, { error: `Story flag "${f.id}" needs a non-empty label.` });
                return;
              }
            }
            writeJsonAtomic(storyFlagsPath, body.storyFlags);
            sendJson(res, 200, { ok: true, count: body.storyFlags.length });
            return;
          }

          // 7. POST /api/universes/:id/upload-art (id = <universeId> | 'shared', kind = 'card' | 'emblem')
          const uploadMatch = /^\/api\/universes\/([^/]+)\/upload-art$/.exec(urlPath);
          if (req.method === 'POST' && uploadMatch) {
            const scopeId = decodeURIComponent(uploadMatch[1]);
            if (scopeId !== 'shared' && !UNIVERSE_SLUG_RE.test(scopeId)) {
              sendJson(res, 400, { error: 'Invalid target Universe ID.' });
              return;
            }
            if (scopeId !== 'shared' && !readUniversePackFromDisk(scopeId)) {
              sendJson(res, 404, { error: `Universe "${scopeId}" not found.` });
              return;
            }

            const body = (await readJsonBody(req)) as {
              kind?: 'card' | 'emblem';
              slug?: string;
              dataUrl?: string;
            };
            const kind = body.kind ?? 'card';
            const dataUrl = String(body.dataUrl ?? '');
            const prefix = 'data:image/webp;base64,';
            if (!dataUrl.startsWith(prefix)) {
              sendJson(res, 400, {
                error: 'Artwork must be a compressed WebP data URL (data:image/webp;base64,...).',
              });
              return;
            }

            const buf = Buffer.from(dataUrl.slice(prefix.length), 'base64');
            if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
              sendJson(res, 400, {
                error: `Artwork exceeds the ${Math.round(MAX_UPLOAD_BYTES / 1024)} KB size limit.`,
              });
              return;
            }
            if (!isValidWebpBuffer(buf)) {
              sendJson(res, 400, {
                error: 'Invalid WebP payload (RIFF/WEBP header check failed).',
              });
              return;
            }

            if (kind === 'emblem') {
              if (scopeId === 'shared') {
                sendJson(res, 400, { error: 'Center emblems must belong to a specific Universe.' });
                return;
              }
              const targetPath = path.join(publicUniversesDir, scopeId, 'emblem.webp');
              assertSafePathInside(publicUniversesDir, targetPath);
              writeBufferAtomic(targetPath, buf);
              sendJson(res, 200, {
                ok: true,
                imagePath: `/universes/${scopeId}/emblem.webp`,
                filename: 'emblem.webp',
                bytes: buf.length,
              });
              return;
            }

            const rawSlug = String(body.slug ?? '').trim();
            if (rawSlug.includes('..') || rawSlug.includes('/') || rawSlug.includes('\\')) {
              sendJson(res, 400, {
                error: 'Invalid art slug: path separators and traversal segments are forbidden.',
              });
              return;
            }
            const slug = rawSlug
              .replace(/\.(?:webp|png|jpe?g|jfif|gif|bmp|svg)$/i, '')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '');
            if (!ART_SLUG_RE.test(slug)) {
              sendJson(res, 400, {
                error: 'Invalid art slug. Use lowercase letters, numbers, and hyphens only.',
              });
              return;
            }
            const filename = `${slug}.webp`;
            if (!ART_FILENAME_RE.test(filename)) {
              sendJson(res, 400, { error: 'Invalid WebP filename.' });
              return;
            }

            const targetDir = path.join(publicUniversesDir, scopeId, 'art');
            const targetPath = path.join(targetDir, filename);
            assertSafePathInside(publicUniversesDir, targetPath);
            writeBufferAtomic(targetPath, buf);

            sendJson(res, 200, {
              ok: true,
              imagePath: `/universes/${scopeId}/art/${filename}`,
              filename,
              bytes: buf.length,
            });
            return;
          }

          // 8. DELETE /api/universes/:id/delete-art/:filename
          const deletePrefix = '/api/universes/';
          if (req.method === 'DELETE' && urlPath.startsWith(deletePrefix)) {
            const rest = urlPath.slice(deletePrefix.length);
            const parts = rest.split('/');
            if (parts.length !== 3 || parts[1] !== 'delete-art') {
              sendJson(res, 400, { error: 'Invalid art deletion path.' });
              return;
            }
            const scopeId = decodeURIComponent(parts[0]);
            const filename = decodeURIComponent(parts[2]);

            if (
              (scopeId !== 'shared' && !UNIVERSE_SLUG_RE.test(scopeId)) ||
              filename.includes('..') ||
              filename.includes('/') ||
              filename.includes('\\') ||
              !ART_FILENAME_RE.test(filename)
            ) {
              sendJson(res, 400, { error: 'Invalid Universe ID or filename.' });
              return;
            }

            const isEmblem = filename === 'emblem.webp';
            const webPath = isEmblem
              ? `/universes/${scopeId}/emblem.webp`
              : `/universes/${scopeId}/art/${filename}`;

            const refs = collectArtReferences(webPath);
            if (refs.length > 0) {
              sendJson(res, 409, {
                error: `Cannot delete ${filename}: still referenced by ${refs.join(', ')}.`,
                referencedBy: refs,
              });
              return;
            }

            const targetPath = isEmblem
              ? path.join(publicUniversesDir, scopeId, 'emblem.webp')
              : path.join(publicUniversesDir, scopeId, 'art', filename);
            assertSafePathInside(publicUniversesDir, targetPath);

            if (fs.existsSync(targetPath)) {
              fs.unlinkSync(targetPath);
            }
            sendJson(res, 200, { ok: true, deleted: filename });
            return;
          }

          // 9. POST /api/universes/:id/smoke-test
          const smokeMatch = /^\/api\/universes\/([^/]+)\/smoke-test$/.exec(urlPath);
          if (req.method === 'POST' && smokeMatch) {
            const universeId = decodeURIComponent(smokeMatch[1]);
            if (!UNIVERSE_SLUG_RE.test(universeId)) {
              sendJson(res, 400, { error: 'Invalid Universe ID.' });
              return;
            }
            const body = (await readJsonBody(req)) as { seed?: number };
            const seed = typeof body.seed === 'number' && Number.isFinite(body.seed)
              ? Math.floor(body.seed)
              : 4201;
            const report = await runUniverseSmokeTest(server, universeId, seed);
            sendJson(res, 200, report);
            return;
          }

          // 10. POST /api/run-checks
          if (req.method === 'POST' && urlPath === '/api/run-checks') {
            const typecheck = await runSubprocess('npm', ['run', 'typecheck']);
            const studioTypecheck = await runSubprocess('npx', [
              'tsc',
              '-p',
              'tools/yiny-studio/tsconfig.json',
              '--noEmit',
            ]);
            const test = await runSubprocess('npm', ['run', 'test']);
            sendJson(res, 200, {
              ok: typecheck.ok && studioTypecheck.ok && test.ok,
              typecheck,
              studioTypecheck,
              test,
            });
            return;
          }

          sendJson(res, 404, { error: `Unknown studio endpoint: ${req.method} ${urlPath}` });
        } catch (err) {
          const status = err instanceof HttpError ? err.status : 500;
          sendJson(res, status, {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });
    },
  };
}

export default defineConfig({
  root: studioRoot,
  publicDir: path.resolve(repoRoot, 'public'),
  plugins: [react(), tailwindcss(), unifiedUniverseStudioApiPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5179,
    strictPort: true,
    fs: {
      allow: [repoRoot],
    },
  },
});
