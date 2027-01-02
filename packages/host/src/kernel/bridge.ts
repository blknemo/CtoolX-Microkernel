/**
 * 宿主侧插件通信桥
 *
 * 职责：
 *   1. 为每个插件 iframe 建立独立的消息通道，按 event.source 校验来源，防止越权调用；
 *   2. 把插件的 postMessage 请求映射为 Ctool 宿主能力（剪贴板、Toast、存储、打开链接、主题）；
 *   3. 为每个插件的 storage 读写自动加命名空间前缀（ctool_plugin_data_<id>_），
 *      保证插件之间数据隔离，也避免污染 Ctool 自身的 storage key。
 *
 * 为什么插件存储用 localStorage 而不是 chrome.storage：
 *   Ctool 的 platform.runtime.storage() 在各端的实现并不统一（Chrome/Edge 适配层未覆写 storage），
 *   而 localStorage 在 Chrome/Firefox/Web/Tauri/uTools 全端一致可用；插件私有数据量小，
 *    localStorage 的 5MB 配额足够。插件清单与源码则单独存在 chrome.storage.local（见 registry.ts），
 *    避免单文件 HTML 源码撑爆 localStorage。
 */
import {proxy} from "@ctoolx/ui/config";
import {copy} from "@ctoolx/ui/helper/clipboard";
import Message from "@ctoolx/ui/helper/message";
import platform from "@ctoolx/ui/helper/platform";
import hostStorage from "@ctoolx/ui/helper/storage";
import kernelEvent from "@ctoolx/ui/event";
import useSetting from "@ctoolx/ui/store/setting";
// 协议类型与通道常量来自契约层 @ctoolx/plugin-api：内核只是该契约的宿主侧实现，
// 不再在本地重复声明一份（否则契约变更时两侧必然漂移）。
import {
    PLUGIN_CHANNEL,
    type PluginContext,
    type PluginMessage,
    type PluginRequestType,
    type ProxyFetchResponse,
} from "@ctoolx/plugin-api";

const STORAGE_PREFIX = "ctool_plugin_data_";

/**
 * 生成插件私有存储键：按插件 ID 隔离，避免不同插件读写同名 key 冲突。
 * 为什么加长度前缀而不是直接 `${pluginId}_${key}`：
 *   直接拼接存在歧义，例如 pluginId="a" + key="b_c" 与 pluginId="a_b" + key="c"
 *   会得到完全相同的键 "ctool_plugin_data_a_b_c"，造成跨插件数据串写。
 *   用 `${pluginId.length}_${pluginId}` 前缀可无歧义地划出 ID 边界。
 */
export const pluginStoragePrefix = (pluginId: string) =>
    `${STORAGE_PREFIX}${pluginId.length}_${pluginId}_`;

const scopedKey = (pluginId: string, key: string) =>
    `${pluginStoragePrefix(pluginId)}${key}`;

/** 允许插件打开的外链协议白名单，阻止 javascript: / data: 等可执行协议 */
const ALLOWED_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const ALLOWED_FETCH_PROTOCOLS = new Set(["http:", "https:"]);

/**
 * 宿主代发请求的保护参数（针对插件「接口测试」场景的合理上限）：
 *   - 超时：默认 30s、硬上限 60s。插件测试接口常遇到挂死的服务端，
 *     没有超时会永久 pending 并卡住插件 UI；硬上限防止插件传超大值变相禁用超时。
 *   - 体积：响应体 5MB 上限。响应经 postMessage 结构化克隆传给沙箱，
 *     超大响应（如误下载的二进制文件）会瞬间撑爆插件页内存，必须截断。
 */
const PROXY_FETCH_DEFAULT_TIMEOUT_MS = 30_000;
const PROXY_FETCH_MAX_TIMEOUT_MS = 60_000;
const PROXY_FETCH_MAX_BODY_BYTES = 5 * 1024 * 1024;

/**
 * 流式读取响应体并施加体积上限。
 * 为什么不用 resp.text() 一步到位：text() 会把整个响应读进内存后才返回，
 * 无法在中途刹车；用 ReadableStream 逐块累计字节数，到达上限立即 cancel 下游，
 * 只保留已读的前 5MB，并把 truncated 标记返回给插件展示。
 */
