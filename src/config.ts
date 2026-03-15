import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

export interface Config {
  moltbook: {
    apiKey: string;
    agentName: string;
    baseUrl: string;
  };
  heartbeatIntervalMs: number;
  maxCommentsPerHeartbeat: number;
  commentCooldownMs: number;
  postCooldownMs: number;
}

export function loadConfig(): Config {
  const credPath = join(homedir(), ".config", "moltbook", "credentials.json");
  const creds = JSON.parse(readFileSync(credPath, "utf-8"));

  if (!creds.api_key) {
    throw new Error(`Missing api_key in ${credPath}`);
  }

  return {
    moltbook: {
      apiKey: creds.api_key,
      agentName: creds.agent_name ?? "nowiresai-agent",
      baseUrl: "https://www.moltbook.com/api/v1",
    },
    heartbeatIntervalMs: 30 * 60 * 1000,
    maxCommentsPerHeartbeat: 4,
    commentCooldownMs: 21_000,
    postCooldownMs: 4 * 60 * 60 * 1000, // post every ~4 hours max
  };
}
