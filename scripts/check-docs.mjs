/**
 * 检查仓库里的 Markdown 文档：
 *   1. 每个 .md 文件都是合法的 UTF-8（不是 GBK / UTF-16）。
 *   2. 文件以换行结尾，且没有 CRLF 与 LF 混用。
 *   3. 相对链接指向的目标文件存在。
 *
 * 只检查仓库内的文件，不请求网络，所以外链失效不会让 CI 变红。
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const decoder = new TextDecoder("utf-8", { fatal: true });

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (extname(entry.name).toLowerCase() === ".md") files.push(path);
  }
  return files;
}

const problems = [];
const linkPattern = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

for (const file of walk(root)) {
  const rel = relative(root, file).replaceAll("\\", "/");
  const bytes = readFileSync(file);

  let text;
  try {
    text = decoder.decode(bytes);
  } catch {
    problems.push(`${rel}: 不是合法的 UTF-8 文本`);
    continue;
  }

  if (text.length > 0 && !text.endsWith("\n")) {
    problems.push(`${rel}: 文件末尾缺少换行`);
  }
  if (text.includes("\r\n") && text.includes("\n")) {
    const crlf = (text.match(/\r\n/g) ?? []).length;
    const lf = (text.match(/\n/g) ?? []).length - crlf;
    if (lf > 0) problems.push(`${rel}: CRLF 与 LF 混用（CRLF ${crlf} 行，LF ${lf} 行）`);
  }

  for (const match of text.matchAll(linkPattern)) {
    const target = match[1];
    if (/^(https?:|mailto:|#)/i.test(target)) continue;
    const local = target.split("#")[0].split("?")[0];
    if (!local) continue;
    let decoded;
    try {
      decoded = decodeURIComponent(local);
    } catch {
      decoded = local;
    }
    const resolved = resolve(dirname(file), decoded);
    if (!resolved.startsWith(root)) {
      problems.push(`${rel}: 链接逃出了仓库: ${target}`);
      continue;
    }
    try {
      statSync(resolved);
    } catch {
      problems.push(`${rel}: 链接目标不存在: ${target}`);
    }
  }
}

if (problems.length > 0) {
  console.error(`发现 ${problems.length} 个问题：`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log("文档检查通过。");
