// Repository guard: `npm run security-check` (also the last step of `npm test`).
// Fails when a tracked file contains a personal email, a non-public Supabase key or a private key.
// Matches are printed masked, so the log itself does not republish them.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

// Third-party sources keep their authors' contacts (licenses, the original game's docs).
const SKIP_PATHS = [/^data\/the-tale\//, /^LICENSE/, /^NOTICE\.md$/, /^package-lock\.json$/];
const ALLOWED_EMAIL = [/^noreply@/i, /^[^@]+@users\.noreply\.github\.com$/i, /@example\.(com|org|net)$/i, /@anthropic\.com$/i];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const OTHER = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, "private key"],
  [/sb_secret_[A-Za-z0-9_-]{20,}/g, "Supabase secret key"],
  [/sk-ant-[A-Za-z0-9_-]{20,}/g, "Anthropic API key"],
  [/gh[pousr]_[A-Za-z0-9]{30,}/g, "GitHub token"],
];

const mask = (s) => (s.length <= 6 ? "***" : `${s.slice(0, 3)}…${s.slice(-3)}`);
const jwtRole = (token) => {
  try { return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).role ?? "?"; } catch { return "?"; }
};

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
const problems = [];
for (const file of files) {
  if (SKIP_PATHS.some((re) => re.test(file))) continue;
  let text;
  try { if (statSync(file).size > 5_000_000) continue; text = readFileSync(file, "utf8"); } catch { continue; }
  if (text.includes("\u0000")) continue; // binary
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    for (const m of line.matchAll(EMAIL)) {
      const email = m[0];
      if (/\.(png|jpe?g|webp|svg|css|js|ts)$/i.test(email)) continue; // asset names like icon@2x.png
      if (!ALLOWED_EMAIL.some((re) => re.test(email))) problems.push(`${at}: email ${mask(email.split("@")[0])}@${email.split("@")[1]}`);
    }
    for (const m of line.matchAll(JWT)) {
      const role = jwtRole(m[0]);
      if (role !== "anon") problems.push(`${at}: Supabase key with role «${role}» (only anon keys may be public)`);
    }
    for (const [re, what] of OTHER) for (const m of line.matchAll(re)) problems.push(`${at}: ${what} ${mask(m[0])}`);
  });
}

if (problems.length) {
  console.error(`security-check: ${problems.length} problem(s)\n` + problems.map((p) => `  ✗ ${p}`).join("\n"));
  console.error("Remove the value, put it into environment variables, and rotate it if it was ever pushed (docs/SECURITY.md).");
  process.exit(1);
}
console.log(`security-check: ${files.length} tracked files, no personal emails or secret keys`);