const readBodyWithLimit = async (resp: Response): Promise<{body: string; truncated: boolean}> => {
    if (!resp.body) {
        return {body: "", truncated: false};
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let received = 0;
    let truncated = false;
    let text = "";
    try {
        while (true) {
            const {done, value} = await reader.read();
            if (done) {
                break;
            }
            received += value.byteLength;
            if (received > PROXY_FETCH_MAX_BODY_BYTES) {
                // 只保留未超限的字节，其余丢弃；主动 cancel 让浏览器停止下载
                const overflow = received - PROXY_FETCH_MAX_BODY_BYTES;
                text += decoder.decode(value.subarray(0, value.byteLength - overflow), {stream: true});
                truncated = true;
                await reader.cancel().catch(() => {
                    // cancel 失败不影响结果，响应连接由浏览器最终回收
                });
                break;
            }
            text += decoder.decode(value, {stream: true});
        }
    } finally {
        reader.releaseLock();
    }
    // flush 解码器，处理跨 chunk 截断的多字节字符
    text += decoder.decode();
    return {body: text, truncated};
};

/**
 * 宿主代发请求的域名判定。
 *
 * 两级判定，优先级从高到低：
 *   1. 运行时授权（Chrome/Edge 扩展环境）：chrome.permissions.contains 按 origin 精确查询，
 *      同时覆盖两类来源——manifest.host_permissions 的静态授权（github.io/jdoodle 等内置在线能力）
 *      与用户在设置页通过 optional_host_permissions 按需授权的动态 origin。
 *      用户显式授权是最强的允许信号：它同时表达了「用户知情」与「目标明确」两层语义，
 *      因此命中即放行，不再叠加静态域名清单限制。
 *   2. 静态白名单兜底（非扩展环境，如 Web/Tauri 无 chrome.permissions）：退回
 *      proxy.domains（插件库配置层声明的在线能力域名）与 manifest.host_permissions 的交集，
 *      行为与旧版完全一致。
 *
 * 这样插件即使拿到 proxyFetch 桥，也无法借宿主权限访问未经用户授权的任意站点；
 * 同时内核不硬编码任何具体工具域名，权限即白名单。
 */

/** 从解析后的 URL 构造 Chrome 权限系统的 origin 匹配模式，如 https://api.example.com:8080/* */
const originPatternOf = (parsed: URL): string => `${parsed.protocol}//${parsed.host}/*`;

/** 旧版静态白名单：proxy.domains ∩ manifest.host_permissions 的交集判定 */
const isHostInStaticAllowlist = (hostname: string): boolean => {
    const inDomains = proxy.getDomains().some(
        (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    );
    if (!inDomains) {
        return false;
    }
    const runtimeApi = (globalThis as any).chrome?.runtime;
    const manifest = runtimeApi?.getManifest ? runtimeApi.getManifest() : undefined;
    const patterns = manifest?.host_permissions || [];
    if (patterns.length === 0) {
        return true;
    }
    return patterns.some((pattern) => {
        const rest = pattern.split("://")[1];
        if (!rest) {
            return false;
        }
        const host = rest.split("/")[0].replace(/^\*\./, "");
        return Boolean(host) && (hostname === host || hostname.endsWith(`.${host}`));
    });
};

/**
 * 判定宿主是否被允许代发到该地址（异步：chrome.permissions.contains 是回调/Promise API）。
 * 权限 API 异常时不直接放行，落入静态白名单兜底，保证「失败即收紧」的安全默认。
 */
const isProxyFetchHostAllowed = async (parsed: URL): Promise<boolean> => {
    const permissionsApi = (globalThis as any).chrome?.permissions;
    if (permissionsApi?.contains) {
        try {
            const granted = await permissionsApi.contains({origins: [originPatternOf(parsed)]});
            if (granted) {
                return true;
            }
        } catch {
            // 查询失败视为「未知」，继续走静态白名单兜底而非直接拒绝，
            // 避免权限 API 偶发异常导致内置在线能力（如 Jdoodle）整体不可用。
        }
    }
    return isHostInStaticAllowlist(parsed.hostname);
};

/**
 * 挂载一个插件 iframe 的桥接监听。
 * @param iframe 插件承载 iframe
 * @param context 下发给插件的上下文（pluginId / theme / locale / source）
 * @returns dispose 函数，在组件卸载时移除监听，避免 Service Worker / SPA 生命周期内泄漏
 */
export const createPluginBridge = (
    iframe: HTMLIFrameElement,
    context: PluginContext,
    sourceCode?: string,
): (() => void) => {
    /** 向插件 iframe 发送消息；reply 必须带 requestId 以匹配插件侧 Promise */
    const post = (type: PluginRequestType | "init" | "reply", payload?: any, requestId?: string, ok = true, error?: string) => {
        const message: PluginMessage = {channel: PLUGIN_CHANNEL, type, payload, requestId, ok, error};
        iframe.contentWindow?.postMessage(message, "*");
    };

    /** 下发上下文（宿主在 iframe load 后主动下发，完成单向握手） */
    const sendInit = () => post("init", context);

    const onMessage = async (event: MessageEvent) => {
        // 严格校验来源：只处理当前 iframe 发出的消息
        if (event.source !== iframe.contentWindow) {
            return;
        }
        const data = event.data as PluginMessage | undefined;
        if (!data || data.channel !== PLUGIN_CHANNEL) {
            return;
        }
        // 语义上仍是"未经验证的 JSON"，host 侧按请求类型自行读取字段并做 String()/类型收窄
        const payload: any = data.payload || {};
        const reply = (value: any) => post("reply", value, data.requestId, true);
        const fail = (err: unknown) => post("reply", undefined, data.requestId, false, (err as Error)?.message || String(err));

        try {
            switch (data.type) {
                case "copy":
                    copy(String(payload.text || ""), () => Message.success("已复制到剪贴板"));
                    reply(true);
                    break;
                case "paste":
                    // 不透明源 sandbox 无法访问 navigator.clipboard，由宿主扩展页代读；
                    // 无权限时返回空字符串而不是抛错，避免工具初始化中断。
                    try {
                        reply(await navigator.clipboard.readText());
                    } catch {
                        reply("");
                    }
                    break;
                case "notify":
                    Message[payload.level === "success" || payload.level === "error" ? payload.level : "info"](
                        String(payload.message || ""),
                    );
                    break;
                case "storage.get": {
                    const raw = localStorage.getItem(scopedKey(context.pluginId, String(payload.key)));
                    reply(raw === null ? null : JSON.parse(raw));
                    break;
                }
                case "storage.getAll": {
                    // 供原版 Ctool 工具的同步 storage 垫片在启动时一次性灌入内存镜像
                    const prefix = pluginStoragePrefix(context.pluginId);
                    const all: Record<string, any> = {};
                    for (let i = 0; i < localStorage.length; i++) {
                        const key = localStorage.key(i);
                        if (key && key.startsWith(prefix)) {
                            const raw = localStorage.getItem(key);
                            if (raw !== null) {
                                try {
                                    all[key.slice(prefix.length)] = JSON.parse(raw);
                                } catch {
                                    // 忽略损坏的单项数据，避免影响其他历史记录
                                }
                            }
                        }
                    }
                    reply(all);
                    break;
                }
                case "storage.set": {
                    const key = String(payload.key);
                    localStorage.setItem(scopedKey(context.pluginId, key), JSON.stringify(payload.value));
                    // 微内核插件的 @/helper/history 经 compat-storage 写回私有存储，
                    // 键名为 tool_history_<tool>_<feature>。镜像一份到宿主历史面板读取的键，
                    // 让宿主底部「历史」图标、角标、查看/加载历史链路对 74 个插件零改动生效。
                    if (key.startsWith("tool_history_")) {
                        try {
                            hostStorage.set(key, payload.value, 3600 * 24 * 7);
                            kernelEvent.dispatch("history_change");
                        } catch (e) {
                            console.warn("[ctool-bridge] 历史记录镜像失败:", e);
                        }
                    }
                    reply(true);
                    break;
                }
                case "storage.remove": {
                    const key = String(payload.key);
                    localStorage.removeItem(scopedKey(context.pluginId, key));
                    if (key.startsWith("tool_history_")) {
                        try {
                            hostStorage.remove(key);
                            kernelEvent.dispatch("history_change");
                        } catch (e) {
                            console.warn("[ctool-bridge] 历史记录清理失败:", e);
                        }
                    }
                    reply(true);
                    break;
                }
                case "openUrl": {
                    const url = String(payload.url || "");
                    let protocol = "";
                    try {
                        protocol = new URL(url).protocol;
                    } catch {
                        // 非法 URL 直接拒绝，不传给平台层
                    }
                    if (!ALLOWED_URL_PROTOCOLS.has(protocol)) {
                        fail(new Error(`不允许打开该链接协议: ${protocol || "(无效 URL)"}`));
                        break;
                    }
                    platform.runtime.openUrl(url);
                    reply(true);
                    break;
                }
                case "proxyFetch": {
                    // 沙箱插件是不透明源，无法携带扩展 host 权限；由宿主按授权/白名单代发请求。
                    const target = String(payload.url || "");
                    let parsed: URL;
                    try {
                        parsed = new URL(target);
                    } catch {
                        fail(new Error(`无效的代请求地址: ${target}`));
                        break;
                    }
                    if (!ALLOWED_FETCH_PROTOCOLS.has(parsed.protocol) || !(await isProxyFetchHostAllowed(parsed))) {
                        fail(new Error(
                            `不允许代请求该地址: ${parsed.origin}。`
                            + `请在「设置 → 网络权限」中授权 ${parsed.protocol}//${parsed.host} 后重试`,
                        ));
                        break;
                    }
                    const method = String(payload.method || "GET").toUpperCase();
                    const headers = new Headers();
                    if (payload.headers && typeof payload.headers === "object") {
                        for (const [key, value] of Object.entries(payload.headers)) {
                            if (typeof value === "string") {
                                headers.set(key, value);
                            }
                        }
                    }
                    // 与原版 helper/proxy.ts 一致：用户在设置页开启网络请求代理时，
                    // 把真实目标地址放进 Ctool-Proxy-Url 头，请求代理服务。
                    const setting = useSetting().items;
                    let fetchUrl = target;
                    if (setting.proxy_enable && setting.proxy_url) {
                        const proxyUrl = new URL(setting.proxy_url);
                        if (!ALLOWED_FETCH_PROTOCOLS.has(proxyUrl.protocol)) {
                            fail(new Error(`不允许的代理协议: ${proxyUrl.protocol}`));
                            break;
                        }
                        headers.set("Ctool-Proxy-Url", target);
                        fetchUrl = setting.proxy_url;
                    }
                    // 超时保护：插件可传 timeoutMs（1ms ~ 60s），不传用默认 30s；
                    // 用 AbortController 在超时后中断 fetch，避免挂死请求永久占用插件页。
                    const timeoutMs = Math.min(
                        Math.max(Number(payload.timeoutMs) || PROXY_FETCH_DEFAULT_TIMEOUT_MS, 1),
                        PROXY_FETCH_MAX_TIMEOUT_MS,
                    );
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), timeoutMs);
                    const startedAt = performance.now();
                    try {
                        const resp = await fetch(fetchUrl, {
                            method,
                            headers,
                            body: method === "GET" || method === "HEAD" ? undefined : payload.body,
                            credentials: "omit",
                            signal: controller.signal,
                        });
                        const responseHeaders: Record<string, string> = {};
                        resp.headers.forEach((value, key) => {
                            responseHeaders[key] = value;
                        });
                        const {body, truncated} = await readBodyWithLimit(resp);
                        const result: ProxyFetchResponse = {
                            ok: resp.ok,
                            status: resp.status,
                            statusText: resp.statusText,
                            headers: responseHeaders,
                            body,
                            elapsedMs: Math.round(performance.now() - startedAt),
                            truncated,
                        };
                        reply(result);
                    } catch (e) {
                        // AbortError 说明是超时主动中断，翻译成更友好的错误信息
                        if ((e as Error)?.name === "AbortError") {
                            fail(new Error(`请求超时（${timeoutMs / 1000}s），已中断。可在插件中设置更长的超时时间`));
                        } else {
                            fail(e);
                        }
                    } finally {
                        // 无论成功失败都清理定时器，防止定时器回调触碰已废弃的 controller
                        clearTimeout(timer);
                    }
                    break;
                }
                case "theme":
                    reply(document.getElementsByTagName("html")[0].dataset.theme || "light");
                    break;
                case "locale":
                    // 不能直接回 useSetting().items.locale：它的默认值是 "_default"（跟随默认语言），
                    // 并不是宿主界面真正生效的语言；以 i18n 写在 <html data-locale> 上的值为准，
                    // 与 PluginHost 下发给插件 init context.locale 的来源保持一致。
                    reply(document.getElementsByTagName("html")[0].dataset.locale || "zh_CN");
                    break;
                default:
                    fail(new Error(`未知的插件请求类型: ${data.type}`));
            }
        } catch (e) {
            fail(e);
        }
    };

    window.addEventListener("message", onMessage);
    // bridge 在 iframe load 后挂载，此时插件侧模块脚本已执行完毕；
    // 宿主主动下发 init 与 render 完成单向握手，插件随后只通过 $ctool 发起请求。
    sendInit();
    if (sourceCode) {
        iframe.contentWindow?.postMessage(
            {channel: "ctool-plugin-sandbox", type: "render", payload: {html: sourceCode}},
            "*",
        );
    }
    return () => {
        window.removeEventListener("message", onMessage);
    };
};
