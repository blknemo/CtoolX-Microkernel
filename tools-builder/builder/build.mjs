/**
 * 目录驱动的官方插件构建器。
 *
 * 架构边界（微内核 L3：插件与插件在源码/构建期也彼此隔离）：
 *   - 本构建器只认「plugins/<id>/manifest.json + src/ + i18n/」这一协议，
 *     不认识任何具体插件 ID、工具名或分类名；
 *   - 每个插件目录自带全部业务源码与词条，跨工具依赖已复制到自身 src/，
 *     构建时 @/tools/ 与 /tools/ 均只指向当前插件目录，不会串到别的插件；
 *   - sdk/ 是插件共享的兼容运行时（$ctool 桥、组件注册、空路由表等），
 *     由 manifest.needs 声明需要哪些构建能力，而非构建器按插件名写死白名单。
 *
 * 产物：catalog/plugins/<id>.html（单文件自包含）+ catalog/catalog.json（含 SHA-256）。
 *
 * 双仓模式（内核仓 + 插件库仓分离）：
 *   内核仓提供 packages/ctool-core、tools-builder/sdk、builder、_template；
 *   插件库仓提供 plugins/<id>/ 与 catalog/。
 *   CI 中通过环境变量指定两个仓的 checkout 路径，构建器不依赖它们在同一目录树：
 *     CTOOLX_KERNEL_ROOT  —— 内核仓根目录
 *     CTOOLX_PLUGINS_ROOT —— 插件库仓根目录（未设置时自动发现同级 CtoolX-Plugins，再回退内核仓）
 *     CTOOLX_CATALOG_ROOT —— catalog 输出根目录（默认 = 插件库仓根目录）
 *
 * 用法：
 *   node tools-builder/builder/build.mjs                           # 全量构建 + 重写 catalog.json
 *   node tools-builder/builder/build.mjs --only=id1,id2            # 只构建指定插件，不动 catalog.json
 *   node tools-builder/builder/build.mjs --only=id1 --merge-catalog # 增量合并 catalog.json
 *   node tools-builder/builder/build.mjs --changed --merge-catalog  # 自动检测变更插件并增量合并
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { CATEGORY_ORDER, CATEGORY_TOOL_ORDER, DEFAULT_COMMON } from "./order.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tbRoot = path.resolve(__dirname, "..");
// 内核仓根：环境变量优先（双仓 CI），未设置时按 builder 自身位置推导（单仓本地开发）
const kernelRoot = path.resolve(process.env.CTOOLX_KERNEL_ROOT || path.resolve(tbRoot, ".."));
/**
 * 双仓本地自动发现：
 *   分仓后同级会出现 CtoolX-Plugins/（含 plugins/ 与 catalog/）。若维护者直接执行
 *   `node tools-builder/builder/build.mjs` 而未设 CTOOLX_PLUGINS_ROOT，传统回退会
 *   命中内核仓里的过渡副本，导致「本地改了、线上没变」或两份 catalog 静默漂移。
 *   这里在环境变量未指定时自动探测同级插件库仓，让默认命令与 CI 行为一致；
 *   若没有同级插件库仓（纯单仓开发/尚未拆仓），仍回退到内核仓，保持向后兼容。
 */
const autoPluginsRepo = (() => {
    if (process.env.CTOOLX_PLUGINS_ROOT) return null;
    const sibling = path.resolve(kernelRoot, "..", "CtoolX-Plugins");
    return fs.existsSync(path.join(sibling, "plugins")) && fs.existsSync(path.join(sibling, "catalog"))
        ? sibling : null;
})();
const pluginsRepoRoot = path.resolve(process.env.CTOOLX_PLUGINS_ROOT || autoPluginsRepo || kernelRoot);
const dualRepo = Boolean(process.env.CTOOLX_PLUGINS_ROOT || autoPluginsRepo);
// 单仓时插件源码在 tools-builder/plugins/，双仓时在插件库仓根 plugins/
const pluginsSrcDir = path.join(dualRepo ? pluginsRepoRoot : tbRoot, "plugins");
console.log(`[builder] 内核仓: ${kernelRoot}`);
console.log(`[builder] 插件库仓: ${pluginsRepoRoot}${autoPluginsRepo ? " (自动发现同级仓库)" : ""}`);
const coreRoot = path.join(kernelRoot, "packages/ctool-core");
const coreSrc = path.join(coreRoot, "src");
const sdkDir = path.join(tbRoot, "sdk");
const generatedDir = path.join(tbRoot, "generated");
const catalogDir = path.resolve(process.env.CTOOLX_CATALOG_ROOT || pluginsRepoRoot, "catalog");
const pluginsOutDir = path.join(catalogDir, "plugins");

