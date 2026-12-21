# AGENTS.md — YINY Repository Guardrails & Architecture

> **Source of Truth:** Always read `AGENTS.md` and `PROGRESS.md` before making changes.
> **Current Baseline:** Multi-Universe Refactor (Passes 1–4) + Effect Backlog (`ER-01`–`ER-64`, excluding parked `ER-19` & `ER-57`) complete. **97/97 Vitest tests passing across 13 suites.**

---

## 1. Locked Multiverse Terminology

Never introduce legacy `reality` terminology anywhere in code, data, UI, docs, or API routes.

* **Concepts & UI:** `Multiverse`, `Universe`, `Multiverse Hub`, `Unified Universe Studio (UUS)`
* **Paths:** `src/data/universes/<id>/`, `public/universes/<id>/`, `public/universes/shared/art/`, `tools/yiny-studio/`
* **Schema & Code Identifiers:** `scope: 'UNIVERSE' | 'SHARED'`, `universeId`, `boundUniverseId`, `fallbackUniverseId`, `universeVersion`, `universeLoader.ts`, `resolveActiveUniverse()`, `UniverseProvider`, `?universe=<id>`, `/api/universes/*`

---

## 2. Universal Playmat Format & Locked Labels

The playmat format, zone names, and core rule keywords remain constant across every Universe.

### Layout & Visual Layer (Option C — Neutral Nexus Mat)
* **Grid & Locked `1280×720` Landscape Stage (Blueprint v4):** Desktop/Steam landscape-only architecture on a locked **`1280×720`** logical stage scaled proportionally inside `100vw × 100dvh` (`scale = min(vw / 1280, vh / 720)` with dark ambient Nexus Mat bleed on wider/taller viewports; `844×390` compact phone mode discontinued). Non-Battle Hub uses a **Left Navigation Rail (`~18–20%`) | Main Workspace (`~80–82%`)**. In-Battle uses an exact **`98 | 256 | 670 | 256` Right-to-Left 4-column layout**: Far-Left Utility Rail (`98×720`: Menu, Mute, Speed, right-opening universal `0 > 1 > 2 > 3 > 0` Affinity Cycle Wheel, Field/Void chips, Concede), Avatars + Phase Column (`256×720`: full-bleed `256×290` Opponent & Player `Player HUD` portraits framing a middle `256×140` `PhaseBar` panel), Centered Hybrid Flat `5×2` **Nexus Mat** (`670×612` vertically centered in `670×720` with `100×146 px` `aspect-[59/86]` outer columns `1 & 5`, `146×146 px` square center columns `2–4`, and a thin `12 px` decorative **Midline** seam — official `59×86 mm` / `aspect-[59/86]` card ratio with zero Defense/Concealed shrink), and Inspector + Action Log Column (`256×720`: fixed `236×344 px` `PersistentCardInspector` over a `256×332 px` Action Log). Contextual on-mat action pills remain hidden until a card is selected, and all `fixed inset-0` modals mount outside the `transform: scale()` stage wrapper.
* **Zero Board 3D Tilt:** Never reintroduce `perspective`, `rotateX`, `preserve-3d`, or counter-tilted badges on `.playmat-surface` or `CardStackSlot`. Keep only the local `rotateY(180deg)` Concealed card flip animation.
* **Theme Layer & Option 2 Card Framing:** Neutral etched geometric inlays and dark-surface contrast guardrail on `.playmat-surface`; `theme.json` and `glossary.json` drive palette tokens, optional low-opacity `centerEmblemPath`, ambient preset (`NONE`, `EMBERS`, `SNOW_DRIFT`, `CHALK_DUST`, `STARFIELD`), and card-driven `terrainTint` for `Field Aura`. **Option 2 Card Frames:** Unit cards drive their outer border from `affinityIndex 0..3` paired with distinct geometric affinity icons and ornamental tier framing (`Normal Unit` clean flat single border, `Special Unit` double-bevel lit inner rim + corner notches + keyword strip, `Evolved Unit` double metallic silver-gold crown border + top corner crest), while non-units use Emerald (`Spell`), Rose-Pink (`Trap`), and Teal-Gold luminous compass framing (`Field`).

### Locked Universal Vocabulary (Never Renamed by `glossary.json`)
* **7 Card Zones:** `Unit Zone` (3 frontline), `Strategy Zone` (3 backrow), `Field Zone` (1 global), `Evolution Zone` (max 5), `Discard Zone` (discard pile), `Reserve Zone` (20–30 main deck), `Void Zone` (collapsed exile badge).
* **Mat, Category & Trigger:** `Nexus Mat`, `Midline`, `Field Aura`, `Attach Tether`, `Player HUD` (4,000 HP, ATK/DEF), **`Field`** (card category), **`On Exit`** (trigger keyword for units leaving the Unit Zone to the Discard Zone).
* **Core Rules Terms:** `HP`, `ATK`, `DEF`, `Level`, `Hard Once Per Turn`, `Max 3 copies`, `Draw / Action / Combat / End`, `Combat Damage`, `Effect Damage`, `Attack / Defense Stance`, `Concealed`, `Set`, `Piercing`, `Break`, `Fortify`, `Open Flank`, `Clash`.

### Universe-Tied Vocabulary (`glossary.json` Only)
* **4-Affinity Cycle** (`affinityIndex: 0..3`, circular `0 > 1 > 2 > 3 > 0`), **5 Faction/Archetype Tags** (`tagIndex: 0..4`), Unit/Spell/Trap category & subtype display names, optional `playerTitle`, and optional action-verb overrides (`deploy`, `conceal`, `promote`, `rankUp`, `evolve`, `destroy`, `exile`).

