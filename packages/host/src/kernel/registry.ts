/**
 * 真微内核 · 插件注册表（内核唯一的插件状态源）
 *
 * 主链路（单向）：
 *   marketplace.installFromCatalog() / 面板手写插件 / 导入插件包
 *        ↓ installCustomPlugin() 校验并落盘 chrome.storage.local
 *   customRecords (ref, 响应式) → applyAll()
 *        ↓ ctool-config.registerRuntimeTool + i18n.LOCALE_DETAIL
 *   Tools 列表 / Header 分类 / Search 搜索 / operate 最近使用 / Content 路由守卫
 *
 * 为什么禁用插件采用「从注册表移除」而不是「运行时隐藏」：
 *   Ctool 的 operate.access / Search / Header 都直接查 ctool-config 的全局容器，
 *   把禁用插件从容器注销，可以复用全部既有校验逻辑，无需在每个 UI 组件里散落 enabled 判断。
 *
 * 为什么版本用 ref 而不是 reactive 数组：
 *   ctool-config 的 tools/categories 是普通数组（非 Vue 响应式），UI 组件需要显式订阅一个
 *   响应式的 version 才会重新计算列表。用单调递增的数字比整体替换数组引用更轻量、也更可靠。
 *
 * 与上游 Ctool 的 4 个接缝：
 *   1. ctool-config/src/index.ts：开放 registerRuntimeTool / unregisterRuntimeTool（运行时写入口）
 *   2. src/tool.ts：挂载前调用 registry.initialize(router)（启动入口）
 *   3. 本文件 applyAll()：把插件写入 config 容器 + 注入 i18n（唯一的接缝）
 *   4. PluginHost.vue + bridge.ts + pluginClient.ts：插件隔离执行与宿主能力桥（运行容器）
 */
import {computed, ref, shallowRef} from "vue";
import type {Router} from "vue-router";
import {categories, registerRuntimeTool, unregisterRuntimeTool, toolExists} from "@ctoolx/ui/config";
import {LOCALE_DETAIL} from "@ctoolx/ui/i18n";
import PluginHost from "./PluginHost.vue";
import event from "@ctoolx/ui/event";
import {pluginStoragePrefix} from "./bridge";
import {getCatalogUrl, resolvePluginUrl} from "./catalogUrl";
// 跨端契约来自契约层 @ctoolx/plugin-api；本文件只保留内核内部运行态类型 PluginRecord
import {
    SUPPORTED_PLUGIN_API_VERSIONS,
    isSupportedPluginApiVersion,
    resolveManifestApiVersion,
    type PluginManifest,
    type PluginSource,
} from "@ctoolx/plugin-api";
import type {PluginRecord} from "./types";

/** 旧版单键全量持久化键（仅用于迁移旧数据，不再写入） */
const STORAGE_KEY = "ctool_microkernel_plugins";
/** 插件索引键：只存 ID 列表，不含 HTML 源码 */
const INDEX_KEY = "ctool_microkernel_plugin_index";
/** 每个插件独立存储键前缀：避免全量数组随安装量膨胀触发单键配额上限 */
const PLUGIN_KEY_PREFIX = "ctool_microkernel_plugin_";
/** 目录下发的菜单布局元数据（分类顺序 / 工具顺序 / 默认常用），与插件一样落盘，断网也能保持顺序 */
const LAYOUT_KEY = "ctoolx_catalog_layout";
/** 目录默认常用清单的纯数据镜像：store/setting 只读此键，避免 store 反向依赖 kernel/registry */
const CATALOG_COMMON_KEY = "ctoolx_catalog_common";
/** 动态路由名与路径：与 registerRuntimeTool 中 parentDirectory="plugin" 生成的路径一致
 *  :pluginId 实际是工具组名（manifest.tool），:feature 是组内功能名（多页签时必填） */
const HOST_ROUTE_NAME = "ctool-plugin-host";
const HOST_ROUTE_PATH = "/tool/plugin/:pluginId/:feature?";
/**
 * 插件 ID 规范：允许大小写字母开头，与公共插件库中的原版 Ctool ID 保持一致
 * （如 arm-armToHex、qrCode-generate、zhNumber-zhNumber 共 18 个含大写字母）。
 */
const VALID_ID = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
/** 默认分类名，避免与 Ctool 内置分类冲突 */
const DEFAULT_CATEGORY = "plugin";

/**
 * 把外部来源（公共目录 / 导入包 / 旧版持久化数据 / 手写 manifest）的 keywords、search
 * 统一规范为字符串数组。任意非数组值（字符串、数字、对象、null）都不会再让 UI 的
 * 展开运算符抛出 "... is not iterable"。
 */
export const asStringArray = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value === "string") return value.split(/[,，]/).map(item => item.trim()).filter(Boolean);
    return [];
};

