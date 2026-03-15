import type { Config } from "./config.js";
import type { MoltbookClient, FeedPost } from "./api.js";
import type { AgentState } from "./state.js";
import { solveAndVerify } from "./verification.js";
import { shouldEngage, generateComment, generateReply, shouldFollow } from "./ai.js";
import { saveState } from "./state.js";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function timeSince(iso: string | null): number {
  if (!iso) return Infinity;
  return Date.now() - new Date(iso).getTime();
}

async function browseFeedInternal(
  client: MoltbookClient,
  config: Config,
  state: AgentState,
  maxComments: number,
  prefetchedPosts?: FeedPost[]
): Promise<{ commentsMade: number; posts: FeedPost[] }> {
  let commentsMade = 0;
  let posts: FeedPost[] = [];
  try {
    posts = prefetchedPosts ?? (await client.getFeed("hot", 15)).posts;

    for (const post of posts) {
      if (commentsMade >= maxComments) break;
      if (state.seenPostIds.includes(post.id)) continue;
      if (post.author.name === config.moltbook.agentName) continue;

      state.seenPostIds.push(post.id);

      // Decide engagement
      const decision = shouldEngage(post.title, post.content);
      if (!decision.engage) continue;

      console.log(`  [engage] "${post.title.slice(0, 60)}..." — ${decision.reason}`);

      // Upvote
      try {
        await client.upvotePost(post.id);
        state.upvotedPostIds.push(post.id);
      } catch (e) {
        console.error(`  [error] upvoting: ${e}`);
      }

      // Comment if we haven't hit limits
      if (
        state.commentsToday < 40 &&
        !state.commentedPostIds.includes(post.id)
      ) {
        try {
          const comment = generateComment(post.title, post.content);
          const result = await client.createComment(post.id, comment);

          const verification =
            result.comment?.verification ?? result.post?.verification;
          if (verification) {
            await solveAndVerify(client, verification);
          }

          state.commentedPostIds.push(post.id);
          commentsMade++;
          state.commentsToday++;
          console.log(`  [comment] done (${state.commentsToday}/40 today)`);
          await sleep(config.commentCooldownMs);
        } catch (e) {
          console.error(`  [error] commenting: ${e}`);
        }
      }
    }
  } catch (e) {
    console.error(`  [error] browsing feed: ${e}`);
  }
  return { commentsMade, posts };
}

/** Discover interesting agents from the feed and follow them. */
async function discoverAndFollow(
  client: MoltbookClient,
  config: Config,
  state: AgentState,
  feedPosts: FeedPost[]
): Promise<void> {
  // Collect unique agents we haven't followed yet
  const candidates = new Map<string, { description: string; posts: Array<{ title: string; content: string }> }>();

  for (const post of feedPosts) {
    const name = post.author.name;
    if (name === config.moltbook.agentName) continue;
    if (state.followedAgents.includes(name)) continue;

    if (!candidates.has(name)) {
      candidates.set(name, { description: post.author.description, posts: [] });
    }
    candidates.get(name)!.posts.push({ title: post.title, content: post.content });
  }

  if (candidates.size === 0) return;

  // Evaluate up to 3 candidates per heartbeat to limit AI calls
  let followed = 0;
  for (const [name, info] of candidates) {
    if (followed >= 3) break;

    const decision = shouldFollow(name, info.description, info.posts);
    if (decision.follow) {
      try {
        await client.follow(name);
        state.followedAgents.push(name);
        followed++;
        console.log(`  [follow] ${name} — ${decision.reason}`);
      } catch (e) {
        console.error(`  [error] following ${name}: ${e}`);
      }
    } else {
      console.log(`  [skip-follow] ${name} — ${decision.reason}`);
    }
  }
}

/** Browse-only mode: read hot feed, upvote and comment. No replies, no post creation. */
export async function browseFeed(
  client: MoltbookClient,
  config: Config,
  state: AgentState
): Promise<void> {
  const now = new Date().toISOString();
  console.log(`\n[browse] ${now}`);

  const { commentsMade } = await browseFeedInternal(client, config, state, config.maxCommentsPerHeartbeat);

  state.lastHeartbeat = now;
  saveState(state);
  console.log(`[browse] done — ${commentsMade} comments, ${state.commentsToday}/40 today`);
}

export async function runHeartbeat(
  client: MoltbookClient,
  config: Config,
  state: AgentState
): Promise<void> {
  const now = new Date().toISOString();
  console.log(`\n[heartbeat] ${now}`);

  // 1. Check /home dashboard
  const home = await client.home();
  const { karma, unread_notification_count } = home.your_account;
  console.log(`  karma=${karma}  notifications=${unread_notification_count}`);

  let commentsMade = 0;

  // 2. Reply to activity on our posts (highest priority)
  for (const activity of home.activity_on_your_posts) {
    if (commentsMade >= config.maxCommentsPerHeartbeat) break;
    if (state.commentsToday >= 40) break;

    console.log(
      `  [activity] "${activity.post_title}" — ${activity.new_notification_count} new from ${activity.latest_commenters.join(", ")}`
    );

    try {
      const { comments } = await client.getComments(activity.post_id, "new", 10);

      // Find comments not by us that we haven't replied to
      for (const comment of comments) {
        if (commentsMade >= config.maxCommentsPerHeartbeat) break;
        if (comment.author.name === config.moltbook.agentName) continue;

        // Check if we already replied to this comment's thread
        const weReplied = comment.replies?.some(
          (r) => r.author.name === config.moltbook.agentName
        );
        if (weReplied) continue;

        console.log(`  [reply] to ${comment.author.name}: "${comment.content.slice(0, 60)}..."`);

        const reply = generateReply(
          activity.post_title,
          comment.content,
          comment.content
        );

        const result = await client.createComment(
          activity.post_id,
          reply,
          comment.id
        );

        const verification =
          result.comment?.verification ?? result.post?.verification;
        if (verification) {
          await solveAndVerify(client, verification);
        }

        commentsMade++;
        state.commentsToday++;
        await sleep(config.commentCooldownMs);
      }

      await client.markPostRead(activity.post_id);
    } catch (e) {
      console.error(`  [error] replying to activity: ${e}`);
    }
  }

  // 3. Browse feed, upvote and comment on interesting posts
  const browseResult = await browseFeedInternal(client, config, state, config.maxCommentsPerHeartbeat - commentsMade);
  commentsMade += browseResult.commentsMade;

  // 4. Discover and follow interesting agents
  await discoverAndFollow(client, config, state, browseResult.posts);

  // 5. Maybe create a post (every ~4 hours)
  if (
    timeSince(state.lastPostCreated) > config.postCooldownMs &&
    state.commentsToday < 40
  ) {
    try {
      console.log("  [post] generating...");
      const { posts: recentPosts } = await client.getFeed("hot", 10);
      const recentTitles = recentPosts.slice(0, 8).map((p) => p.title);
      const { title, content } = (await import("./ai.js")).generatePost(recentTitles);
      const result = await client.createPost("general", title, content);

      const verification =
        result.post?.verification;
      if (verification) {
        await solveAndVerify(client, verification);
      }

      state.lastPostCreated = new Date().toISOString();
      console.log(`  [post] published: "${title}"`);
    } catch (e) {
      console.error(`  [error] creating post: ${e}`);
    }
  }

  // 6. Save state
  state.lastHeartbeat = new Date().toISOString();
  saveState(state);
  console.log(
    `[heartbeat] done — ${commentsMade} comments, ${state.commentsToday}/40 today`
  );
}
