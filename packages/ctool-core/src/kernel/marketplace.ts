/**
 * 微内核 · 公共插件库（Marketplace）
 *
 * 设计目标：
 *   复刻 FeHelper 的「按需安装」体验，但不把任何工具静态编进扩展包。
 *   插件目录（catalog.json）指向一组自包含单文件 HTML 插件，安装时下载源码 →
 *   校验 SHA-256 → 交给 registry.installCustomPlugin 落盘并注册进运行时容器。
 *
 * 为什么扩展包不随包携带任何插件：
 *   - 真正的微内核必须做到「内核与插件完全分离」：扩展包里不含任何插件 HTML，
 *     用户装完内核后按需从公共插件库下载自己要用的工具，不为用不到的工具付体积；
 *   - 默认目录地址指向官方插件库仓的 GitHub Pages 项目页，用户也可在「插件库」
 *     里改成自建 catalog.json 地址，内核代码零改动；
 *   - 插件库仓的 catalog/ 是独立可托管的静态目录（catalog.json + plugins/*.html），
 *     原样发布到 GitHub Pages / jsDelivr / 自建静态服务即成为公共插件库。
 *
 * 分期与合规说明：
 *   本模式（运行时拉取 HTML 并在 sandbox 执行）适合自托管 / 开发者加载；
 *   若要上架 Chrome Web Store，需改为「目录可远端、代码随包发布」或「仅导入本地插件包」，
 *   否则可能触发商店对远端可执行代码的审核限制。
 */
import registry, {KERNEL_LOCALES, asStringArray} from "./registry";
import {CATALOG_URL_KEY, DEFAULT_CATALOG_URL, getCatalogUrl, resolvePluginUrl} from "./catalogUrl";
import type {PluginManifest, PluginRecord} from "./types";

/** 公共库目录条目：由 tools-builder/builder/build.mjs 自动生成 */
export interface CatalogPlugin {
    id: string;
    tool: string;
    feature: string;
    toolName?: string;
    toolNameEn?: string;
    order?: number;
    name: string;
    nameEn?: string;
    description?: string;
    category: string;
    categories?: string[];
    keywords?: string[];
    search?: string[];
    version: string;
    source?: string;
    file: string;
    sha256?: string;
    size?: number;
}

/** 目录下发的分类定义：显示名随 catalog.json 走，内核语言包不内置领域分类名 */
export interface CatalogCategory {
    id: string;
    nameZh?: string;
    nameEn?: string;
}

export interface CatalogData {
    format: string;
    version: number;
    generatedAt?: string;
    source?: string;
    categories?: CatalogCategory[];
    /** 菜单布局元数据：由插件库下发、内核不写死顺序（可当作无代码的「布局包」） */
    categoryOrder?: string[];
    categoryToolOrder?: Record<string, string[]>;
    common?: string[];
    plugins: CatalogPlugin[];
}

// 目录地址常量与 URL 解析统一由 catalogUrl.ts 提供（registry.ts 与 marketplace.ts 共享同一来源）；
// 对外保留命名导出，避免破坏既有调用方。
export {DEFAULT_CATALOG_URL, resolvePluginUrl};

/** 保存目录地址；空串表示清除配置（恢复默认官方目录） */
export const setCatalogUrl = (url: string): void => {
    const trimmed = url.trim();
    if (trimmed) {
        // 只接受 http/https 静态目录地址，避免 javascript:/file: 等协议产生误导性错误
        let parsed: URL;
        try {
            parsed = new URL(trimmed);
        } catch {
            throw new Error("插件库地址不是合法的 URL");
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            throw new Error("插件库地址仅支持 http / https 协议");
        }
    }
    try {
        if (trimmed) {
            localStorage.setItem(CATALOG_URL_KEY, trimmed);
        } else {
            localStorage.removeItem(CATALOG_URL_KEY);
        }
    } catch (e) {
        console.warn("[ctool-marketplace] 目录地址保存失败:", e);
    }
};

/** 计算文本的 SHA-256（扩展页面是安全上下文，crypto.subtle 可用） */
export const sha256Hex = async (text: string): Promise<string> => {
    const bytes = new TextEncoder().encode(text);
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
};

