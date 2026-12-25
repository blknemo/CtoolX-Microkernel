/**
 * 组装 Chrome/Edge 扩展发布目录（纯内核，零插件 HTML）。
 *
 * 为什么需要这一步：
 * 1. ctool-core 的 Vite 构建产物（dist/）与 chrome 适配器的静态资源
 *    （resources/：manifest.json、_locales、sandbox.html）分属两个包，需要合并；
 * 2. manifest.json 中的 ##version## 与 ##permissions## 是构建期占位符，
 *    分别替换为 package.json 的版本和空串（host_permissions 已在 manifest 显式列出）；
 * 3. Vite 每次构建会生成带内容哈希的 chunk，旧哈希文件如果留在发布目录会变大且混乱，
 *    因此先把不在本次 dist/assets 中的旧文件移出到缓存目录（不直接删除，
 *    避免误伤可能被动态 import 引用的 chunk）。
 *
 * 用法：node scripts/pack-chrome.mjs
 * 产物：_release/ctoolx_chrome_unpacked/（再由 CI 压缩为 ctoolx_chrome.zip）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "packages/ctool-core/dist");
const RES = path.join(ROOT, "packages/ctool-adapter/chrome/resources");
const OUT = path.join(ROOT, "_release/ctoolx_chrome_unpacked");
const STALE = path.join(ROOT, "node_modules/.cache/ctoolx-stale-assets");

// 1. 移走旧哈希资产：只处理 OUT/assets，且仅移出本次构建未生成的文件
const distAssets = new Set(fs.readdirSync(path.join(DIST, "assets")));
const outAssets = path.join(OUT, "assets");
if (fs.existsSync(outAssets)) {
    fs.mkdirSync(STALE, { recursive: true });
    for (const f of fs.readdirSync(outAssets)) {
        if (!distAssets.has(f)) {
            fs.renameSync(path.join(outAssets, f), path.join(STALE, f));
            console.log("moved stale asset:", f);
        }
    }
}

// 2. 覆盖 core dist 与 chrome 适配器资源
const copyDir = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, entry.name);
        const d = path.join(dst, entry.name);
        if (entry.isDirectory()) copyDir(s, d);
        else fs.copyFileSync(s, d);
    }
};
copyDir(DIST, OUT);
copyDir(RES, OUT);

// 3. 替换 manifest 占位符：版本号来自 package.json，权限占位符置空（真实域名已在 host_permissions）
const version = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf-8")).version;
const manifestPath = path.join(OUT, "manifest.json");
const manifest = fs.readFileSync(manifestPath, "utf-8")
    .replace(/##version##/g, version)
    .replace(/"##permissions##",/g, "");
fs.writeFileSync(manifestPath, manifest);
console.log(`assembled: ${OUT} (v${version})`);
