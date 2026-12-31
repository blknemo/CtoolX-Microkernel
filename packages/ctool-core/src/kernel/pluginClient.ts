/**
 * 插件侧宿主桥客户端
 *
 * sandbox.html 引入本模块，向运行在其中的插件暴露 window.$ctool API。
 * 为什么用 postMessage 而不是直接调用 chrome.* / window.parent：
 *   - 自定义插件运行在 sandbox iframe 中（opaque origin），浏览器禁止其访问 extension API 与父页 DOM；
 *   - postMessage 是跨源 iframe 唯一合规的通信方式，且宿主可以按 event.source 精确校验来源；
 *   - 所有请求带 requestId，Promise 化后 API 与本地调用体验一致。
 */
import type {
    PluginClientApi,
    PluginContext,
    PluginMessage,
    PluginRequestType,
    ProxyFetchRequest,
    ProxyFetchResponse,
} from "./types";

const CHANNEL = "ctool-plugin";

/** 等待宿主回复的 Promise 表：requestId -> {resolve, reject} */
const pending = new Map<string, {resolve: (value: any) => void; reject: (reason: Error) => void}>();
let context: PluginContext | null = null;

/**
 * 向宿主发送请求并等待回复。
 * @param timeoutMs 插件侧兜底超时；默认 10s 覆盖 copy/paste/storage 等轻量操作。
 *   proxyFetch 必须传更长的兜底（请求耗时 + 宿主侧 AbortController 超时的裕量）：
 *   否则插件侧会抢在宿主超时保护生效前拒绝慢请求，让宿主的 30s/60s 超时形同虚设。
 */
const send = (type: PluginRequestType, payload?: any, timeoutMs = 10000): Promise<any> => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        // 完成/超时时都要清理定时器与 pending 条目，避免插件频繁调用时堆积无用 timer
        const settle = (fn: () => void) => {
            if (timer !== undefined) {
                clearTimeout(timer);
            }
            pending.delete(requestId);
            fn();
        };
        pending.set(requestId, {
            resolve: (value) => settle(() => resolve(value)),
            reject: (reason) => settle(() => reject(reason)),
        });
        window.parent.postMessage({channel: CHANNEL, type, requestId, payload} satisfies PluginMessage, "*");
        // 兜底超时，避免宿主未响应时插件永久 pending
        timer = setTimeout(() => {
            if (pending.has(requestId)) {
                settle(() => reject(new Error(`插件请求 ${type} 超时`)));
            }
        }, timeoutMs);
    });
};

// 接收宿主的 init 与 reply 消息
window.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as PluginMessage | undefined;
    if (!data || data.channel !== CHANNEL) {
        return;
    }
    if (data.type === "init") {
        context = data.payload as PluginContext;
        // 通知插件业务代码「上下文已就绪」，自定义插件可监听此事件
        window.dispatchEvent(new CustomEvent("ctool-plugin-ready", {detail: context}));
        return;
    }
    if (data.type === "reply" && data.requestId && pending.has(data.requestId)) {
        const {resolve, reject} = pending.get(data.requestId)!;
        pending.delete(data.requestId);
        if (data.ok) {
            resolve(data.payload);
        } else {
            reject(new Error(data.error || "插件请求失败"));
        }
    }
});

const api: PluginClientApi = {
    get context() {
        return context;
    },
    copy(text: string) {
        return send("copy", {text});
    },
    notify(message: string, level: "success" | "error" | "info" = "info") {
        // 通知属于「发后不理」型操作，无需等待回复
        window.parent.postMessage({channel: CHANNEL, type: "notify", payload: {message, level}} satisfies PluginMessage, "*");
    },
    storage: {
        get<T = any>(key: string): Promise<T | null> {
            return send("storage.get", {key}).then((value) => value as T | null);
        },
        getAll(): Promise<Record<string, any>> {
            return send("storage.getAll").then((value) => value || {});
        },
        set<T = any>(key: string, value: T): Promise<void> {
            return send("storage.set", {key, value}).then(() => undefined);
        },
        remove(key: string): Promise<void> {
            return send("storage.remove", {key}).then(() => undefined);
        },
    },
    paste(): Promise<string> {
        return send("paste").then((value) => String(value || ""));
    },
    /**
     * 通过宿主打开外链；必须等待宿主回复，否则宿主在协议白名单校验失败时
     * 插件侧无法感知（fire-and-forget 会让 await openUrl('javascript:...') 误报成功）。
     */
    openUrl(url: string): Promise<void> {
        return send("openUrl", {url}).then(() => undefined);
    },
    proxyFetch(request: ProxyFetchRequest): Promise<ProxyFetchResponse> {
        // 插件侧兜底 = 请求超时（与宿主 AbortController 同源计算，1s~60s）+ 15s 裕量。
        // 裕量覆盖宿主读取响应体、postMessage 回传的开销；兜底只在宿主真正失联时触发。
        const requestTimeout = Math.min(Math.max(Number(request?.timeoutMs) || 30000, 1), 60000);
        return send("proxyFetch", request, requestTimeout + 15000);
    },
    getTheme(): Promise<string> {
        return send("theme");
    },
    getLocale(): Promise<string> {
        return send("locale");
    },
};

window.$ctool = api;

export default api;