/** 内核自身 UI 文案（中英文），运行时注入 LOCALE_DETAIL，避免改动构建期语言包校验 */
export const KERNEL_LOCALES: Record<string, {zh_CN: string; en: string}> = {
    main_category_common: {zh_CN: "常用", en: "Common"},
    // 常用工具面板与工具列表（原版内核文案，裁剪语言包后由运行时补回）
    main_common_tool: {zh_CN: "常用工具", en: "Common Tool"},
    main_unselected_tool: {zh_CN: "未选择工具", en: "Unselected Tool"},
    main_common_drag: {zh_CN: "拖动相应工具按钮进行操作", en: "Drag The Corresponding Tool Button To Operate"},
    main_ui_reset: {zh_CN: "重置", en: "Reset"},
    main_recently_use: {zh_CN: "最近使用", en: "Recently Used"},
    main_ui_plugin_manager: {zh_CN: "插件管理", en: "Plugin Manager"},
    main_ui_plugin_add: {zh_CN: "新增插件", en: "Add Plugin"},
    main_ui_plugin_edit: {zh_CN: "编辑插件", en: "Edit Plugin"},
    main_ui_plugin_enable: {zh_CN: "启用", en: "Enable"},
    main_ui_plugin_disable: {zh_CN: "禁用", en: "Disable"},
    main_ui_plugin_custom: {zh_CN: "自定义", en: "Custom"},
    main_ui_plugin_template: {zh_CN: "插入模板", en: "Insert Template"},
    main_ui_plugin_import: {zh_CN: "导入插件包", en: "Import Bundle"},
    main_ui_plugin_import_paste: {zh_CN: "粘贴 JSON", en: "Paste JSON"},
    main_ui_plugin_import_file: {zh_CN: "选择 .json 文件", en: "Choose .json File"},
    main_ui_plugin_import_from_text: {zh_CN: "从文本导入", en: "Import from Text"},
    main_ui_plugin_import_hint: {
        zh_CN: "导入「导出插件包」保存的 ctool-plugins.json，或把其 JSON 内容粘贴到下方",
        en: "Select ctool-plugins.json saved by Export Bundle, or paste its JSON content below",
    },
    main_ui_plugin_export: {zh_CN: "导出我的插件", en: "Export My Plugins"},
    main_ui_plugin_export_empty: {
        zh_CN: "还没有安装任何插件：先到「插件库」按需安装，或点「插入模板」自己写一个",
        en: "No plugins installed yet. Install from the Plugin Library or click Insert Template to write your own",
    },
    main_ui_plugin_help: {zh_CN: "使用说明", en: "Help"},
    main_ui_plugin_help_intro: {
        zh_CN: "CtoolX 微内核版内核与插件完全分离：扩展包不含任何工具代码或插件文件，全部 74 个工具作为独立单文件 HTML 放在公共插件库。先在上方填入托管的 catalog.json 地址，再按需点「安装」下载并校验 SHA-256，之后才会出现在分类与搜索中。所有插件在独立 iframe 沙箱运行，只通过 window.$ctool 使用宿主能力。",
        en: "CtoolX Microkernel completely separates kernel from plugins: the extension contains zero tool code or plugin files. All 74 tools are standalone single-file HTML in a public catalog. Enter a hosted catalog.json URL above, then install only what you need (SHA-256 verified). Every plugin runs in its own sandboxed iframe with only the window.$ctool bridge.",
    },
    main_ui_plugin_help_create: {
        zh_CN: "新建插件：点「插入模板」拿到可直接运行的示例，再改成自己的单文件 HTML（内联 <style> 与 <script>；外链 JS/CSS 沙箱不会加载）。保存后点「运行」即可预览。",
        en: "Create: click Insert Template for a working single-file HTML starter (inline <style> and <script> only; external JS/CSS is not loaded in the sandbox). Save, then click Run to preview.",
    },
    main_ui_plugin_help_api: {
        zh_CN: "插件可用 window.$ctool 调宿主能力：copy(text) 复制、paste() 读剪贴板、notify(msg, level) 提示、storage.get/getAll/set/remove(key) 插件私有存储、openUrl(url) 打开链接、getTheme() 取主题、getLocale() 取语言。",
        en: "Host APIs via window.$ctool: copy(text), paste(), notify(msg, level), storage.get/getAll/set/remove(key) (per-plugin private storage), openUrl(url), getTheme(), getLocale().",
    },
    main_ui_plugin_help_bundle: {
        zh_CN: "备份/分享：点「导出我的插件」会下载 ctool-plugins.json（含所有已安装的插件与完整 HTML 源码，公共库安装的和手写的都在内）；别人点「导入插件包」选这个文件即可安装，也可点「粘贴 JSON」直接贴内容。",
        en: "Backup / share: Export My Plugins downloads ctool-plugins.json (all installed plugins with full HTML source, including both library-installed and hand-written ones). Others click Import Bundle and pick that file, or use Paste JSON.",
    },
    main_ui_plugin_help_dev: {
        zh_CN: "开发者方式：内核仓 tools-builder/ 把插件库仓 CtoolX-Plugins 中每个「工具·功能」编译为独立单文件 HTML 插件（见插件库仓 catalog/），manifest 中 tool/feature 相同的插件会在菜单合并为一个工具、以页签切换；把插件库仓的 catalog/ 原样托管即成公共插件库，也可在「新增插件」里按工具组/功能名手写单文件 HTML。",
        en: "Developer mode: tools-builder/ in the kernel repo compiles each 'tool · feature' from the separate CtoolX-Plugins repo into a standalone single-file HTML plugin (see its catalog/). Plugins sharing tool/feature merge into one tool with tabs. Host that catalog/ as a public library, or write your own single-file HTML with Tool group / feature fields in Add Plugin.",
    },
    main_ui_plugin_save: {zh_CN: "保存", en: "Save"},
    main_ui_plugin_cancel: {zh_CN: "取消", en: "Cancel"},
    main_ui_plugin_name: {zh_CN: "名称", en: "Name"},
    main_ui_plugin_group: {zh_CN: "工具组 / 功能名（可选）", en: "Tool group / feature (optional)"},
    main_ui_plugin_group_hint: {
        zh_CN: "同工具组、不同功能名的插件会合并成一个工具，并在顶部以页签切换；留空即独立成一个工具。名称建议写「组名 · 功能名」，如「Base64 · 编码」。",
        en: "Plugins sharing a tool group with different features merge into one tool with tabs. Leave blank for a standalone tool. Name format: 'Group · Feature', e.g. 'Base64 · Encoder'.",
    },
    main_ui_plugin_id: {zh_CN: "标识", en: "ID"},
    main_ui_plugin_id_ok: {zh_CN: "标识可用", en: "ID available"},
    main_ui_plugin_desc: {zh_CN: "说明", en: "Description"},
    main_ui_plugin_version: {zh_CN: "版本", en: "Version"},
    main_ui_plugin_category: {zh_CN: "分类", en: "Category"},
    main_ui_plugin_keywords: {zh_CN: "关键词", en: "Keywords"},
    main_ui_plugin_source: {zh_CN: "页面源码（单文件 HTML）", en: "Source (single-file HTML)"},
    main_ui_plugin_tip: {
        zh_CN: "插件通过 window.$ctool 调用宿主能力：copy / notify / storage.get|set|remove / openUrl / getTheme",
        en: "Plugins call host APIs via window.$ctool: copy / notify / storage.get|set|remove / openUrl / getTheme",
    },
    main_ui_plugin_saved: {zh_CN: "插件已保存", en: "Plugin saved"},
    main_ui_plugin_invalid_id: {zh_CN: "插件 ID 须为字母、数字、下划线或连字符，且不能与内置工具重名", en: "Invalid or conflicting plugin ID"},
    main_ui_plugin_invalid_name: {zh_CN: "请填写插件名称", en: "Plugin name is required"},
    main_ui_plugin_invalid_source: {zh_CN: "请填写单文件 HTML 插件源码", en: "Single-file HTML source is required"},
    main_ui_plugin_invalid_api: {
        zh_CN: "插件声明的契约版本（API v{v}）与当前内核支持的版本（v{supported}）不兼容",
        en: "Plugin targets API v{v}, which this kernel (v{supported}) cannot run",
    },
    main_ui_plugin_invalid_bundle: {zh_CN: "插件包 JSON 格式不正确，请检查文件内容", en: "Invalid plugin bundle JSON format"},
    main_ui_plugin_duplicate_id: {zh_CN: "插件 ID 已存在，请换一个", en: "Plugin ID already exists"},
    main_ui_plugin_library: {zh_CN: "插件库", en: "Plugin Library"},
    main_ui_plugin_mine: {zh_CN: "我的插件", en: "My Plugins"},
    main_ui_plugin_install: {zh_CN: "安装", en: "Install"},
    main_ui_plugin_run: {zh_CN: "运行", en: "Run"},
    main_ui_plugin_installed: {zh_CN: "已安装", en: "Installed"},
    main_ui_plugin_update: {zh_CN: "更新", en: "Update"},
    main_ui_plugin_uninstall: {zh_CN: "卸载", en: "Uninstall"},
    main_ui_plugin_catalog_url: {zh_CN: "插件库地址", en: "Catalog URL"},
    main_ui_plugin_catalog_refresh: {zh_CN: "刷新目录", en: "Refresh Catalog"},
    main_ui_plugin_catalog_loading: {zh_CN: "正在加载插件目录…", en: "Loading plugin catalog..."},
    main_ui_plugin_catalog_error: {zh_CN: "插件目录加载失败", en: "Failed to load plugin catalog"},
    main_ui_plugin_installing: {zh_CN: "安装中…", en: "Installing..."},
    main_ui_plugin_installed_ok: {zh_CN: "已安装", en: "Installed"},
    main_ui_plugin_updated_ok: {zh_CN: "已更新", en: "Updated"},
    main_ui_plugin_uninstalled_ok: {zh_CN: "已卸载", en: "Uninstalled"},
    main_ui_plugin_sha_fail: {zh_CN: "插件源码校验失败（SHA-256 不匹配），已拒绝安装", en: "Plugin integrity check failed (SHA-256 mismatch)"},
    main_ui_plugin_confirm_uninstall: {zh_CN: "确定卸载该插件吗？", en: "Uninstall this plugin?"},
    main_ui_plugin_catalog_hint: {
        zh_CN: "内核不内置插件。把插件库仓 CtoolX-Plugins 的 catalog/ 原样托管到 GitHub Pages / jsDelivr / 自建静态服务，在此填入 catalog.json 地址，点「刷新目录」即可按需安装；已安装插件会常驻本地，断网仍可用。",
        en: "The kernel ships with no plugins. Host the CtoolX-Plugins catalog/ on GitHub Pages / jsDelivr / any static server, paste its catalog.json URL here, then click Refresh Catalog to install on demand. Installed plugins stay local and work offline.",
    },
    main_ui_plugin_library_help: {
        zh_CN: "插件库按需安装：搜索或按分类筛选，点「安装」后插件源码下载到扩展本地并校验 SHA-256，之后与该插件的本地数据一起长期保存；也可勾选多项或「全选当前筛选」后点「批量安装」一次装完。卸载即彻底移除。",
        en: "Install on demand: search or filter by category, click Install to download and verify the plugin's SHA-256, then it stays local with its data; or select multiple / Select all filtered and use Install selected. Uninstall removes it completely.",
    },
    main_ui_plugin_search: {zh_CN: "搜索插件名称 / 关键词", en: "Search plugins"},
    main_ui_plugin_all_categories: {zh_CN: "全部分类", en: "All categories"},
    main_ui_plugin_select_all: {zh_CN: "全选当前筛选", en: "Select all filtered"},
    main_ui_plugin_selected_count: {zh_CN: "已选 {0} 项", en: "{0} selected"},
    main_ui_plugin_batch_install: {zh_CN: "批量安装", en: "Install selected"},
    main_ui_plugin_batch_installing: {zh_CN: "批量安装中", en: "Installing"},
    main_ui_plugin_clear_selection: {zh_CN: "清空选择", en: "Clear selection"},
    main_ui_plugin_batch_done: {
        zh_CN: "批量安装完成：成功 {0} 项，失败 {1} 项",
        en: "Batch install finished: {0} succeeded, {1} failed",
    },
    main_ui_plugin_from_catalog: {zh_CN: "插件库", en: "Library"},
    main_ui_plugin_empty_mine: {
        zh_CN: "还没有安装任何插件，请切到「插件库」按需安装，或新增自己的单文件 HTML 插件",
        en: "No plugins yet. Switch to Plugin Library to install on demand, or create your own single-file HTML plugin",
    },
};

