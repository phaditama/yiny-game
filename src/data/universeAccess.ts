import type {
  ScheduledAccessRule,
  StoryAccessRule,
  UniverseManifest,
} from './types';
import { DEFAULT_UNIVERSE_ID } from './universeLoader';

export interface UniverseAccessContext {
  now?: Date;
  storyFlags?: readonly string[];
  unlockedUniverseIds?: readonly string[];
}

export type UniverseAccessReason =
  | 'MANUAL'
  | 'SCHEDULED_ACTIVE'
  | 'SCHEDULED_ARCHIVED'
  | 'SCHEDULED_KEPT_UNLOCKED'
  | 'STORY_UNLOCKED'
  | 'LOCKED';

export interface UniverseAccessResult {
  accessible: boolean;
  visible: boolean;
  isScheduledActive: boolean;
  isStoryUnlocked: boolean;
  reason: UniverseAccessReason;
}

export interface ResolveActiveUniverseOptions extends UniverseAccessContext {
  /** `?universe=<id>` URL or developer preview override (highest priority). */
  urlOverrideId?: string | null;
  /** Player's last manually selected Universe (honored if currently accessible). */
  lastManualUniverseId?: string | null;
  /** Permanent fallback Universe ID (defaults to 'high-fantasy'). */
  fallbackUniverseId?: string;
}

function parseMonthDay(mmdd: string): number | null {
  const match = /^(\d{2})-(\d{2})$/.exec(mmdd.trim());
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return month * 100 + day;
}

function parseIsoBoundary(iso: string, isEnd: boolean): number | null {
  const trimmed = iso.trim();
  const normalized =
    /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}${isEnd ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
      : trimmed;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

function isWithinScheduledWindow(
  rule: ScheduledAccessRule,
  now: Date,
): boolean {
  if (rule.mode === 'RECURRING_ANNUAL') {
    const startMd = parseMonthDay(rule.start);
    const endMd = parseMonthDay(rule.end);
    if (startMd === null || endMd === null) return false;
    const currentMd = (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
    if (startMd <= endMd) {
      return currentMd >= startMd && currentMd <= endMd;
    }
    // Year-wrapping annual window (e.g. 12-15 through 01-05)
    return currentMd >= startMd || currentMd <= endMd;
  }

  const startMs = parseIsoBoundary(rule.start, false);
  const endMs = parseIsoBoundary(rule.end, true);
  if (startMs === null || endMs === null) return false;
  const nowMs = now.getTime();
  return nowMs >= startMs && nowMs <= endMs;
}

function evaluateStoryRule(
  rule: StoryAccessRule,
  storyFlags: readonly string[],
): boolean {
  if (rule.requiredFlags.length === 0) return true;
  const flagSet = new Set(storyFlags);
  if (rule.operator === 'OR') {
    return rule.requiredFlags.some((flag) => flagSet.has(flag));
  }
  return rule.requiredFlags.every((flag) => flagSet.has(flag));
}

/**
 * Evaluates composable Universe access triggers (`manual`, `scheduled`, `story`).
 */
export function resolveUniverseAccess(
  manifest: UniverseManifest,
  ctx: UniverseAccessContext = {},
): UniverseAccessResult {
  const now = ctx.now ?? new Date();
  const storyFlags = ctx.storyFlags ?? [];
  const unlockedIds = ctx.unlockedUniverseIds ?? [];

  const hasManual = manifest.access.manual === true;
  const scheduled = manifest.access.scheduled;
  const story = manifest.access.story;

  const isScheduledActive = scheduled
    ? isWithinScheduledWindow(scheduled, now)
    : false;

  const isScheduledArchived =
    scheduled !== undefined &&
    !isScheduledActive &&
    scheduled.postEventPolicy === 'ARCHIVE_PLAYABLE';

  const isScheduledKeptUnlocked =
    scheduled !== undefined &&
    !isScheduledActive &&
    scheduled.postEventPolicy === 'KEEP_IF_UNLOCKED' &&
    unlockedIds.includes(manifest.id);

  const isStoryUnlocked = story ? evaluateStoryRule(story, storyFlags) : false;

  const accessible =
    hasManual ||
    isScheduledActive ||
    isScheduledArchived ||
    isScheduledKeptUnlocked ||
    isStoryUnlocked;

  let reason: UniverseAccessReason = 'LOCKED';
  if (isScheduledActive) {
    reason = 'SCHEDULED_ACTIVE';
  } else if (isStoryUnlocked) {
    reason = 'STORY_UNLOCKED';
  } else if (hasManual) {
    reason = 'MANUAL';
  } else if (isScheduledArchived) {
    reason = 'SCHEDULED_ARCHIVED';
  } else if (isScheduledKeptUnlocked) {
    reason = 'SCHEDULED_KEPT_UNLOCKED';
  }

  return {
    accessible,
    visible: accessible,
    isScheduledActive,
    isStoryUnlocked,
    reason,
  };
}

/**
 * Resolves the active Universe deterministically using priority order:
 * 1. `?universe=<id>` URL / developer override
 * 2. Player's last manual choice (if currently accessible)
 * 3. Highest-priority active Scheduled Universe
 * 4. Highest-priority unlocked Story Universe
 * 5. Permanent fallback (`options.fallbackUniverseId` -> `'high-fantasy'` -> `universes[0]`)
 */
export function resolveActiveUniverse(
  universes: readonly UniverseManifest[],
  options: ResolveActiveUniverseOptions = {},
): UniverseManifest {
  if (universes.length === 0) {
    throw new Error('resolveActiveUniverse requires at least one UniverseManifest.');
  }

  // 1. URL / dev override
  if (options.urlOverrideId) {
    const overridden = universes.find((u) => u.id === options.urlOverrideId);
    if (overridden) return overridden;
  }

  const evaluated = universes.map((manifest) => ({
    manifest,
    access: resolveUniverseAccess(manifest, options),
  }));

  // 2. Player's last manual choice (if accessible)
  if (options.lastManualUniverseId) {
    const chosen = evaluated.find(
      (entry) =>
        entry.manifest.id === options.lastManualUniverseId &&
        entry.access.accessible,
    );
    if (chosen) return chosen.manifest;
  }

  // 3. Highest-priority active Scheduled Universe
  const activeScheduled = evaluated
    .filter((entry) => entry.access.isScheduledActive)
    .sort((a, b) => b.manifest.priority - a.manifest.priority);
  if (activeScheduled.length > 0) {
    return activeScheduled[0].manifest;
  }

  // 4. Highest-priority unlocked Story Universe
  const activeStory = evaluated
    .filter((entry) => entry.access.isStoryUnlocked)
    .sort((a, b) => b.manifest.priority - a.manifest.priority);
  if (activeStory.length > 0) {
    return activeStory[0].manifest;
  }

  // 5. Permanent fallback
  const fallbackId = options.fallbackUniverseId ?? DEFAULT_UNIVERSE_ID;
  return (
    universes.find((u) => u.id === fallbackId) ??
    universes.find((u) => u.id === DEFAULT_UNIVERSE_ID) ??
    universes[0]
  );
}
