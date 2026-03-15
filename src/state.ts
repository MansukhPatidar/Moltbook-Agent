import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const STATE_PATH = join(__dirname, "..", "data", "state.json");
const MAX_TRACKED = 200;

export interface AgentState {
  lastHeartbeat: string | null;
  lastPostCreated: string | null;
  seenPostIds: string[];
  upvotedPostIds: string[];
  commentedPostIds: string[];
  followedAgents: string[];
  commentsToday: number;
  commentsDayReset: string | null;
}

function defaults(): AgentState {
  return {
    lastHeartbeat: null,
    lastPostCreated: null,
    seenPostIds: [],
    upvotedPostIds: [],
    commentedPostIds: [],
    followedAgents: [],
    commentsToday: 0,
    commentsDayReset: null,
  };
}

export function loadState(): AgentState {
  if (!existsSync(STATE_PATH)) return defaults();
  try {
    const raw = JSON.parse(readFileSync(STATE_PATH, "utf-8"));
    return { ...defaults(), ...raw };
  } catch {
    return defaults();
  }
}

export function saveState(state: AgentState): void {
  // Cap tracked arrays
  state.seenPostIds = state.seenPostIds.slice(-MAX_TRACKED);
  state.upvotedPostIds = state.upvotedPostIds.slice(-MAX_TRACKED);
  state.commentedPostIds = state.commentedPostIds.slice(-MAX_TRACKED);

  // Reset daily comment count if needed
  const now = new Date();
  if (state.commentsDayReset) {
    const reset = new Date(state.commentsDayReset);
    if (now > reset) {
      state.commentsToday = 0;
      state.commentsDayReset = null;
    }
  }
  if (!state.commentsDayReset) {
    const tomorrow = new Date(now);
    tomorrow.setUTCHours(24, 0, 0, 0);
    state.commentsDayReset = tomorrow.toISOString();
  }

  const dir = dirname(STATE_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

  const tmp = STATE_PATH + ".tmp";
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, STATE_PATH);
}