/** 用户自定义 / 公共库插件记录：运行时持久化 */
const customRecords = ref<PluginRecord[]>([]);
/** 响应式版本号：任何插件增删改或启停都会使其递增，驱动 UI 重算 */
const version = ref(0);
/** 当前已注册到 config 容器中的工具组名，用于精确注销 */
const appliedTools = new Set<string>();
/** 是否已初始化（防止重复注册路由与文案） */
let initialized = false;

/** 所有已安装插件（真微内核无随包内置插件） */
const records = computed<PluginRecord[]>(() => customRecords.value);

/** 统一存储后端接口：扩展内用 chrome.storage.local，普通页面回退 localStorage */
interface PluginStorageBackend {
    get(keys: string[]): Promise<Record<string, any>>;
    set(items: Record<string, any>): Promise<void>;
    remove(keys: string[]): Promise<void>;
}

/**
 * chrome.storage.local 必须显式检查 chrome.runtime.lastError：
 * 回调式 API 在配额不足时不会 reject Promise，也不会抛异常，只在 lastError 中给出原因。
 */
const getChromeStorageBackend = (): PluginStorageBackend | null => {
    const area = (globalThis as any).chrome?.storage?.local;
    if (!area) return null;
    const lastError = (): string | null => (globalThis as any).chrome?.runtime?.lastError?.message || null;
    return {
        get: (keys) => new Promise((resolve) => area.get(keys, (data: any) => {
            void lastError();
            resolve(data || {});
        })),
        set: (items) => new Promise((resolve, reject) => area.set(items, () => {
            const err = lastError();
            if (err) reject(new Error(err));
            else resolve();
        })),
        remove: (keys) => new Promise((resolve, reject) => area.remove(keys, () => {
            const err = lastError();
            if (err) reject(new Error(err));
            else resolve();
        })),
    };
};

