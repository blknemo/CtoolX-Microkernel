/**
 * 插件版「平台运行时」兼容层。
 *
 * 为什么需要替换原版 @/helper/platform：
 *   原版 runtime.ts 会依次探测 chrome / edge / firefox / utools / tauri，最后回退到 web 实现；
 *   web 实现使用 localStorage（store2），而插件运行在 sandbox.html 的不透明源 iframe 中，
 *   localStorage 访问会直接抛 SecurityError，且插件也拿不到 chrome.* API。
 *
 * 职责边界：
 *   - 本模块只在 tools-builder 编译「独立插件 HTML」时通过 Vite alias 替换 @/helper/platform；
 *   - 对外保持与 platform.isChrome() / platform.runtime.storage / platform.runtime.openUrl /
 *     platform.runtime.call() 完全一致的接口，使原版工具 Vue 组件零修改即可运行；
 *   - 所有能力最终经 window.$ctool 的 postMessage 桥交给宿主扩展执行，插件自身无扩展权限。
 */
import compatStorage from "./compat-storage";

interface PluginBridge {
    copy?: (text: string) => Promise<any> | any;
    paste?: () => Promise<string>;
    notify?: (message: string, type?: string) => Promise<any> | any;
    openUrl?: (url: string) => Promise<any> | any;
    storage?: {
        get: (key: string) => Promise<any>;
        getAll: () => Promise<Record<string, any>>;
        set: (key: string, value: any) => Promise<any>;
        remove: (key: string) => Promise<any>;
    };
    getTheme?: () => Promise<string> | string;
    getLocale?: () => Promise<string> | string;
    proxyFetch?: (request: {
        url: string;
        method?: string;
        headers?: Record<string, string>;
        body?: string;
    }) => Promise<{ ok: boolean; status: number; statusText: string; headers: Record<string, string>; body: string }>;
}

const bridge = (): PluginBridge => (window as any).$ctool || {};

const runtime = {
    name: "ctool-plugin",
    // 与扩展宿主一致：扩展拥有 host 权限，不处于 Web 同源策略限制下。
    // 原版 @/helper/proxy 会调用 platform.runtime.webSecurity()，缺此字段会抛 TypeError。
    webSecurity: () => false,
    storage: () => compatStorage,
    openUrl: (url: string) => bridge().openUrl?.(url),
    getLocale: () => navigator.language,
    // 原版组件里 platform.runtime.call('toggleDevTools') 等调用在插件沙箱里无对应能力，安全忽略
    call: (_method: string, ..._args: any[]) => undefined,
};

const platform = {
    runtime,
    get name() {
        return runtime.name;
    },
    isChrome: () => false,
    isEdge: () => false,
    isChromium: () => false,
    isFirefox: () => false,
    isUtools: () => false,
    isWeb: () => true,
    isDesktop: () => false,
    getLocale: () => navigator.language,
};

export default platform;
