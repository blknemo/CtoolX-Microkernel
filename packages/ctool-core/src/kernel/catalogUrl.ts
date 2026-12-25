/**
 * 公共插件库目录地址的单一来源（Single Source of Truth）。
 *
 * 为什么单独抽一个零依赖模块：
 *   - marketplace.ts 负责目录拉取与安装，registry.ts 负责启动时补齐旧版插件的分组元数据，
 *     两者都需要「用户覆盖的目录地址」和「官方默认目录地址」；
 *   - 若 registry.ts 直接 import marketplace.ts，会与 marketplace -> registry 形成循环依赖；
 *     若两处各写一份默认 URL，分仓改名或迁移 Pages 时极易漏改其一，
 *     导致「插件库从新地址安装、老插件元数据却从旧地址补齐」的静默错位。
 *   - 抽成常量模块后，两块逻辑静态引用同一份定义，构建期无循环依赖、无动态 chunk 警告。
 *
 * 注意：这里只内置「目录 URL」，不内置任何插件源码或分类，因此扩展包依然是
 * 0 内置工具 / 0 分类 / 0 工具权限的真微内核。
 */

/** 用户自定义目录地址在 localStorage 中的持久化键 */
export const CATALOG_URL_KEY = "ctoolx_catalog_url";

/**
 * 官方公共插件库地址（独立插件库仓 CtoolX-Plugins 的 GitHub Pages 项目页）。
 * 为什么不是 blknemo.github.io 用户级 Pages：后者是 Jekyll 博客，
 * 静态产物混放容易被模板引擎干扰；项目页 + Actions 部署互不干扰。
 */
export const DEFAULT_CATALOG_URL = "https://blknemo.github.io/CtoolX-Plugins/catalog.json";

/** 读取当前目录地址：用户覆盖优先，否则回退官方插件库 */
export const getCatalogUrl = (): string => {
    try {
        return localStorage.getItem(CATALOG_URL_KEY) || DEFAULT_CATALOG_URL;
    } catch {
        return DEFAULT_CATALOG_URL;
    }
};

/**
 * 由 catalog.json 地址推导相对资源的完整地址。
 * registry.ts（旧插件分组元数据迁移）与 marketplace.ts（目录拉取、插件下载）
 * 共用这一份解析规则，避免分仓后两处 URL 处理漂移。
 */
export const resolvePluginUrl = (catalogUrl: string, file: string): string => {
    const base = catalogUrl || DEFAULT_CATALOG_URL;
    try {
        const u = new URL(base, (globalThis as any).location?.href || "https://localhost/");
        // 若地址以 catalog.json 结尾，取它所在目录作为相对路径基准
        if (u.pathname.endsWith("catalog.json")) {
            u.pathname = u.pathname.slice(0, -"catalog.json".length);
        } else if (!u.pathname.endsWith("/")) {
            u.pathname += "/";
        }
        return new URL(file, u).href;
    } catch {
        return file;
    }
};