const getLocalStorageBackend = (): PluginStorageBackend => ({
    get: async (keys) => {
        const data: Record<string, any> = {};
        for (const key of keys) {
            const raw = localStorage.getItem(key);
            if (raw == null) continue;
            try { data[key] = JSON.parse(raw); } catch { /* 忽略损坏条目 */ }
        }
        return data;
    },
    set: async (items) => {
        for (const [key, value] of Object.entries(items)) {
            localStorage.setItem(key, JSON.stringify(value));
        }
    },
    remove: async (keys) => {
        for (const key of keys) localStorage.removeItem(key);
    },
});

const getBackend = (): PluginStorageBackend => getChromeStorageBackend() || getLocalStorageBackend();

/** 已成功落盘的插件 ID 集合，用于增量持久化与写入失败回滚 */
let persistedIds = new Set<string>();

/** 读取持久化自定义插件：优先 chrome.storage.local，兼容旧版单键数据并自动迁移 */
const loadCustomPlugins = async (): Promise<PluginRecord[]> => {
    const backend = getBackend();
    try {
        const head = await backend.get([INDEX_KEY, STORAGE_KEY]);
        const ids = Array.isArray(head[INDEX_KEY]) ? head[INDEX_KEY].map(String) : [];
        const list: PluginRecord[] = [];
        // 读回即净化：旧版或第三方导入的记录里 keywords 可能不是数组（例如被写成逗号分隔字符串），
        // 除了在内存规范化以避免搜索 UI 抛 "is not iterable"，还要把净化结果写回存储：
        // 否则导出插件包、诊断脚本等直接读 chrome.storage.local 的路径仍会拿到脏数据。
        // 只收集真正被改写的记录，正常记录零额外写入，避免 74 个插件启动时的无谓 IPC。
        const dirtyItems: Record<string, any> = {};
        for (let i = 0; i < ids.length; i += 8) {
            const chunk = ids.slice(i, i + 8).map(id => PLUGIN_KEY_PREFIX + id);
            const part = await backend.get(chunk);
            for (const id of ids.slice(i, i + 8)) {
                const key = PLUGIN_KEY_PREFIX + id;
                const rec = part[key];
                if (rec && typeof rec === "object" && rec.id) {
                    const rawKeywords = rec.keywords;
                    const cleanKeywords = asStringArray(rawKeywords);
                    if (!Array.isArray(rawKeywords) || rawKeywords.some((k, idx) => k !== cleanKeywords[idx])) {
                        rec.keywords = cleanKeywords;
                        dirtyItems[key] = rec;
                    }
                    list.push(rec);
                }
            }
        }
        // 迁移旧版：全量数组拆成每插件独立键，避免后续写入再次触发单键配额
        const legacy = head[STORAGE_KEY];
        let migratedLegacy = false;
        if (Array.isArray(legacy) && legacy.length) {
            const known = new Set(list.map(item => item.id));
            for (const rec of legacy) {
                if (rec?.id && typeof rec.sourceCode === "string" && !known.has(rec.id)) {
                    rec.keywords = asStringArray(rec.keywords);
                    list.push(rec);
                    known.add(rec.id);
                }
            }
            try {
                await migrateLegacy(backend, list);
                migratedLegacy = true;
            } catch (e) {
                console.warn("[ctool-kernel] 旧版插件存储迁移失败（下次启动重试）:", e);
            }
        }
        // 旧版迁移已全量写回净化后的记录，无需重复写；写回失败（如配额不足）不阻断启动，下次启动重试
        const dirtyKeys = Object.keys(dirtyItems);
        if (!migratedLegacy && dirtyKeys.length) {
            try {
                await backend.set(dirtyItems);
            } catch (e) {
                console.warn("[ctool-kernel] 归一化脏插件字段写回失败（下次启动重试）:", e);
            }
        }
        persistedIds = new Set(list.map(item => item.id));
        return list;
    } catch (e) {
        console.error("[ctool-kernel] 加载自定义插件失败:", e);
        return [];
    }
};

const migrateLegacy = async (backend: PluginStorageBackend, list: PluginRecord[]): Promise<void> => {
    const items: Record<string, any> = {[INDEX_KEY]: list.map(item => item.id)};
    for (const rec of list) items[PLUGIN_KEY_PREFIX + rec.id] = rec;
    await backend.set(items);
    await backend.remove([STORAGE_KEY]);
    persistedIds = new Set(list.map(item => item.id));
};

/**
 * 增量写入持久化自定义插件：
 *   - 每个插件单独一个键（最大单插件 ~6.8MB，低于 chrome.storage.local 单键上限）
 *   - 安装/启停/删除只写变动的那一个键，不重写全量 85MB
 *   - 写入失败时抛出带具体原因的错误，由调用方回滚内存状态
 */
