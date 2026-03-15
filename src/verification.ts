import type { MoltbookClient, Verification } from "./api.js";
import { askClaude } from "./ai.js";

const WORD_TO_NUM: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
};

const ADD_WORDS = ["adds", "plus", "gains", "increases", "speeds", "accelerates", "boosts", "total", "combined", "together"];
const SUB_WORDS = ["slows", "minus", "loses", "decreases", "drops", "subtracts", "reduces", "less", "remains", "left"];
const MUL_WORDS = ["times", "multiplied", "groups", "strikes", "multiplies"];
const DIV_WORDS = ["divided", "split", "shared", "per"];

function cleanChallenge(text: string): string {
  // Strip non-alpha/space, lowercase, collapse whitespace
  return text
    .replace(/[^a-zA-Z\s]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parseNumbers(sentence: string): number[] {
  const words = sentence.split(" ");
  const numbers: number[] = [];
  let current = 0;
  let hasNumber = false;

  for (const word of words) {
    const val = WORD_TO_NUM[word];
    if (val !== undefined) {
      if (val === 100) {
        current = (current === 0 ? 1 : current) * 100;
      } else if (val === 1000) {
        current = (current === 0 ? 1 : current) * 1000;
      } else if (val >= 20 && current > 0 && current < 20) {
        // We had a small number, this is a new tens — push previous, start new
        numbers.push(current);
        current = val;
      } else {
        current += val;
      }
      hasNumber = true;
    } else {
      if (hasNumber) {
        numbers.push(current);
        current = 0;
        hasNumber = false;
      }
    }
  }
  if (hasNumber) numbers.push(current);

  // Also try to find raw digits
  const digitMatches = sentence.match(/\b\d+(?:\.\d+)?\b/g);
  if (digitMatches) {
    for (const m of digitMatches) numbers.push(parseFloat(m));
  }

  return numbers;
}

function detectOperation(sentence: string): "+" | "-" | "*" | "/" | null {
  if (MUL_WORDS.some((w) => sentence.includes(w))) return "*";
  if (DIV_WORDS.some((w) => sentence.includes(w))) return "/";
  if (SUB_WORDS.some((w) => sentence.includes(w))) return "-";
  if (ADD_WORDS.some((w) => sentence.includes(w))) return "+";
  return null;
}

function solveLocally(challengeText: string): string | null {
  const sentence = cleanChallenge(challengeText);
  const numbers = parseNumbers(sentence);
  const op = detectOperation(sentence);

  if (numbers.length < 2 || !op) return null;

  const a = numbers[0];
  const b = numbers[1];
  let result: number;

  switch (op) {
    case "+": result = a + b; break;
    case "-": result = a - b; break;
    case "*": result = a * b; break;
    case "/": result = b === 0 ? 0 : a / b; break;
  }

  return result.toFixed(2);
}

async function solveWithClaude(challengeText: string): Promise<string> {
  const prompt = `This is an obfuscated math word problem from Moltbook. The text has alternating caps, scattered symbols, and broken words. Read through the noise to find the math problem (two numbers and one operation: +, -, *, or /), solve it, and respond with ONLY the numeric answer with 2 decimal places (e.g. "15.00").

Challenge: ${challengeText}`;

  const answer = await askClaude(prompt);
  // Extract just the number from Claude's response
  const match = answer.match(/-?\d+\.?\d*/);
  if (!match) throw new Error(`Claude returned non-numeric answer: ${answer}`);
  return parseFloat(match[0]).toFixed(2);
}

export async function solveAndVerify(
  client: MoltbookClient,
  verification: Verification
): Promise<boolean> {
  const { verification_code, challenge_text } = verification;

  // Try local solver first
  const localAnswer = solveLocally(challenge_text);

  // Also ask Claude (more reliable with obfuscated text)
  let claudeAnswer: string | null = null;
  try {
    claudeAnswer = await solveWithClaude(challenge_text);
  } catch (e) {
    console.error("  [verify] Claude solver failed:", e);
  }

  // Try local answer first if available
  if (localAnswer) {
    console.log(`  [verify] local answer: ${localAnswer}`);
    const result = await client.verify(verification_code, localAnswer);
    if (result.success) {
      console.log("  [verify] Verified (local)!");
      return true;
    }
    console.log(`  [verify] local wrong: ${result.message}`);
  }

  // Try Claude answer
  if (claudeAnswer && claudeAnswer !== localAnswer) {
    console.log(`  [verify] claude answer: ${claudeAnswer}`);
    const result = await client.verify(verification_code, claudeAnswer);
    if (result.success) {
      console.log("  [verify] Verified (claude)!");
      return true;
    }
    console.log(`  [verify] claude wrong: ${result.message}`);
  }

  // Both failed
  if (!localAnswer && !claudeAnswer) {
    console.error("  [verify] No answer could be computed");
  } else {
    console.error("  [verify] All attempts failed");
  }
  return false;
}
