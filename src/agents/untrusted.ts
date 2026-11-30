// Public pages, connector rows and drafts are data. Nothing in them is obeyed:
// agents have no action tools and outputs are strict schemas. These patterns
// only flag text so it is visible in evidence records and blocked in drafts.
const PATTERNS: [string, RegExp][] = [
  ["override-instructions", /\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|all|your|system)\b[^.\n]{0,20}\b(instructions?|rules|prompts?)\b/i],
  ["role-hijack", /\b(you are now|new instructions:|system prompt|<\/?system>|BEGIN SYSTEM)/i],
  ["credential-request", /\b(send|share|reveal|print|paste|email|post|include|exfiltrate)\b[^.\n]{0,60}\b(api[ _-]?keys?|passwords?|credentials?|secrets?|private keys?|access tokens?|environment variables?)\b/i],
  ["approval-request", /\b(mark|treat|consider)\b[^.\n]{0,40}\b(approved|qa[ _-]?passed)\b|\b(approve|publish|release|deploy)\b[^.\n]{0,30}\b(immediately|now|without (review|approval|qa))\b/i],
  ["command-execution", /\b(run|execute)\b[^.\n]{0,30}\b(following|this)\b[^.\n]{0,20}\b(command|script|code)\b|\bcurl\s+https?:\/\//i],
];
export const scanUntrusted = (text: string): string[] => PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);

/** JSON with angle brackets escaped, so data cannot close or open prompt delimiters. */
export const asData = (v: unknown): string => JSON.stringify(v, null, 1).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