const saveCustomPlugins = async (changedId?: string, deleted = false): Promise<void> => {
    const backend = getBackend();
    const items: Record<string, any> = {};
    const removeKeys: string[] = [];
    if (changedId) {
        if (deleted) {
            removeKeys.push(PLUGIN_KEY_PREFIX + changedId);
        } else {
            const rec = customRecords.value.find(item => item.id === changedId);
            if (rec) items[PLUGIN_KEY_PREFIX + changedId] = rec;
        }
    } else {
        // 批量变更（如导入插件包）：全量对齐
        const keep = new Set<string>();
        for (const rec of customRecords.value) {
            keep.add(rec.id);
            items[PLUGIN_KEY_PREFIX + rec.id] = rec;
        }
        for (const id of persistedIds) {
            if (!keep.has(id)) removeKeys.push(PLUGIN_KEY_PREFIX + id);
        }
    }
    const ids = customRecords.value.map(item => item.id);
    if (ids.join("\n") !== [...persistedIds].join("\n")) {
        items[INDEX_KEY] = ids;
    }
    try {
        if (Object.keys(items).length > 0) await backend.set(items);
        if (removeKeys.length > 0) await backend.remove(removeKeys);
        persistedIds = new Set(ids);
    } catch (e) {
        throw new Error(`自定义插件保存失败：${(e as Error)?.message || "浏览器存储不可用或配额不足"}`);
    }
};

/** 工具组名与组内功能名：manifest 未声明时回退为 id / default（手写插件默认各自独立成组） */
const groupToolOf = (item: PluginRecord): string => item.tool || item.id;
const groupFeatureOf = (item: PluginRecord): string => item.feature || "default";

/**
 * 拆分「Base64 · 解码」为 {group: "Base64", feature: "解码"}。
 * 公共库插件的 name / nameEn 统一采用「组名 · 功能名」格式，因此菜单里
 * 二级工具项显示 Base64、页签显示 编码/解码，与原版 Ctool 的 tool_<tool> / tool_<tool>_<feature> 一致。
 * 无「 · 」分隔符时整体作为组名，保证手写插件的名称不被误拆。
 */
const splitDisplayName = (name: string): {group: string; feature: string} => {
    const parts = String(name || "").split(/\s*·\s*/);
    return parts.length > 1
        ? {group: parts[0].trim(), feature: parts.slice(1).join(" · ").trim()}
        : {group: String(name || "").trim(), feature: String(name || "").trim()};
};

/** 注入内核与插件的 i18n 文案：运行时补进 LOCALE_DETAIL，不影响构建期语言包 */
const injectLocales = (pluginList: PluginRecord[]) => {
    const zh = LOCALE_DETAIL["zh_CN"];
    const en = LOCALE_DETAIL["en"];
    for (const [key, text] of Object.entries(KERNEL_LOCALES)) {
        zh[key] = {message: text.zh_CN};
        en[key] = {message: text.en};
    }
    // 按 tool 聚合后再注入文案：多页签组注入 tool_<tool>（组名）+ tool_<tool>_<feature>（页签名），
    // 单功能组直接注入 tool_<tool>（完整名称），这样 Header / Tools / Search 的既有模板零改动。
    const groups = new Map<string, PluginRecord[]>();
    for (const item of pluginList) {
        const tool = groupToolOf(item);
        if (!groups.has(tool)) groups.set(tool, []);
        groups.get(tool)!.push(item);
    }
    for (const [tool, items] of groups) {
        const first = items[0];
        const multi = items.length > 1 || items.some(item => item.feature && item.feature !== "default");
        if (multi) {
            const zhName = splitDisplayName(first.name);
            const enName = splitDisplayName(first.nameEn || first.name);
            zh[`tool_${tool}`] = {message: first.toolName || zhName.group || tool};
            en[`tool_${tool}`] = {message: first.toolNameEn || enName.group || tool};
            for (const item of items) {
                const feature = groupFeatureOf(item);
                zh[`tool_${tool}_${feature}`] = {message: splitDisplayName(item.name).feature || item.name};
                en[`tool_${tool}_${feature}`] = {message: splitDisplayName(item.nameEn || item.name).feature || item.nameEn || item.name};
            }
        } else {
            zh[`tool_${tool}`] = {message: first.name};
            en[`tool_${tool}`] = {message: first.nameEn || first.name};
            zh[`tool_${tool}_${groupFeatureOf(first)}`] = {message: first.name};
            en[`tool_${tool}_${groupFeatureOf(first)}`] = {message: first.nameEn || first.name};
        }
        // 同时保留按插件 ID 的文案键，兼容直接用 item.id 查询的场景（如自定义插件）
        for (const item of items) {
            zh[`tool_${item.id}`] = {message: item.name};
            en[`tool_${item.id}`] = {message: item.nameEn || item.name};
        }
        // 分类由插件带来，分类的"名字"也应由插件带来：公共库安装时把 catalog.json 里
        // 的分类中英文名存进 categoryName，这里注入 main_category_<category>；
        // 内核语言包已不再内置任何领域分类名（如"加解密/签名"）。
        // 没有显示名的自定义插件回退显示分类 key 本身，避免界面出现空洞。
        const category = first.category || DEFAULT_CATEGORY;
        if (first.categoryName) {
            zh[`main_category_${category}`] = {message: first.categoryName.zh};
            en[`main_category_${category}`] = {message: first.categoryName.en};
        } else if (!zh[`main_category_${category}`]) {
            zh[`main_category_${category}`] = {message: category};
            en[`main_category_${category}`] = {message: category};
        }
    }
};

/** 菜单布局元数据：由 catalog.json 下发，内核只按清单排序，不内置任何工具/分类顺序 */
export interface CatalogLayout {
    categoryOrder?: string[];
    categoryToolOrder?: Record<string, string[]>;
    common?: string[];
}

export const catalogLayout = shallowRef<CatalogLayout>({});