/** 拉取并校验公共目录 */
export const fetchCatalog = async (catalogUrl = getCatalogUrl()): Promise<CatalogData> => {
    if (!catalogUrl?.trim()) {
        throw new Error("尚未配置插件库地址：请填入托管的 catalog.json URL（仓库根目录 catalog/ 可直接静态托管）");
    }
    const url = resolvePluginUrl(catalogUrl, "catalog.json");
    const response = await fetch(url, {cache: "no-store"});
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    if (data?.format !== "ctoolx-plugin-catalog" || !Array.isArray(data.plugins)) {
        throw new Error("不是有效的 CtoolX 插件目录（格式不匹配）");
    }
    // 目录里可附带菜单布局元数据（分类顺序 / 工具顺序 / 默认常用），
    // 由内核按已安装工具动态应用；用户拖拽过的常用偏好不会被覆盖。
    registry.applyCatalogLayout({
        categoryOrder: Array.isArray(data.categoryOrder) ? data.categoryOrder.map(String) : undefined,
        categoryToolOrder: data.categoryToolOrder && typeof data.categoryToolOrder === "object" ? data.categoryToolOrder : undefined,
        common: Array.isArray(data.common) ? data.common.map(String) : undefined,
    });
    return data as CatalogData;
};

/** 比较语义化版本：仅用于判断「是否有更新」，非严格 semver 全量实现 */
export const isNewerVersion = (candidate: string, current: string): boolean => {
    const parse = (v: string) => String(v || "0.0.0").split(".").map((n) => parseInt(n, 10) || 0);
    const a = parse(candidate);
    const b = parse(current);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if ((a[i] || 0) > (b[i] || 0)) return true;
        if ((a[i] || 0) < (b[i] || 0)) return false;
    }
    return false;
};

/** 查询某公共库插件在本地的安装记录 */
export const getInstalled = (id: string): PluginRecord | undefined =>
    registry.records.value.find((item) => item.id === id);

/**
 * 从公共库安装或更新一个插件。
 * 流程：下载 HTML → 校验 SHA-256（防止目录被篡改后静默下发代码）→ 写入本地注册表。
 * 安装后源码常驻 chrome.storage.local，即使断网或目录地址失效仍可正常使用。
 */
export const installFromCatalog = async (
    entry: CatalogPlugin,
    catalogUrl = getCatalogUrl(),
    categories?: CatalogCategory[],
): Promise<"installed" | "updated"> => {
    if (!catalogUrl?.trim()) {
        throw new Error("尚未配置插件库地址");
    }
    const url = resolvePluginUrl(catalogUrl, entry.file);
    const response = await fetch(url, {cache: "no-store"});
    if (!response.ok) {
        throw new Error(`下载插件失败: HTTP ${response.status}`);
    }
    const html = await response.text();
    if (!html.trim()) {
        throw new Error("插件内容为空");
    }
    if (entry.sha256) {
        const digest = await sha256Hex(html);
        if (digest !== entry.sha256) {
            throw new Error(KERNEL_LOCALES.main_ui_plugin_sha_fail.zh_CN);
        }
    }
    const installed = getInstalled(entry.id);
    // 分类显示名从目录下发：安装时随插件记录持久化，菜单分类中英文名不依赖内核语言包
    const categoryDef = (categories || []).find((c) => c.id === (entry.category || "other"));
    const manifest: PluginManifest = {
        id: entry.id,
        name: entry.name,
        nameEn: entry.nameEn,
        // 工具组 / 功能名与页签排序由目录下发，决定菜单聚合方式
        tool: entry.tool,
        feature: entry.feature,
        toolName: entry.toolName,
        toolNameEn: entry.toolNameEn,
        order: entry.order,
        description: entry.description,
        category: entry.category || "other",
        categoryName: categoryDef ? {zh: categoryDef.nameZh || entry.category || "other", en: categoryDef.nameEn || entry.category || "other"} : undefined,
        keywords: asStringArray(entry.keywords),
        version: entry.version || "1.0.0",
        author: entry.source || "ctool",
    };
    await registry.installCustomPlugin(
        manifest,
        html,
        true, // 公共库安装允许覆盖同 ID 的旧版本，实现升级
        "catalog",
        {sha256: entry.sha256, catalogUrl: url},
    );
    return installed ? "updated" : "installed";
};

const marketplace = {
    DEFAULT_CATALOG_URL,
    getCatalogUrl,
    setCatalogUrl,
    fetchCatalog,
    resolvePluginUrl,
    installFromCatalog,
    getInstalled,
    isNewerVersion,
    sha256Hex,
};

export default marketplace;