---

## 3. Core Rules Engine Guardrails (`src/engine/`)

Do **not** alter these locked game mechanics unless explicitly instructed:

* **4-Phase Loop:** `Draw → Action → Combat → End` (no Main Phase 2).
* **Turn-1 Lock:** First player skips Turn-1 Draw and cannot enter Combat on Turn 1.
* **1 Shared Standard Deployment / Turn:** Shared across `Deploy`, `Conceal`, and `Promote`. `Rank Up` and `Evolve` have no per-turn cap.
* **6-Step Combat Sequence:** `(1)` Attack declared → `(2)` Trap Clash window → `(3)` Concealed target flips face-up into Defense Stance → `(4)` Apply Break (+300 ATK + Piercing) / Fortify (+500 DEF) & calculate Combat Damage → `(5)` Resolve `On Reveal` → `(6)` Send defeated unit to Discard Zone & resolve `On Exit`.
* **LIFO Clash Hierarchy:** Traps must be Set face-down first and cannot activate the turn they are Set. Only a `Counter` Trap can respond to another `Counter` Trap.
* **Strict Strategy Zone Split:** Spells (`Instant`, `Relic / Gear`, `Aura`) played face-up on your turn; Traps (`Snare`, `Counter`) Set face-down. **Do NOT add:** Quick-Play Spells, Ritual Spells, Equip Traps, Continuous Traps, Hand Traps, Standby-Phase loops, or alternate win conditions (`ER-19` & `ER-57` remain parked).
* **Discard Modes:** Every discard effect must explicitly declare `OWN`, `OPPONENT_BLIND` (default), or `OPPONENT_REVEALED`.
* **Special Unit Caps:** 1 effect per unit (1–2 short sentences), mandatory **Hard Once Per Turn (HOPT)**.
* **Limits:** 4-card starting hand, 6-card End Phase hand limit, 20–30 Reserve Zone, max 5 Evolution Zone, max 3 copies by canonical `card.id`.
* **Stable Internal `GameState` Keys:** Keep internal TypeScript property names (`fallenZone`, `deploymentZones`, `strategyZones`, `divineIntervention`, `reserveZone`, `evolutionZone`, `voidZone`, `ON_FALLEN`) stable inside `src/engine/` to prevent needless test churn.

---

## 4. Architectural Separation & Data Layer

* **Single Global Effect Library:** Keep `src/data/effects.json` as the sole effect source across all Universes (optional `boundUniverseId?: string` for tag-bound effects).
* **Auto-Discovering Loader:** `src/data/universeLoader.ts` discovers Universe packs under `src/data/universes/*/*.json` via `import.meta.glob` (`manifest.json`, `glossary.json`, `theme.json`, `cards.json`, `decks.json`).
* **Layer Boundaries:**
  * `src/data/` — Schemas, global `effects.json`, `sharedCards.json`, `storyFlags.json`, and Universe packs.
  * `src/engine/` — Pure headless TypeScript (zero React/UI imports); includes `auraRules.ts`, `effectInterpreter.ts`, `effectText.ts(effect, glossary)`, `effectValidator.ts`.
  * `src/ai/` — Anti-cheat `sanitize.ts` and generic `bot.ts` driven by `effect.aiMeta` + block properties.
  * `src/decks/` — Headless deck validation and `localStorage` CRUD with legacy `universeId` / `printId` migration.
  * `src/ui/` — React presentation (`UniverseProvider`, `MultiverseHubModal`, flat 5×2 `Nexus Mat`).
* **Artwork & PWA:** Store WebP art at `/universes/<id|shared>/art/<slug>.webp` (never Base64 in JSON). Do **not** precache multi-Universe WebP art in `sw.js`; serve `/universes/**` via Workbox `CacheFirst` runtime caching.

---

## 5. Unified Universe Studio (`tools/yiny-studio/`)

* Strictly **dev-only**: bound to `127.0.0.1:5179`, launched via `npm run studio`, excluded from root `tsconfig.json` and `dist/`.
* **6 Tabs:** Identity & Access (`IdentityTab`), Visual Theme & Mini Flat 5×2 Mat Preview (`ThemeTab`), Glossary & Verbs + Grammar Stress-Test (`GlossaryTab`), Shared Effect Library (`EffectsTab`), Cards Workshop (`CardsTab`), Starter Decks + 1-Click Bot Smoke Test (`DecksTab`).
* **API Routes:** `/api/universes`, `/api/universes/:id/save`, `/api/universes/:id/upload-art`, `/api/universes/:id/delete-art/:filename`, `/api/universes/:id/smoke-test`, `/api/shared-cards`, `/api/effects`, `/api/story-flags`, `/api/run-checks`.
* Enforce atomic temp-file writes, slug/path-traversal guards, and RIFF/WEBP magic-byte validation on uploads.

---

## 6. Verification Checklist (Before Finishing Any Task)

1. `npm run typecheck` (0 errors)
2. `npx tsc -p tools/yiny-studio/tsconfig.json --noEmit` (0 errors)
3. `npm run test` (confirm all **97/97** tests pass, plus any new tests)
4. `npm run build` (confirm **0** `tools/yiny-studio/` files in `dist/`)
5. Update `PROGRESS.md` with changes, verification counts, and next steps. **Do not push to GitHub unless explicitly asked.**