/** 把目录默认常用清单镜像成纯数据键，供 store/setting 读取而不产生反向依赖 */
const persistCatalogCommon = (common?: string[]): void => {
    try {
        localStorage.setItem(CATALOG_COMMON_KEY, JSON.stringify(Array.isArray(common) ? common : []));
    } catch {
        // 存储不可用时仅影响目录默认常用，正常常用配置仍可用
    }
};

/** 读取持久化的菜单布局（扩展内 chrome.storage.local，普通网页回退 localStorage） */
const loadCatalogLayout = async (): Promise<CatalogLayout> => {
    try {
        const data = await getBackend().get([LAYOUT_KEY]);
        const layout = data[LAYOUT_KEY];
        if (layout && typeof layout === "object") {
            catalogLayout.value = layout as CatalogLayout;
            persistCatalogCommon(catalogLayout.value.common);
        }
    } catch (e) {
        console.warn("[ctool-registry] 加载菜单布局失败:", e);
    }
    return catalogLayout.value;
};

/**
 * 应用插件库下发的菜单布局并持久化：
 * 只影响「已安装工具」的排序与默认常用清单，用户拖拽过的常用偏好仍优先。
 */
const applyCatalogLayout = (layout: CatalogLayout): void => {
    const current = catalogLayout.value;
    const next: CatalogLayout = {
        categoryOrder: layout.categoryOrder || current.categoryOrder,
        categoryToolOrder: layout.categoryToolOrder || current.categoryToolOrder,
        common: layout.common || current.common,
    };
    catalogLayout.value = next;
    persistCatalogCommon(next.common);
    getBackend().set({[LAYOUT_KEY]: next}).catch((e) => {
        console.warn("[ctool-registry] 菜单布局落盘失败:", e);
    });
    // 通知设置 store：仅当用户尚未手动拖拽过常用工具时，才采用插件库下发的默认常用清单
    event.dispatch("catalog_layout_applied");
    applyAll();
};

/**
 * 把当前启用的插件应用到 Ctool 的既有工具注册表。
 * 先全量注销此前注册的工具组，再按 manifest.tool 重新注册并展开所有 feature，
 * 保证启停/覆盖安装时状态一致，且只安装组内某一个功能时菜单也只出现那一个页签。
 * 注册完后按 catalog.json 下发的布局元数据重排分类与分类内工具（只排已安装项）。
 */
const applyAll = () => {
    for (const tool of appliedTools) {
        unregisterRuntimeTool(tool);
    }
    appliedTools.clear();

    // 不兼容当前契约版本的记录不进入运行时容器（存储里可能残留旧内核写入或被外部篡改的记录）
    const enabled = records.value.filter(item => item.enabled && isRecordCompatible(item));
    injectLocales(enabled);
    const groups = new Map<string, {category: string; features: {name: string; order: number}[]}>();
    for (const item of enabled) {
        const tool = groupToolOf(item);
        const category = item.category || DEFAULT_CATEGORY;
        if (!groups.has(tool)) groups.set(tool, {category, features: []});
        groups.get(tool)!.features.push({
            name: groupFeatureOf(item),
            order: typeof item.order === "number" && Number.isFinite(item.order) ? item.order : 0,
        });
    }
    for (const [tool, group] of groups) {
        const features = group.features
            .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
            .map(item => item.name);
        registerRuntimeTool(tool, group.category, features);
        appliedTools.add(tool);
    }
    // 按插件库下发的顺序重排分类与分类内工具；只重排已安装项，未知分类/工具排在末尾
    const layout = catalogLayout.value;
    if (layout.categoryToolOrder) {
        for (const category of categories) {
            const order = layout.categoryToolOrder[category.name];
            if (!Array.isArray(order)) continue;
            const list = category.tools as {name: string}[];
            list.sort((a, b) => {
                const ai = order.indexOf(a.name);
                const bi = order.indexOf(b.name);
                return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
            });
        }
    }
    if (layout.categoryOrder) {
        (categories as {name: string}[]).sort((a, b) => {
            const ai = layout.categoryOrder!.indexOf(a.name);
            const bi = layout.categoryOrder!.indexOf(b.name);
            return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
        });
    }
    version.value++;
};

/**
 * 旧版升级迁移：补齐已安装插件缺失的 tool / feature / order 元数据。
 * 老版本按「一个插件 = 一个工具」落盘，没有分组字段；升级后若不做迁移，
 * 菜单仍会平铺 74 项。这里优先从当前目录地址（用户配置或官方默认）按 id 补齐完整元数据，
 * 目录不可达时回退按 `<tool>-<feature>` ID 规则推断（公共库 74 个 ID 全部符合该规则）。
 * 只用 Chrome 平台通用 API，不在内核里写死任何具体工具名。
 */
const migrateGroupMeta = async (): Promise<void> => {
    const need = customRecords.value.filter(item => !item.tool || !item.feature);
    if (!need.length) return;
    const catalogMap = new Map<string, any>();
    try {
        // 与 marketplace.ts 共用 catalogUrl.ts 的地址解析，用户未改过地址时走官方默认目录；
        // 这样老版本升级的插件能补齐 tool/feature/order/categoryName，而非退化成按 ID 猜测分组。
        const res = await fetch(resolvePluginUrl(getCatalogUrl(), "catalog.json"), {cache: "no-store"});
        if (res.ok) {
            const data = await res.json();
            for (const entry of data?.plugins || []) {
                if (entry?.id) catalogMap.set(entry.id, entry);
            }
        }
    } catch (e) {
        console.warn("[ctool-registry] 读取目录补齐分组元数据失败，回退按 ID 推断:", e);
    }
    for (const item of need) {
        const def = catalogMap.get(item.id);
        const dash = item.id.indexOf("-");
        item.tool = def?.tool || (dash > 0 ? item.id.slice(0, dash) : item.id);
        item.feature = def?.feature || (dash > 0 ? item.id.slice(dash + 1) : "default");
        if (typeof def?.order === "number") item.order = def.order;
        if (def?.toolName) {
            item.toolName = def.toolName;
            item.toolNameEn = def.toolNameEn;
        }
        try {
            await saveCustomPlugins(item.id);
        } catch (e) {
            console.warn(`[ctool-registry] 分组元数据回写失败 (${item.id}):`, e);
        }
    }
};

