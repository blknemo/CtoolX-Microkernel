/**
 * 修复 vue-tsc 在 pnpm 严格布局 + 共享包位于 node_modules 场景下的全局类型解析。
 *
 * 背景（vue-tsc 2.1.x / @vue/language-core）：
 *   1. vue-tsc 启动时会在「能找到 node_modules/vue 的项目目录」下写出
 *      node_modules/.vue-global-types/vue_3.5_false.d.ts；
 *   2. 它给每个 .vue 生成的虚拟 TS 会注入
 *      `/// <reference types=".vue-global-types/vue_3.5_false.d.ts" />`；
 *   3. 类型引用按 node_modules 向上查找。@ctoolx/ui 作为依赖装在
 *      node_modules/.pnpm/@ctoolx+ui@.../node_modules/@ctoolx/ui，它的 .vue 向上查
 *      node_modules/.vue-global-types 时不会经过 packages/host/node_modules，
 *      于是报 TS2688 找不到该类型文件。
 *
 * 处理：在 workspace 根的 node_modules 下建一个指向 host 生成目录的链接，
 * 让 .pnpm 深链中的 .vue 沿祖先目录向上查找时，在根 node_modules 这一层命中。
 * 这样本地与 CI（全新安装）行为一致，不需要把任何生成物提交进仓库。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const hostDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hostTypesDir = path.join(hostDir, "node_modules", ".vue-global-types");
const workspaceRoot = path.resolve(hostDir, "..", "..");
const rootNM = path.join(workspaceRoot, "node_modules");
const linkPath = path.join(rootNM, ".vue-global-types");

try {
    // vue-tsc 启动后会往 hostTypesDir 写文件；先确保目录存在，
    // 这样即使首次运行（文件尚未生成），链接也不至于悬空。
    fs.mkdirSync(hostTypesDir, { recursive: true });
    fs.mkdirSync(rootNM, { recursive: true });

    let exists = false;
    try {
        fs.lstatSync(linkPath);
        exists = true;
    } catch {
        exists = false;
    }
    if (!exists) {
        fs.symlinkSync(hostTypesDir, linkPath, process.platform === "win32" ? "junction" : "dir");
        console.log("[vue-global-types] linked:", linkPath, "->", hostTypesDir);
    }
} catch (e) {
    // 链接失败不直接中断：打印提示，让 vue-tsc 的报错自行暴露真实原因
    console.warn("[vue-global-types] link failed:", e.message);
}
