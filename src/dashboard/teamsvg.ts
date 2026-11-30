// The animated team picture shown at the top of the GitHub dashboard.
import type { DashboardData } from "./data.ts";

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TONE: Record<string, [string, string, string]> = { running: ["#127a4f", "#e3f4ec", "Running"], queued: ["#2456b5", "#e6eefc", "Queued"], attention: ["#b3362b", "#fbe9e7", "Needs attention"], idle: ["#68726c", "#eeede8", "Idle"] };

export function teamSvg(d: Pick<DashboardData, "agents">): string {
  const W = 280, H = 104, G = 14;
  const cards = d.agents.map((a, i) => {
    const x = G + (i % 3) * (W + G), y = G + Math.floor(i / 3) * (H + G);
    const [fg, bg, label] = TONE[a.state]!;
    return `<g transform="translate(${x} ${y})">
<rect width="${W}" height="${H}" rx="14" fill="#fff" stroke="${a.state === "running" ? fg : "#e3e0d8"}" stroke-width="${a.state === "running" ? 2 : 1}"/>
<circle cx="34" cy="36" r="16" fill="${bg}"/><circle cx="34" cy="36" r="6" fill="${fg}"${a.state === "running" ? ' class="pulse"' : ""}/>
${a.state === "running" ? `<circle cx="34" cy="36" r="21" fill="none" stroke="${fg}" stroke-width="2" stroke-dasharray="34 98" class="spin"/>` : ""}
<text x="64" y="32" font-size="14" font-weight="600" fill="#17201c">${xml(a.title)}</text>
<text x="64" y="50" font-size="12" fill="${fg}">${label}</text>
<text x="18" y="84" font-size="12" fill="#68726c">${a.completed} done · ${a.queued} queued${a.attention ? ` · ${a.attention} need attention` : ""}</text>
</g>`;
  });
  const width = G + 3 * (W + G), height = G + Math.ceil(d.agents.length / 3) * (H + G);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
<style>.pulse{animation:p 1.4s ease-in-out infinite;transform-origin:34px 36px}.spin{animation:s 1.1s linear infinite;transform-origin:34px 36px}@keyframes p{50%{transform:scale(1.6)}}@keyframes s{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.pulse,.spin{animation:none}}</style>
<rect width="${width}" height="${height}" rx="18" fill="#f6f5f1"/>
${cards.join("\n")}
</svg>
`;
}