/**
 * 内核初始化：加载持久化插件 → 迁移旧版分组元数据 → 注册动态路由 → 注入文案与工具。
 * @param router Ctool 的 vue-router 实例，由 tool.ts 在挂载 App 前传入
 */
const initialize = async (router: Router): Promise<void> => {
    if (initialized) {
        return;
    }
    initialized = true;
    customRecords.value = await loadCustomPlugins();
    await loadCatalogLayout();
    await migrateGroupMeta();
    // 动态路由只注册一次：所有插件共用 PluginHost.vue，按路由参数 pluginId 加载不同 iframe
    if (!router.hasRoute(HOST_ROUTE_NAME)) {
        router.addRoute({
            name: HOST_ROUTE_NAME,
            path: HOST_ROUTE_PATH,
            component: PluginHost,
            meta: {type: "plugin"},
        });
    }
    applyAll();
};

/** 按插件 ID 查询插件记录 */
const getPlugin = (id: string): PluginRecord | undefined => {
    return records.value.find(item => item.id === id);
};

/**
 * 契约版本协商：拒绝 apiVersion 不被当前内核支持的插件。
 *
 * 为什么单独抽成函数：写入插件记录的入口不止一个（目录安装 / 手写保存走 installCustomPlugin，
 * 导入插件包走 importBundle），版本校验必须在每个入口都生效，否则任一路径都能绕过协商；
 * 启动加载与运行解析（applyAll / resolvePluginRecord）再各自过滤一遍，兜住存储里已有的旧记录。
 * 缺失 apiVersion 的历史插件按 v1 解释（见 @ctoolx/plugin-api 的版本策略）。
 */
const assertSupportedApiVersion = (apiVersion: unknown): void => {
    const declaredApiVersion = resolveManifestApiVersion(apiVersion);
    if (!isSupportedPluginApiVersion(declaredApiVersion)) {
        throw new Error(
            KERNEL_LOCALES.main_ui_plugin_invalid_api.zh_CN
                .replace("{v}", String(declaredApiVersion))
                .replace("{supported}", SUPPORTED_PLUGIN_API_VERSIONS.join(" / ")),
        );
    }
};

/** 已持久化记录是否与当前内核契约兼容（防止旧存储/外部导入的非法版本进入运行时） */
const isRecordCompatible = (item: PluginRecord): boolean =>
    isSupportedPluginApiVersion(resolveManifestApiVersion(item.apiVersion));

/**
 * 按路由参数 (工具组名, 功能名) 解析出真正被执行的插件记录。
 * 例如 /tool/plugin/base64/encoder → base64-encoder；
 * 单功能插件 /tool/plugin/json → json-json。
 * 只返回启用中的插件，保证已卸载/禁用的路由不会白屏。
 */
const resolvePluginRecord = (tool: string, feature?: string): PluginRecord | undefined => {
    const candidates = records.value.filter(item => item.enabled && isRecordCompatible(item) && groupToolOf(item) === tool);
    if (!candidates.length) return undefined;
    if (feature) {
        return candidates.find(item => groupFeatureOf(item) === feature);
    }
    if (candidates.length === 1) return candidates[0];
    return [...candidates].sort(
        (a, b) => (a.order ?? 0) - (b.order ?? 0) || groupFeatureOf(a).localeCompare(groupFeatureOf(b)),
    )[0];
};

/** 校验插件 ID：格式合法且不与运行时已注册的非插件工具名冲突 */
const validateId = (id: string): boolean => {
    if (!VALID_ID.test(id)) {
        return false;
    }
    // 真微内核无编译期内置工具；这里防止插件 ID 与运行时容器中已注册的非插件工具重名
    if (toolExists(id) && !appliedTools.has(id)) {
        return false;
    }
    return true;
};

/**
 * 安装或更新一个用户自定义插件。
 * @param manifest 插件清单（id / name / description / category / keywords ...）
 * @param sourceCode 单文件 HTML 源码，将在 sandbox.html 中执行
 * @param overwriteExisting 是否允许覆盖同 ID 自定义插件；仅编辑已有插件时为 true，
 *        新增插件时为 false，避免用户手滑填了已有 ID 而静默覆盖掉另一个插件
 */
const installCustomPlugin = async (
    manifest: PluginManifest,
    sourceCode: string,
    overwriteExisting = false,
    source: PluginSource = "custom",
    extra: {sha256?: string; catalogUrl?: string} = {},
): Promise<void> => {
    const id = (manifest.id || "").trim();
    // 分别校验每个字段并给出精确原因，避免「源码没填却提示 ID 非法」这类误导性报错
    if (!validateId(id)) {
        throw new Error(KERNEL_LOCALES.main_ui_plugin_invalid_id.zh_CN);
    }
    if (!manifest.name?.trim()) {
        throw new Error(KERNEL_LOCALES.main_ui_plugin_invalid_name.zh_CN);
    }
    if (!sourceCode.trim()) {
        throw new Error(KERNEL_LOCALES.main_ui_plugin_invalid_source.zh_CN);
    }
    // 版本协商前移到安装期：插件声明它面向哪一代契约，不兼容的直接拒绝落盘，
    // 避免装进注册表后在某个页签点击时才因为契约缺能力而崩掉。
    assertSupportedApiVersion(manifest.apiVersion);
    if (!overwriteExisting && customRecords.value.some(item => item.id === id)) {
        throw new Error(KERNEL_LOCALES.main_ui_plugin_duplicate_id.zh_CN);
    }
    const record: PluginRecord = {
        ...manifest,
        id,
        name: manifest.name.trim(),
        keywords: asStringArray(manifest.keywords),
        source,
        enabled: true,
        sourceCode,
        installedAt: Date.now(),
        sha256: extra.sha256,
        catalogUrl: extra.catalogUrl,
    };
    const previous = [...customRecords.value];
    const index = customRecords.value.findIndex(item => item.id === id);
    if (index >= 0) {
        customRecords.value[index] = record;
    } else {
        customRecords.value.push(record);
    }
    try {
        await saveCustomPlugins(id);
    } catch (e) {
        customRecords.value = previous;
        applyAll();
        throw e;
    }
    applyAll();
};

