export type CaptionKind = 'manual' | 'asr' | 'unknown';
export type Band = 'few' | 'some' | 'many' | 'insufficient';
export type Confidence = 'low' | 'medium' | 'high';
export type TranscriptFailure = 'none' | 'gated' | 'pending' | 'login' | 'wrong-video';

export interface Signal {
  quote: string;
  reason: string;
}

export interface Transcript {
  videoId: string;
  text: string;
  kind: CaptionKind;
  lang: string;
}

export type TranscriptResponse =
  | { ok: true; transcript: Transcript }
  | { ok: false; reason: TranscriptFailure };

/** What the backend returns for one transcript. */
export interface ApiResult {
  band: Exclude<Band, 'insufficient'>;
  confidence: Confidence;
  signals: Signal[];
  modelVersion: string;
}

/** A finished verdict as shown to the user and kept in the local cache. */
export interface Verdict {
  band: Band;
  confidence: Confidence;
  signals: Signal[];
  captionKind: CaptionKind;
  wordCount: number;
  /** Why the band is "insufficient", when it is. */
  reason?: 'language' | 'too-short';
  modelVersion: string;
  analyzedAt: number;
}

export type BadgeState =
  | { phase: 'idle' }
  | { phase: 'consent' }
  | { phase: 'loading' }
  | { phase: 'result'; verdict: Verdict }
  | { phase: 'unavailable'; reason: TranscriptFailure }
  | { phase: 'error'; message: string }
  | { phase: 'quota' };