const require = createRequire(import.meta.url);
// 构建依赖装在 ctool-core 包下（pnpm 严格隔离），从该包解析后以 file URL 动态导入
const loadFromCore = async (pkg, subpath = "") => {
    const resolved = require.resolve(`${pkg}${subpath}`, { paths: [coreRoot] });
    const mod = await import(pathToFileURL(resolved).href);
    return mod.default || mod;
};
const { build: viteBuild } = await loadFromCore("vite");
const vue = (await loadFromCore("@vitejs/plugin-vue")).default || (await loadFromCore("@vitejs/plugin-vue"));
const ReactivityTransform = await loadFromCore("@vue-macros/reactivity-transform", "/vite");
const { nodePolyfills } = await loadFromCore("vite-plugin-node-polyfills");
const JSON5 = require(require.resolve("json5", { paths: [path.join(kernelRoot, "packages/ctool-config")] }));

// 让插件源码沿用 ctool-core 的 node_modules（pnpm 严格隔离下依赖只装在内核包）
const ensureCoreNodeModulesLink = () => {
    const target = path.join(coreRoot, "node_modules");
    const link = path.join(tbRoot, "node_modules");
    if (!fs.existsSync(target) || fs.existsSync(link)) return;
    try {
        fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
    } catch (e) {
        console.warn("[builder] 无法创建 node_modules 链接，请手动建立:", e.message);
    }
};
ensureCoreNodeModulesLink();

const readJson5 = (file) => (fs.existsSync(file) ? JSON5.parse(fs.readFileSync(file, "utf-8")) : {});

/**
 * 命令行参数解析：
 *   --only=a,b       只构建列出的插件 ID（本地调试）
 *   --changed        自动检测 git 变更的插件目录（CI 增量构建）
 *   --merge-catalog  将本次构建结果增量合并进现有 catalog.json，而不是全量重写
 *   --prune          合并时移除源码已不存在的旧 catalog 条目与 HTML
 *
 * 设计原因：74 个插件全量构建可能触发 Node OOM，且多人协作时 PR 不应重写
 * 其他维护者插件的 HTML/SHA-256。CI 只需要构建变更的 ID，然后增量合并目录。
 */
const args = process.argv.slice(2);
const hasFlag = (flag) => args.includes(flag);
const onlyArg = args.find((arg) => arg.startsWith("--only="));
const explicitOnly = onlyArg
    ? new Set(onlyArg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean))
    : null;
const wantChanged = hasFlag("--changed");
const mergeCatalog = hasFlag("--merge-catalog");
const prune = hasFlag("--prune");

/**
 * 通过 git 找出变更的插件 ID。
 * 优先读取 CTOOLX_CHANGED_IDS（CI 用 git diff 显式计算后传入，避免 checkout 路径差异）；
 * 否则在插件库仓根尝试 git diff HEAD~1 + git status，从 plugins/<id>/ 中取第一段。
 */
