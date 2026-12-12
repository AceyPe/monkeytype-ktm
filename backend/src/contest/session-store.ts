import {
  createValidatorState,
  validateKeystroke,
  type ContestValidatorState,
} from "@monkeytype/contest-validation";
import {
  createTrace,
  getWordChunk,
  type ContentTrace,
} from "@monkeytype/test-content";
import { maskWords } from "@monkeytype/util/word-mask";
import { randomBytes } from "node:crypto";
import { config } from "./config";

export type ContestSession = {
  traceId: string;
  userId: string;
  channelId: string;
  trace: ContentTrace;
  /** Per-session seed the word chunks are masked with (see word-mask). */
  wordSeed: string;
  validator: ContestValidatorState;
  createdAt: number;
  finished: boolean;
  lastProcessedSeq: number;
};

const sessions = new Map<string, ContestSession>();
const traces = new Map<string, ContentTrace>();

function pruneExpired(): void {
  const cutoff = Date.now() - config.sessionTtlMs;
  for (const [id, session] of sessions) {
    if (session.createdAt < cutoff) {
      sessions.delete(id);
      traces.delete(session.traceId);
    }
  }
}

export function createSession(userId: string): ContestSession {
  pruneExpired();
  const traceId = crypto.randomUUID();
  const trace = createTrace({
    traceId,
    mode: "time",
    language: "english",
    wordCount: config.wordCount,
    contestSafe: true,
  });
  traces.set(traceId, trace);

  const session: ContestSession = {
    traceId,
    userId,
    channelId: `contest-${traceId}`,
    trace,
    wordSeed: randomBytes(16).toString("base64url"),
    validator: createValidatorState(trace.words),
    createdAt: Date.now(),
    finished: false,
    lastProcessedSeq: -1,
  };
  sessions.set(traceId, session);
  return session;
}

export function getSession(traceId: string): ContestSession | undefined {
  pruneExpired();
  return sessions.get(traceId);
}

export function getWordChunkForSession(
  traceId: string,
  userId: string,
  chunkIndex: number,
): {
  chunkIndex: number;
  data: string;
  totalWords: number;
  hasMore: boolean;
} | null {
  const session = getSession(traceId);
  if (session === undefined || session.userId !== userId) return null;
  const { words, ...rest } = getWordChunk(
    session.trace,
    chunkIndex,
    config.chunkSize,
  );
  // masked so the words can't be read from the network tab / raw JSON
  return { ...rest, data: maskWords(words, session.wordSeed, chunkIndex) };
}

export function processKeystroke(
  traceId: string,
  char: string,
  seq: number,
): {
  correct: boolean;
  seq: number;
  errors: number;
  wordIndex: number;
  finished: boolean;
} | null {
  const session = getSession(traceId);
  if (session === undefined || session.finished) return null;

  if (seq <= session.lastProcessedSeq) {
    return {
      correct: true,
      seq,
      errors: session.validator.errors,
      wordIndex: session.validator.wordIndex,
      finished: session.finished,
    };
  }
  session.lastProcessedSeq = seq;

  const result = validateKeystroke(session.validator, char);
  session.validator = result.state;

  return {
    correct: result.correct,
    seq,
    errors: session.validator.errors,
    wordIndex: session.validator.wordIndex,
    finished: session.finished,
  };
}

export function finishSession(traceId: string): ContestSession | null {
  const session = getSession(traceId);
  if (session === undefined) return null;
  session.finished = true;
  return session;
}
