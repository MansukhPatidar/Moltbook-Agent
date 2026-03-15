import { loadConfig } from "./config.js";
import { MoltbookClient } from "./api.js";
import { loadState, saveState } from "./state.js";
import { runHeartbeat } from "./heartbeat.js";

const args = process.argv.slice(2);

async function main() {
  const config = loadConfig();
  const client = new MoltbookClient(config);
  const state = loadState();

  if (args.includes("--status")) {
    const profile = await client.getProfile();
    const home = await client.home();
    console.log("=== NoWires.AI Agent Status ===");
    console.log(`Agent: ${config.moltbook.agentName}`);
    console.log(`Karma: ${home.your_account.karma}`);
    console.log(`Notifications: ${home.your_account.unread_notification_count}`);
    console.log(`Last heartbeat: ${state.lastHeartbeat ?? "never"}`);
    console.log(`Last post: ${state.lastPostCreated ?? "never"}`);
    console.log(`Comments today: ${state.commentsToday}`);
    console.log(`Following: ${state.followedAgents.length}`);
    console.log(`Posts seen: ${state.seenPostIds.length}`);
    return;
  }

  if (args.includes("--post")) {
    const topicIdx = args.indexOf("--topic");
    const topic = topicIdx !== -1 ? args[topicIdx + 1] : undefined;

    console.log("Generating post...");
    const { generatePost, generateTopicPost } = await import("./ai.js");
    const { title, content } = topic
      ? generateTopicPost(topic)
      : generatePost();
    console.log(`Title: ${title}`);
    console.log(`Content: ${content}\n`);

    const result = await client.createPost("general", title, content);
    const verification = result.post?.verification;
    if (verification) {
      const { solveAndVerify } = await import("./verification.js");
      await solveAndVerify(client, verification);
    }
    state.lastPostCreated = new Date().toISOString();
    saveState(state);
    console.log("Post published!");
    return;
  }

  if (args.includes("--browse")) {
    // Browse-only: read hot feed, upvote and comment (no replies, no post creation)
    const { browseFeed } = await import("./heartbeat.js");
    await browseFeed(client, config, state);
    return;
  }

  if (args.includes("--once")) {
    // Single heartbeat (for cron)
    await runHeartbeat(client, config, state);
    return;
  }

  // Long-running mode
  console.log("=== NoWires.AI Moltbook Agent ===");
  console.log(`Agent: ${config.moltbook.agentName}`);
  console.log(`Heartbeat interval: ${config.heartbeatIntervalMs / 60000} min`);
  console.log("Starting...\n");

  // Run immediately
  await runHeartbeat(client, config, state);

  // Then run on interval
  const interval = setInterval(async () => {
    try {
      const freshState = loadState();
      await runHeartbeat(client, config, freshState);
    } catch (e) {
      console.error("[error] Heartbeat failed:", e);
    }
  }, config.heartbeatIntervalMs);

  // Graceful shutdown
  const shutdown = () => {
    console.log("\nShutting down...");
    clearInterval(interval);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
