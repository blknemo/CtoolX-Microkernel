/**
 * 微内核插件协议定义
 *
 * 分层职责：
 *   - 内核（registry / bridge / PluginHost）：只负责注册、调度、隔离与宿主能力桥接，不含任何插件业务逻辑；
 *   - 插件（plugins/<id>/ 或用户自定义单文件 HTML）：只负责自己的 UI 与算法，通过 window.$ctool 使用宿主能力；
 *   - 平台适配层（platform）：继续由 Ctool 原有 runtime 提供存储、打开链接等能力。
 *
 * 通信安全约定：
 *   插件运行在 sandbox iframe 的不透明源中，所有消息统一带 channel = "ctool-plugin" 前缀；
 *   宿主只处理 event.source === 当前 iframe.contentWindow 的消息，避免伪造请求。
 */

/**
 * 插件来源：
 *   - custom：用户在面板里手写的单文件 HTML
 *   - catalog：从公共插件库按需安装，源码同样存本地 sandbox 执行
 */
export type PluginSource = "custom" | "catalog";

/** 插件清单：自定义插件来自管理面板表单，公共库插件来自 catalog.json */
export interface PluginManifest {
    /** 唯一标识，须匹配 ^[a-zA-Z][a-zA-Z0-9_-]*$，同时作为插件存储键与沙箱实例键 */
    id: string;
    /** 展示名称：单功能组为完整名称，多页签组内为「功能名」，如「Base64 · 解码」 */
    name: string;
    /** 英文展示名称（公共库插件提供），英文界面下注入 en 语言包 */
    nameEn?: string;
    /** 逻辑工具组名（决定菜单归属与页签分组）：缺省时回退为 id，即独立成组 */
    tool?: string;
    /** 组内功能名（决定页签与路由末段）：缺省时回退为 "default" */
    feature?: string;
    /** 工具组显示名（多页签组内显示在二级菜单）；缺省时取 name 中「 · 」之前的部分 */
    toolName?: string;
    /** 工具组英文名；缺省时取 nameEn 中「 · 」之前的部分 */
    toolNameEn?: string;
    /** 组内页签排序号，越小越靠前；缺省为 0，同级按 feature 名字母序 */
    order?: number;
    /** 工具说明/简介 */
    description?: string;
    /** 语义化版本号，便于后续升级覆盖判断 */
    version?: string;
    /** 归入的分类名；默认是 "plugin"（插件），也可用已有分类如 "conversion" */
    category?: string;
    /** 分类显示名（公共库插件提供）：内核语言包不再内置任何领域分类名，
     *  菜单里分类的中英文名由此字段注入 main_category_<category> 键；缺省时回退显示分类 key 本身 */
    categoryName?: {zh: string; en: string};
    /** 搜索关键词，运行时拼进 Search.vue 的匹配池 */
    keywords?: string[];
    /** 作者信息（可选，用于插件管理页展示） */
    author?: string;
}

/** 内核内部维护的插件记录，包含运行态与持久化字段 */
export interface PluginRecord extends PluginManifest {
    source: PluginSource;
    /** 是否启用；禁用后从工具注册表与路由中移除，但保留配置与源码 */
    enabled: boolean;
    /** 自定义 / 公共库插件的完整单文件 HTML 源码 */
    sourceCode?: string;
    /** 安装/更新时间戳（毫秒） */
    installedAt?: number;
    /** 公共库插件源码的 SHA-256，用于完整性校验与更新比对 */
    sha256?: string;
    /** 公共库目录地址，便于后续检查更新 */
    catalogUrl?: string;
}

/** 宿主在 init 消息中下发给插件的上下文 */
export interface PluginContext {
    pluginId: string;
    theme: "light" | "dark" | "auto";
    locale: string;
    source: PluginSource;
}

/** 插件请求宿主代为发起的跨域 HTTP 请求（不透明源沙箱无扩展 host 权限） */
export interface ProxyFetchRequest {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    /**
     * 请求超时毫秒数（宿主用 AbortController 中断 fetch）。
     * 不传时宿主用默认 30s；宿主侧硬上限 60s，防止插件传超大值变相禁用超时。
     */
    timeoutMs?: number;
}

/** 宿主代请求结果，形状对齐浏览器 Response 的必要字段，便于 axios 适配层构造响应 */
export interface ProxyFetchResponse {
    ok: boolean;
    status: number;
    statusText: string;
    headers: Record<string, string>;
    body: string;
    /** 从发起请求到响应头+正文读取完成的总耗时（毫秒，四舍五入），供插件展示请求耗时 */
    elapsedMs?: number;
    /** 响应体超过宿主体积上限（5MB）被截断时为 true；body 仍返回已读取的前 5MB 内容 */
    truncated?: boolean;
}

/** 插件 → 宿主的请求类型 */
export type PluginRequestType =
    | "copy"           // 请求复制文本到剪贴板
    | "notify"         // 请求显示宿主 Toast
    | "paste"          // 读取剪贴板（由宿主扩展页执行，不透明源沙箱无此权限）
    | "storage.get"    // 读取插件私有存储
    | "storage.getAll" // 一次性导出插件私有存储（供同步垫片初始化）
    | "storage.set"    // 写入插件私有存储
    | "storage.remove" // 删除插件私有存储
    | "openUrl"        // 通过平台能力打开外部链接
    | "proxyFetch"     // 由宿主按白名单代发跨域请求（ARM/Jdoodle 等在线能力）
    | "locale"         // 获取宿主当前界面语言
    | "theme";         // 获取当前主题

/** 统一的消息信封 */
export interface PluginMessage<T = any> {
    channel: "ctool-plugin";
    type: PluginRequestType | "init" | "reply";
    /** 请求/响应配对 ID，用于把 Promise 与回复对应起来 */
    requestId?: string;
    payload?: T;
    ok?: boolean;
    error?: string;
}

/** 插件侧的全局 API 类型声明（sandbox 插件共用） */
export interface PluginClientApi {
    readonly context: PluginContext | null;
    copy(text: string): Promise<void>;
    notify(message: string, level?: "success" | "error" | "info"): void;
    storage: {
        get<T = any>(key: string): Promise<T | null>;
        getAll(): Promise<Record<string, any>>;
        set<T = any>(key: string, value: T): Promise<void>;
        remove(key: string): Promise<void>;
    };
    paste(): Promise<string>;
    openUrl(url: string): void;
    proxyFetch(request: ProxyFetchRequest): Promise<ProxyFetchResponse>;
    getTheme(): Promise<string>;
    getLocale(): Promise<string>;
}

declare global {
    interface Window {
        $ctool?: PluginClientApi;
    }
}
