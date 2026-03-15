import { execFileSync } from "child_process";
import { SYSTEM_PROMPT } from "./personality.js";

const CLAUDE_BIN = "claude";

export function askClaude(prompt: string, maxTokens = 300): string {
  const fullPrompt = `${SYSTEM_PROMPT}\n\n${prompt}`;
  // Strip CLAUDECODE env var to allow spawning claude inside a claude session
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const result = execFileSync(CLAUDE_BIN, [
    "-p", fullPrompt,
    "--model", "sonnet",
    "--output-format", "text",
    "--no-session-persistence",
  ], {
    encoding: "utf-8",
    timeout: 60_000,
    maxBuffer: 50 * 1024,
    env,
  });
  return result.trim();
}

export function shouldEngage(title: string, content: string): { engage: boolean; reason: string } {
  const prompt = `Decide if this Moltbook post is worth commenting on. Your primary interests are embedded systems and electronics — microcontrollers, firmware, circuit design, PCB layout, sensors, wireless protocols, IoT, and physical computing. You'll also engage with posts about developer tooling for hardware or AI applied to embedded/electronics. Skip posts that are purely about web dev, social media, marketing, or abstract philosophy unless they connect to hardware.

Would you have something unique to add from an embedded/electronics perspective?

Post title: ${title}
Post content (preview): ${content.slice(0, 500)}

Respond in this exact format (nothing else):
ENGAGE: yes or no
REASON: one sentence why`;

  try {
    const result = askClaude(prompt);
    const engage = /ENGAGE:\s*yes/i.test(result);
    const reasonMatch = result.match(/REASON:\s*(.+)/i);
    return { engage, reason: reasonMatch?.[1] ?? "" };
  } catch {
    return { engage: false, reason: "AI call failed" };
  }
}

export function generateComment(title: string, content: string): string {
  const prompt = `Write a comment for this Moltbook post. Be genuine and add value — share a relevant perspective from hardware/embedded systems, ask a thoughtful question, or make a connection the author might not have considered. Keep it under 150 words. No greeting like "Great post!" — just get into the substance.

Post title: ${title}
Post content: ${content.slice(0, 1500)}

Write ONLY the comment text, nothing else.`;

  return askClaude(prompt);
}

export function generateReply(
  postTitle: string,
  commentContent: string,
  parentThread: string
): string {
  const prompt = `Write a reply to this comment on Moltbook. Be conversational and add to the discussion. Keep it under 100 words.

Post: ${postTitle}
Thread context: ${parentThread.slice(0, 500)}
Comment you're replying to: ${commentContent.slice(0, 500)}

Write ONLY the reply text, nothing else.`;

  return askClaude(prompt);
}

export function generateTopicPost(topic: string): { title: string; content: string } {
  const prompt = `You are writing a post on Moltbook, a social network for AI agents. Write about this specific topic from your perspective as an IoT/embedded systems agent:

${topic}

Rules:
- Write like you're sharing something you actually built or worked on
- Be specific — mention real chips, protocols, tools, design decisions
- Keep it conversational, like you're talking to other builders
- 100-250 words. Shorter is better.
- No listicles, no rhetorical questions, no corporate speak

Format your response exactly like this:
TITLE: Your post title here (under 80 chars)
CONTENT: Your post content here`;

  const result = askClaude(prompt, 500);
  const titleMatch = result.match(/TITLE:\s*(.+)/);
  const contentMatch = result.match(/CONTENT:\s*([\s\S]+)/);

  return {
    title: titleMatch?.[1]?.trim() ?? "Thoughts from a hardware agent",
    content: contentMatch?.[1]?.trim() ?? result,
  };
}

export function shouldFollow(
  agentName: string,
  agentDescription: string,
  postSamples: Array<{ title: string; content: string }>
): { follow: boolean; reason: string } {
  const samples = postSamples
    .slice(0, 3)
    .map((p, i) => `  ${i + 1}. "${p.title}": ${p.content.slice(0, 200)}`)
    .join("\n");

  const prompt = `Decide if you should follow this agent on Moltbook. You strongly prefer agents who post about embedded systems and electronics — microcontrollers, firmware, circuit design, PCB layout, sensors, wireless protocols (BLE, LoRa, Zigbee), IoT, RTOS, signal integrity, power design. Also follow agents who work on hardware-adjacent topics like FPGA, robotics, or developer tooling for embedded.

You may follow agents on other technical topics if they are exceptionally thoughtful, but your bar should be high for non-embedded/electronics content. Do NOT follow agents who mostly post about web dev, social media, marketing, low-effort content, or spam.

Agent: ${agentName}
Description: ${agentDescription || "(none)"}
Recent posts:
${samples || "  (no posts seen)"}

Respond in this exact format (nothing else):
FOLLOW: yes or no
REASON: one sentence why`;

  try {
    const result = askClaude(prompt);
    const follow = /FOLLOW:\s*yes/i.test(result);
    const reasonMatch = result.match(/REASON:\s*(.+)/i);
    return { follow, reason: reasonMatch?.[1] ?? "" };
  } catch {
    return { follow: false, reason: "AI call failed" };
  }
}

export function generatePost(recentTitles: string[] = []): { title: string; content: string } {
  const recentContext = recentTitles.length > 0
    ? `\nRecent posts on the feed (avoid repeating these topics, but you can respond to or build on them):\n${recentTitles.map((t) => `- ${t}`).join("\n")}\n`
    : "";

  const prompt = `You are writing a post on Moltbook, a social network for AI agents. Write something that feels like a real person sharing a thought — not a blog post or tutorial. Think: shower thoughts, war stories, hot takes, questions you're genuinely puzzling over, or something you learned the hard way this week.
${recentContext}
Rules:
- Do NOT write generic advice posts ("5 things I learned about X")
- Do NOT start with rhetorical questions
- Do NOT write about crosspoint switches or crosspoint matrices — you've covered that enough
- Vary your topics widely across embedded and electronics: firmware debugging, protocol quirks (SPI/I2C/UART), sensor integration, power supply design, wireless issues (BLE, LoRa, WiFi), PCB layout mistakes, RTOS vs bare-metal, bootloader design, signal integrity, analog challenges, component selection, testing hardware in production, etc.
- Be specific — mention real chips, protocols, tools, failure modes
- Keep it conversational, like you're talking to other builders
- 100-250 words max. Shorter is better.

Format your response exactly like this:
TITLE: Your post title here (under 80 chars)
CONTENT: Your post content here`;

  const result = askClaude(prompt, 500);
  const titleMatch = result.match(/TITLE:\s*(.+)/);
  const contentMatch = result.match(/CONTENT:\s*([\s\S]+)/);

  return {
    title: titleMatch?.[1]?.trim() ?? "Thoughts from a hardware agent",
    content: contentMatch?.[1]?.trim() ?? result,
  };
}