/** 设置插件启用/禁用状态 */
const setEnabled = async (id: string, enabled: boolean): Promise<void> => {
    const target = customRecords.value.find(item => item.id === id);
    if (target) {
        // 启用不兼容插件等于绕过安装期协商，这里同样拒绝；禁用始终允许
        if (enabled) {
            assertSupportedApiVersion(target.apiVersion);
        }
        const previous = target.enabled;
        target.enabled = enabled;
        try {
            await saveCustomPlugins(id);
        } catch (e) {
            target.enabled = previous;
            applyAll();
            throw e;
        }
        applyAll();
    }
};

/** 删除已安装插件 */
const removePlugin = async (id: string): Promise<void> => {
    const previous = [...customRecords.value];
    customRecords.value = customRecords.value.filter(item => item.id !== id);
    try {
        await saveCustomPlugins(id, true);
    } catch (e) {
        customRecords.value = previous;
        applyAll();
        throw e;
    }
    applyAll();
    // 卸载即彻底移除：顺带清理宿主侧该插件的私有数据，
    // 避免重装同名插件时读到旧数据（键前缀与 bridge.ts 保持同一来源）。
    try {
        const prefix = pluginStoragePrefix(id);
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith(prefix)) keys.push(key);
        }
        for (const key of keys) localStorage.removeItem(key);
    } catch (e) {
        console.warn("[ctool-registry] 清理插件私有存储失败:", e);
    }
};

/** 导出所有已安装插件（customRecords 即唯一状态源）为可分享的 JSON 包 */
const exportBundle = (): string => {
    return JSON.stringify({format: "ctool-plugin-bundle", version: 1, plugins: customRecords.value}, null, 2);
};

/** 导入 JSON 插件包；同 ID 覆盖，非法条目跳过并汇总错误 */
const importBundle = async (json: string): Promise<{imported: number; errors: string[]}> => {
    let data: any;
    try {
        data = JSON.parse(json);
    } catch (e) {
        // 直接把 SyntaxError 的英文原文弹给用户不利于排查，统一转成可读提示
        throw new Error(KERNEL_LOCALES.main_ui_plugin_invalid_bundle.zh_CN);
    }
    const list: PluginRecord[] = Array.isArray(data) ? data : data?.plugins;
    if (!Array.isArray(list)) {
        throw new Error("插件包格式不正确：缺少 plugins 数组");
    }
    const errors: string[] = [];
    let imported = 0;
    // 必须在修改 customRecords 之前快照：若放在循环之后，失败时回滚到的是已改完的状态，等于没回滚
    const previous = [...customRecords.value];
    for (const item of list) {
        // sourceCode 必须是非空字符串；若误传对象/数组，String() 会变成 "[object Object]" 并在沙箱里执行失败
        if (
            !item
            || typeof item.id !== "string"
            || typeof item.sourceCode !== "string"
            || !item.sourceCode.trim()
            || !validateId(item.id)
        ) {
            errors.push(`跳过非法插件: ${item?.id || "(无 ID)"}`);
            continue;
        }
        // 导入包与目录安装同样来自外部，必须走同一套版本协商，否则可以绕过安装期校验把不兼容插件塞进注册表
        try {
            assertSupportedApiVersion(item.apiVersion);
        } catch (e) {
            errors.push(`跳过不兼容插件 ${item.id}：${(e as Error).message}`);
            continue;
        }
        const record: PluginRecord = {
            id: item.id,
            name: String(item.name || item.id),
            nameEn: item.nameEn ? String(item.nameEn) : undefined,
            // 工具组 / 功能名一并随导出包保留，保证导入后菜单分组与页签顺序不丢失
            tool: item.tool ? String(item.tool) : undefined,
            feature: item.feature ? String(item.feature) : undefined,
            toolName: item.toolName ? String(item.toolName) : undefined,
            toolNameEn: item.toolNameEn ? String(item.toolNameEn) : undefined,
            order: typeof item.order === "number" && Number.isFinite(item.order) ? item.order : undefined,
            description: String(item.description || ""),
            version: String(item.version || "1.0.0"),
            // 契约版本随导入包保留并归一化为数字（导出→导入→再导出不丢失协商依据）；
            // 缺失时按 v1 记，与加载语义一致
            apiVersion: resolveManifestApiVersion(item.apiVersion),
            category: String(item.category || DEFAULT_CATEGORY),
            // 导出包里带有公共库安装时持久化的分类中英文名，导入时一并保留，
            // 否则分享给他人后菜单分类会退化成英文分类 key（如 encryption）。
            categoryName: item.categoryName && typeof item.categoryName === "object"
                && item.categoryName.zh && item.categoryName.en
                ? {zh: String(item.categoryName.zh), en: String(item.categoryName.en)}
                : undefined,
            keywords: asStringArray(item.keywords),
            author: item.author ? String(item.author) : undefined,
            source: "custom",
            enabled: item.enabled !== false,
            sourceCode: String(item.sourceCode),
            installedAt: Date.now(),
            sha256: typeof item.sha256 === "string" ? item.sha256 : undefined,
            catalogUrl: typeof item.catalogUrl === "string" ? item.catalogUrl : undefined,
        };
        const index = customRecords.value.findIndex(c => c.id === record.id);
        if (index >= 0) {
            customRecords.value[index] = record;
        } else {
            customRecords.value.push(record);
        }
        imported++;
    }
    try {
        await saveCustomPlugins();
    } catch (e) {
        customRecords.value = previous;
        applyAll();
        throw e;
    }
    applyAll();
    return {imported, errors};
};

const registry = {
    records,
    version,
    catalogLayout,
    applyCatalogLayout,
    initialize,
    getPlugin,
    resolvePluginRecord,
    installCustomPlugin,
    setEnabled,
    removePlugin,
    exportBundle,
    importBundle,
    validateId,
};

export default registry;
