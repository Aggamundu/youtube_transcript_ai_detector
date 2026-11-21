export type CaptionKind = 'manual' | 'asr' | 'unknown';
export type Band = 'few' | 'many' | 'insufficient';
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
  /** Caption line starts as [character offset into text, seconds into the video], when known. */
  cues?: [number, number][];
}

export type TranscriptResponse =
  | { ok: true; transcript: Transcript }
  | { ok: false; reason: TranscriptFailure };

/** One chunk score from the classifier: a word range of the cleaned transcript and its probability. */
export interface ApiChunk {
  /** First word of the chunk (0-based, inclusive) in the transcript text that was sent. */
  start: number;
  /** One past the last word of the chunk. */
  end: number;
  /** Model probability (0-1) that this chunk reads like AI-written text. */
  probability: number;
}

/** What the backend returns for one transcript. `probability` and `chunks` come from the trained classifier. */
export interface ApiResult {
  band: Exclude<Band, 'insufficient'>;
  confidence: Confidence;
  signals: Signal[];
  modelVersion: string;
  /** Whole-transcript probability (0-1), when the backend is the classifier. */
  probability?: number;
  chunks?: ApiChunk[];
}

/** A scored chunk as kept in the verdict: its range, an excerpt to show, and its band. */
export interface ChunkScore {
  start: number;
  end: number;
  probability: number;
  band: Exclude<Band, 'insufficient'>;
  /** The start of the chunk's text, cut to keep the local cache small. */
  excerpt: string;
  /** True when the excerpt is shorter than the chunk. */
  truncated: boolean;
  /** Seconds into the video where the chunk starts and ends, when caption times were available. */
  startTime?: number;
  endTime?: number;
}

/** A finished verdict as shown to the user and kept in the local cache. */
export interface Verdict {
  band: Band;
  confidence: Confidence;
  signals: Signal[];
  probability?: number;
  chunks?: ChunkScore[];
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
  | { phase: 'quota' }
  | { phase: 'paused' };