const detectChangedIds = () => {
    if (process.env.CTOOLX_CHANGED_IDS) {
        return new Set(process.env.CTOOLX_CHANGED_IDS.split(",").map((s) => s.trim()).filter(Boolean));
    }
    const ids = new Set();
    const collect = (output) => {
        for (const line of String(output || "").split(/\r?\n/)) {
            const m = line.match(/(?:^|\s)plugins\/([^/\\]+)\//);
            if (m) ids.add(m[1]);
        }
    };
    try {
        collect(execFileSync("git", ["diff", "--name-only", "HEAD~1", "--", "plugins/"], {
            cwd: pluginsRepoRoot, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"],
        }));
    } catch {
        // 首次提交或浅克隆可能没有 HEAD~1，退化为工作区状态检测
    }
    try {
        collect(execFileSync("git", ["status", "--porcelain", "--", "plugins/"], {
            cwd: pluginsRepoRoot, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"],
        }));
    } catch {
        // 非 git 目录直接忽略，由上层给出明确报错
    }
    return ids;
};

const changedIds = wantChanged ? detectChangedIds() : null;
const only = explicitOnly || changedIds;
if (wantChanged && (!only || !only.size)) {
    throw new Error("--changed 未检测到变更插件；可改用 --only=<id> 或设置 CTOOLX_CHANGED_IDS");
}

/** 发现全部插件：每个 plugins/<id>/manifest.json 即一个独立插件 */
const discoverPlugins = () => {
    if (!fs.existsSync(pluginsSrcDir)) return [];
    return fs.readdirSync(pluginsSrcDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => path.join(pluginsSrcDir, d.name, "manifest.json"))
        .filter((f) => fs.existsSync(f))
        .map((f) => ({ dir: path.dirname(f), manifest: JSON.parse(fs.readFileSync(f, "utf-8")) }))
        .sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
};

/** 组装公共 UI 词条 + 本插件私有词条（只读内核公共文案与当前插件目录） */
const buildLocaleDict = (pluginDir) => {
    const dict = { zh_CN: {}, en: {} };
    for (const code of ["zh_CN", "en"]) {
        for (const [file, prefix] of [["main", "main_"], ["component", "component_"]]) {
            const data = readJson5(path.join(coreSrc, "i18n/locales", code, `${file}.i18n.json5`));
            for (const [key, value] of Object.entries(data)) dict[code][`${prefix}${key}`] = value;
        }
        const own = path.join(pluginDir, "i18n", `${code}.json`);
        if (fs.existsSync(own)) Object.assign(dict[code], JSON.parse(fs.readFileSync(own, "utf-8")));
    }
    return dict;
};

/** 把 Vite 产物中的 JS/CSS 内联进单个 HTML（零外链，sandbox 可直接执行） */
const inlineSingleHtmlPlugin = (pluginId, dict) => ({
    name: "ctoolx-inline-plugin-html",
    // 必须在 Vite 的 vite:css-post 之后执行，否则 CSS asset 尚未生成，
    // 提前删掉 entry chunk 会导致样式表彻底丢失（表现为图标巨大、布局全无）。
    enforce: "post",
    generateBundle(_options, bundle) {
        if (process.env.CTOOL_DEBUG_BUNDLE) {
            console.log("[bundle]", pluginId, Object.entries(bundle).map(([k, v]) => `${k}:${v.type}:${v.fileName}`).join(", "));
        }
        const css = [];
        const scripts = [];
        for (const [fileName, item] of Object.entries(bundle)) {
            if (item.type === "asset" && fileName.endsWith(".css")) {
                css.push(typeof item.source === "string" ? item.source : Buffer.from(item.source).toString("utf-8"));
                delete bundle[fileName];
            } else if (item.type === "chunk" && item.isEntry) {
                if (process.env.CTOOL_DEBUG_SIZE) {
                    const mods = Object.entries(item.modules || {})
                        .map(([id, m]) => ({ id: id.replace(/^.*node_modules[\\/]/, "~"), size: m.renderedLength || 0 }))
                        .sort((a, b) => b.size - a.size)
                        .slice(0, 20);
                    console.log("[size]", mods.map(m => `${(m.size / 1024).toFixed(0)}KB ${m.id}`).join("\n  "));
                }
                scripts.push(item.code);
                delete bundle[fileName];
            } else {
                delete bundle[fileName];
            }
        }
        const html = [
            "<!DOCTYPE html>",
            '<html lang="zh-CN">',
            "<head>",
            '<meta charset="UTF-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
            `<meta name="ctool-plugin-id" content="${pluginId}">`,
            `<title>${pluginId}</title>`,
            `<style>${css.join("\n")}</style>`,
            "</head>",
            "<body>",
            '<div id="app"></div>',
            // 在插件脚本前注入本插件语言字典，供 compat.ts 在模块加载阶段初始化 $t 全局垫片
            `<script>window.__CTOOLX_LOCALE__=${JSON.stringify(dict).replace(/</g, "\\u003c")};\n${scripts.join("\n")}</script>`,
            "</body>",
            "</html>",
            "",
        ].join("\n");
        this.emitFile({ type: "asset", fileName: `${pluginId}.html`, source: html });
    },
});

/** 为单个插件生成临时入口与裁剪语言包 */
const prepareEntry = (pluginDir, manifest, dict) => {
    fs.mkdirSync(path.join(generatedDir, "entries"), { recursive: true });
    fs.mkdirSync(path.join(generatedDir, "locales"), { recursive: true });
    const localeFile = path.join(generatedDir, "locales", `${manifest.id}.json`);
    fs.writeFileSync(localeFile, JSON.stringify(dict), "utf-8");

    const meta = {
        id: manifest.id,
        tool: manifest.tool,
        feature: manifest.feature,
        directory: manifest.directory,
        nameZh: manifest.nameZh,
        nameEn: manifest.nameEn,
        categories: manifest.categories || [manifest.category],
    };
    const entryFile = path.join(generatedDir, "entries", `${manifest.id}.ts`);
    const source = [
        "// 由 builder/build.mjs 自动生成：单个插件目录 → 独立插件入口",
        'import { mountTool } from "../../sdk/compat";',
        `import Component from "${manifest.component}";`,
        `import locales from "../locales/${manifest.id}.json";`,
        `mountTool(Component, ${JSON.stringify(meta)}, locales);`,
        "",
    ].join("\n");
    fs.writeFileSync(entryFile, source, "utf-8");
    return entryFile;
};

/** 构建单个插件 HTML；所有特殊能力均来自 manifest.needs */
const buildOne = ({ dir, manifest }) => {
    const needs = manifest.needs || {};
    const polyfills = Array.isArray(needs.polyfills) ? needs.polyfills : ["buffer", "process"];
    const dict = buildLocaleDict(dir);
    const entryFile = prepareEntry(dir, manifest, dict);
    return viteBuild({
        configFile: false,
        root: coreSrc,
        base: "./",
        logLevel: "error",
        plugins: [
            vue(),
            ReactivityTransform(),
            nodePolyfills({ include: polyfills }),
            // 双仓兜底：插件源码可能 checkout 在内核仓目录树之外，向上遍历找不到
            // ctool-core/node_modules。这里只对「插件目录内发起的裸包 import」做解析，
            // 让 Vite 内置 alias（vue/pinia/@/tools 等）优先生效，避免覆盖隔离规则。
            {
                name: "ctoolx-resolve-core-deps",
                resolveId(source, importer) {
                    if (!/^[a-zA-Z@]/.test(source)) return null; // 相对/绝对/虚拟模块不处理
                    const normImporter = String(importer || "").replace(/\\/g, "/");
                    const normPluginsRoot = pluginsSrcDir.replace(/\\/g, "/");
                    if (normImporter && !normImporter.includes(normPluginsRoot)) return null;
                    try {
                        // 必须把 Windows 反斜杠统一成正斜杠：Vite 用模块 id 字符串去重，
                        // 若同一份 lodash 同时以 "lodash/lodash.js" 与 "lodash\lodash.js"
                        // 两种 id 进入 bundle，会被重复打包（实测多出约 73KB 压缩体积），
                        // 导致本地双仓构建产物与 CI（Linux 正斜杠）的 SHA-256 不一致。
                        return require.resolve(source, { paths: [coreRoot] }).replace(/\\/g, "/");
                    } catch {
                        // ESM-only 包没有 CommonJS 入口时，按内核包的 package.json 位置解析。
                        // import.meta.resolve 返回的是 file:// URL，必须转成文件系统路径再交给 Vite，
                        // 否则 Vite 会把它当相对路径拼在 root 后面（表现为 file:\D:\... 的 ENOENT）。
                        try {
                            const url = import.meta.resolve(source, pathToFileURL(path.join(coreRoot, "package.json")).href);
                            return fileURLToPath(url).replace(/\\/g, "/");
                        } catch {
                            return null;
                        }
                    }
                },
            },
            inlineSingleHtmlPlugin(manifest.id, dict),
        ],
            resolve: {
                alias: [
                    // axios 必须走浏览器构建：下方 ctoolx-resolve-core-deps 的 require.resolve
                    // 会命中 axios 的 Node CJS 入口，把 follow-redirects / http.ClientRequest
                    // 打进插件包；沙箱顶层执行 `P_.prototype.destroy` 时直接抛
                    // "Cannot read properties of undefined (reading 'prototype')"，
                    // 导致 code-run / ip-ip 等引入 axios 的插件白屏。
                    // 浏览器版保留 AxiosError 与适配器接口，compat-proxy 的语义不变。
                    {
                        find: /^axios$/,
                        replacement: path.join(
                            path.dirname(require.resolve("axios/package.json", {paths: [coreRoot]})),
                            "dist/browser/axios.cjs",
                        ).replace(/\\/g, "/"),
                    },
                    // 精确匹配优先：平台运行时与重型公共依赖替换为 sdk 兼容层
                    { find: /^@\/helper\/platform$/, replacement: path.join(sdkDir, "compat-platform.ts") },
                { find: /^@\/helper\/proxy$/, replacement: path.join(sdkDir, "compat-proxy.ts") },
                { find: /^@\/helper\/code$/, replacement: path.join(sdkDir, "compat-code.ts") },
                { find: /^@\/buildDataTemp$/, replacement: path.join(sdkDir, "compat-buildData.ts") },
                { find: /^text-decoding$/, replacement: path.join(sdkDir, "compat-text-decoding.ts") },
                // 按 manifest.needs.serialize 选择普通/序列化组件注册表；
                // 匹配 import 说明符而不是解析后的路径，避免误伤 compat-register-serialize.ts 内部的 ./compat-register
                {
                    find: /^@\/compat-register$/,
                    replacement: path.join(sdkDir, needs.serialize ? "compat-register-serialize.ts" : "compat-register.ts"),
                },
                // 仅当插件未声明 formatter 能力时，用恒等替代避免把格式化引擎打进每个插件
                ...(needs.formatter ? [] : [{
                    find: /^@\/tools\/code\/formatter$/,
                    replacement: path.join(sdkDir, "compat-formatter.ts"),
                }]),
                // 关键隔离：/tools/ 与 @/tools/ 只解析到「当前插件目录」的 src/，不会串到其他插件
                { find: /^\/tools\//, replacement: `${path.join(dir, "src")}/` },
                { find: /^@\/tools\//, replacement: `${path.join(dir, "src")}/` },
                // 插件共享的编辑器、序列化组件与工具图片归属 sdk/
                { find: /^@\/components\/editor\//, replacement: `${path.join(sdkDir, "editor-src")}/` },
                { find: /^@\/components\/serialize$/, replacement: path.join(sdkDir, "serialize-src/index.ts") },
                { find: /^@\/components\/serialize\//, replacement: `${path.join(sdkDir, "serialize-src")}/` },
                { find: /^@\/statics\/tools\//, replacement: `${path.join(sdkDir, "statics/tools")}/` },
                ...["vue", "vue-router", "pinia", "pinia-plugin-persistedstate"].map((pkg) => ({
                    find: new RegExp(`^${pkg}$`),
                    replacement: require.resolve(pkg, { paths: [coreRoot] }),
                })),
                { find: "@", replacement: coreSrc },
            ],
        },
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        build: {
            outDir: pluginsOutDir,
            emptyOutDir: false,
            minify: "esbuild",
            cssCodeSplit: false,
            // 单文件插件不允许任何外链资源：把工具配图等静态资源全部内联为 data URL
            assetsInlineLimit: 1024 * 1024,
            target: "es2020",
            sourcemap: false,
            rollupOptions: {
                input: entryFile,
                output: {
                    format: "iife",
                    name: `CtoolPlugin_${manifest.id.replace(/[^a-zA-Z0-9_]/g, "_")}`,
                    inlineDynamicImports: true,
                },
            },
        },
    }).then(() => {
        const htmlFile = path.join(pluginsOutDir, `${manifest.id}.html`);
        const html = fs.readFileSync(htmlFile, "utf-8");
        return {
            htmlFile,
            sha256: crypto.createHash("sha256").update(html, "utf-8").digest("hex"),
            size: Buffer.byteLength(html, "utf-8"),
        };
    });
};

const start = Date.now();
fs.mkdirSync(pluginsOutDir, { recursive: true });
const all = discoverPlugins();
if (!all.length) throw new Error("plugins/ 下没有发现任何 manifest.json");
const targets = only ? all.filter(({ manifest }) => only.has(manifest.id)) : all;
if (!targets.length) throw new Error(`没有匹配的插件：${onlyArg || ""}`);

/** 从「组名 · 功能名」中提取组名；无分隔符时返回空串，由内核回退到完整名称 */
const groupNameOf = (name) => {
    const parts = String(name || "").split(/\s*·\s*/);
    return parts.length > 1 ? parts[0].trim() : "";
};

const entries = [];
const categoryNames = new Map();
let failed = 0;
for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    const m = item.manifest;
    try {
        const result = await buildOne(item);
        entries.push({
            id: m.id,
            tool: m.tool,
            feature: m.feature,
            // 菜单分组元数据：内核按 tool 聚合、按 order 排页签，不写死任何工具名
            toolName: m.toolName || groupNameOf(m.nameZh) || undefined,
            toolNameEn: m.toolNameEn || groupNameOf(m.nameEn) || undefined,
            order: typeof m.order === "number" ? m.order : undefined,
            name: m.nameZh,
            nameEn: m.nameEn,
            description: m.description,
            category: m.category,
            categories: m.categories || [m.category],
            keywords: m.keywords || [],
            search: m.search || [],
            version: m.version || "1.0.0",
            source: m.source || "ctool",
            file: `plugins/${m.id}.html`,
            sha256: result.sha256,
            size: result.size,
        });
        if (m.categoryName && !categoryNames.has(m.category)) {
            categoryNames.set(m.category, { id: m.category, nameZh: m.categoryName.zh, nameEn: m.categoryName.en });
        }
        console.log(`[${i + 1}/${targets.length}] OK ${m.id} (${(result.size / 1024).toFixed(0)} KB)`);
    } catch (e) {
        failed++;
        console.error(`[${i + 1}/${targets.length}] FAIL ${m.id}: ${e.message}`);
    }
}

const catalogFile = path.join(catalogDir, "catalog.json");
/** 分类显示名按 order.mjs 的 CATEGORY_ORDER 排序，未知分类排在末尾 */
const sortCategories = (map) => Array.from(map.values()).sort((a, b) => {
    const ai = CATEGORY_ORDER.indexOf(a.id);
    const bi = CATEGORY_ORDER.indexOf(b.id);
    return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
});

/**
 * 目录写入策略：
 *   - 全量构建（!only）：从空目录重建，分类显示名从本次插件 manifest 聚合；
 *   - --merge-catalog（增量）：读取现有 catalog.json，保留未参与本次构建的条目，
 *     仅按 ID 覆盖本次成功构建的条目；构建失败的插件不会覆盖旧版本，避免半成品上架；
 *   - --prune：删除源码已不存在的旧条目和对应 HTML，保持目录与源码树一致。
 *
 * 按 ID 排序输出可让 PR diff 稳定，不会因构建顺序抖动产生无意义变更。
 */
if (!only || mergeCatalog) {
    let basePlugins = [];
    const allCategories = new Map(categoryNames);

    if (only && mergeCatalog && fs.existsSync(catalogFile)) {
        const prev = JSON.parse(fs.readFileSync(catalogFile, "utf-8"));
        if (prev.format !== "ctoolx-plugin-catalog" || !Array.isArray(prev.plugins)) {
            throw new Error("现有 catalog.json 格式无效，无法增量合并");
        }
        basePlugins = prev.plugins;
        for (const c of prev.categories || []) {
            if (!allCategories.has(c.id)) allCategories.set(c.id, c);
        }
    }

    const byId = new Map(basePlugins.map((p) => [p.id, p]));
    for (const e of entries) byId.set(e.id, e);

    if (prune) {
        const diskIds = new Set(all.map(({ manifest }) => manifest.id));
        for (const id of [...byId.keys()]) {
            if (!diskIds.has(id)) {
                byId.delete(id);
                const html = path.join(pluginsOutDir, `${id}.html`);
                if (fs.existsSync(html)) fs.unlinkSync(html);
                console.log(`[prune] 移除已删除插件 ${id}`);
            }
        }
    }

    const catalog = {
        format: "ctoolx-plugin-catalog",
        version: 1,
        generatedAt: new Date().toISOString(),
        source: "github.com/baiy/Ctool",
        categories: sortCategories(allCategories),
        // 菜单布局元数据：内核不写死任何顺序，由插件库下发后按已安装工具动态渲染
        categoryOrder: CATEGORY_ORDER,
        categoryToolOrder: CATEGORY_TOOL_ORDER,
        common: DEFAULT_COMMON,
        plugins: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)),
    };
    fs.writeFileSync(catalogFile, JSON.stringify(catalog, null, 2) + "\n", "utf-8");
    console.log(`[catalog] ${only ? "增量合并" : "全量写入"} ${catalog.plugins.length} 个插件（本次构建 ${entries.length}），耗时 ${((Date.now() - start) / 1000).toFixed(1)}s，失败 ${failed}`);
} else {
    console.log(`[only] 完成 ${entries.length} 个插件，耗时 ${((Date.now() - start) / 1000).toFixed(1)}s，失败 ${failed}（未修改 catalog.json）`);
}
// 任一插件构建失败即返回非零，CI 会阻止合并与部署，避免把损坏产物推到线上
if (failed) process.exitCode = 1;
