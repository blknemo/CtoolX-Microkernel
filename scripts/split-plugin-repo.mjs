/**
 * 一键生成「插件库仓」目录（本地操作，不执行任何 git 命令）。
 *
 * 背景：当前内核仓同时包含 tools-builder/plugins/（插件源码）与 catalog/（目录产物），
 *       这是拆仓前的过渡形态。本脚本把这两部分连同 CI 配置复制到同级 CtoolX-Plugins/，
 *       供你在确认后分别推送到两个 GitHub 仓库。
 *
 * 安全设计：
 *   - 默认 --dry-run，只打印计划，不写任何文件；
 *   - 显式 --apply 才复制；默认不删除源目录，只有再加 --remove-source 才清理源；
 *   - 目标已存在且非空时直接拒绝，防止覆盖个人数据；
 *   - 绝不执行 git init / commit / push，所有远端操作由用户确认后手动完成。
 *
 * 用法：
 *   node scripts/split-plugin-repo.mjs                 # 预览
 *   node scripts/split-plugin-repo.mjs --apply         # 复制生成插件库仓（保留源）
 *   node scripts/split-plugin-repo.mjs --apply --remove-source  # 复制并清理源目录
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KERNEL_ROOT = path.resolve(__dirname, "..");
const TARGET = path.resolve(process.env.CTOOLX_PLUGINS_REPO || path.join(KERNEL_ROOT, "..", "CtoolX-Plugins"));
const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const REMOVE_SOURCE = APPLY && args.includes("--remove-source");

// 逐条记录计划，dry-run 时只输出，apply 时才真正执行
const plan = [];
const addCopy = (src, dst, label) => {
    if (!fs.existsSync(src)) throw new Error(`源路径不存在：${src}`);
    const st = fs.statSync(src);
    plan.push({ type: st.isDirectory() ? "dir" : "file", src, dst, label });
};

addCopy(path.join(KERNEL_ROOT, "tools-builder/plugins"), path.join(TARGET, "plugins"), "插件源码");
addCopy(path.join(KERNEL_ROOT, "catalog/catalog.json"), path.join(TARGET, "catalog/catalog.json"), "目录索引");
addCopy(path.join(KERNEL_ROOT, "catalog/plugins"), path.join(TARGET, "catalog/plugins"), "插件 HTML 产物");
addCopy(path.join(KERNEL_ROOT, "tools-builder/plugin-repo/README.md"), path.join(TARGET, "README.md"), "仓库说明");
addCopy(path.join(KERNEL_ROOT, "tools-builder/plugin-repo/CONTRIBUTING.md"), path.join(TARGET, "CONTRIBUTING.md"), "贡献指南");
addCopy(path.join(KERNEL_ROOT, "tools-builder/plugin-repo/CODEOWNERS"), path.join(TARGET, "CODEOWNERS"), "审阅者规则");
addCopy(
    path.join(KERNEL_ROOT, ".github/workflows/catalog-pages.yml"),
    path.join(TARGET, ".github/workflows/catalog-pages.yml"),
    "Pages 工作流",
);

console.log(APPLY ? "[APPLY]" : "[DRY-RUN]", "目标插件库仓：", TARGET);
for (const item of plan) {
    console.log(`  ${item.label}: ${path.relative(KERNEL_ROOT, item.src)} -> ${path.relative(TARGET, item.dst)}`);
}
if (REMOVE_SOURCE) {
    console.log("  [清理源] tools-builder/plugins/ 与 catalog/（仅在复制校验成功后）");
}

if (!APPLY) {
    console.log("\n预览完成，未写入任何文件。确认后加 --apply 执行。");
    process.exit(0);
}

if (fs.existsSync(TARGET) && fs.readdirSync(TARGET).length > 0) {
    throw new Error(`目标目录已存在且非空，拒绝覆盖：${TARGET}`);
}

const copyDir = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, entry.name);
        const d = path.join(dst, entry.name);
        if (entry.isDirectory()) copyDir(s, d);
        else fs.copyFileSync(s, d);
    }
};

for (const item of plan) {
    fs.mkdirSync(path.dirname(item.dst), { recursive: true });
    if (item.type === "dir") copyDir(item.src, item.dst);
    else fs.copyFileSync(item.src, item.dst);
}

// 写入插件库仓自身的 .gitignore：catalog/ 必须提交（它是 Pages 静态站点），只忽略开发缓存
fs.writeFileSync(path.join(TARGET, ".gitignore"), "node_modules\n.DS_Store\n*.log\n", "utf-8");

// 复制完成后做完整性校验，只有校验通过才允许清理源目录
const catalog = JSON.parse(fs.readFileSync(path.join(TARGET, "catalog/catalog.json"), "utf-8"));
const missing = catalog.plugins.filter((p) => !fs.existsSync(path.join(TARGET, "catalog", p.file)));
if (missing.length) throw new Error(`复制校验失败，缺失 ${missing.length} 个插件 HTML`);
console.log(`\n复制完成并校验通过：${catalog.plugins.length} 个插件`);

if (REMOVE_SOURCE) {
    fs.rmSync(path.join(KERNEL_ROOT, "tools-builder/plugins"), { recursive: true, force: true });
    fs.rmSync(path.join(KERNEL_ROOT, "catalog"), { recursive: true, force: true });
    console.log("已清理内核仓中的源插件目录与 catalog/");
}

console.log(`
后续步骤（脚本不执行任何 git 操作）：
  1. 在 GitHub 创建空仓库 blknemo/CtoolX-Plugins（不要勾选 README/LICENSE/gitignore）
  2. 在 ${TARGET} 执行 git init && git add . && git commit -m "init plugins catalog" && git push
  3. 仓库 Settings -> Pages -> Source 选 "GitHub Actions"
  4. 等待 catalog-pages.yml 完成，确认 https://blknemo.github.io/CtoolX-Plugins/catalog.json 可访问
`);
