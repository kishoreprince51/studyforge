/**
 * The only event shapes the renderer may subscribe to.
 *
 * `BuildProgress` is the persisted-job channel. The transcript, AI and player
 * events are progress/observation channels, not a second command surface:
 * commands still go through the typed `Api` methods in contracts.ts.
 */
import type { BuildProgress } from './contracts';

export type { BuildProgress };

/** Transcript resolution progress, in the only order the resolver allows. */
export type TranscriptProgress =
  | { state: 'resolving'; videoId: string }
  | { state: 'fetched'; videoId: string; cueCount: number }
  | { state: 'unavailable'; videoId: string; outcome: 'empty_body' | 'rate_limited' | 'error' }
  | { state: 'imported'; videoId: string; cueCount: number }
  | { state: 'pasted'; videoId: string; cueCount: number; estimated: true }
  | { state: 'description_only'; videoId: string; reason: 'no_transcript' | 'user_choice' };

/** AI generation progress. A streamed token is optional; providers may not stream. */
export type AIProgress =
  | { state: 'calling'; scope: 'architect' | 'notes' | 'quiz' | 'placement' | 'revise'; lessonId?: string }
  | { state: 'streaming_token'; scope: string; lessonId?: string; token: string }
  | { state: 'validated'; scope: string; lessonId?: string }
  | { state: 'repaired'; scope: string; lessonId?: string; errors: string[] }
  | { state: 'failed'; scope: string; lessonId?: string; code: string; message: string };

/** Player events emitted by the IFrame bridge, never by ad-hoc channels. */
export type PlayerEvent =
  | { state: 'ready'; videoId: string; durationSeconds: number }
  | { state: 'seeked'; videoId: string; seconds: number }
  | { state: 'ended'; videoId: string }
  | { state: 'error'; videoId: string; code: number; message: string };

export type AppEvent =
  | { channel: 'build:progress'; payload: BuildProgress }
  | { channel: 'transcript:progress'; payload: TranscriptProgress }
  | { channel: 'ai:progress'; payload: AIProgress }
  | { channel: 'player:event'; payload: PlayerEvent };

export type EventChannel = AppEvent['channel'];
