/**
 * 插件版 @/helper/proxy 兼容层（在线能力桥）
 *
 * 背景：
 *   原版 helper/proxy.ts 直接创建 axios 实例，在 Web 端通过 ctool.dev/api/proxy 转发，
 *   在扩展端依靠 manifest.host_permissions 绕过 CORS。插件运行在 sandbox.html 的
 *   不透明源 iframe 中，既没有扩展 host 权限，也不能访问 chrome.*，直接请求
 *   armconverter.com / api.jdoodle.com 会被 CORS 拦截。
 *
 * 方案：
 *   保留真实 axios 实例及其拦截器/AxiosError 语义（code-run 依赖 instanceof AxiosError
 *   与 error.response.data），只替换底层 adapter：把请求序列化后交给 window.$ctool.proxyFetch，
 *   由宿主按 proxy.domains ∩ manifest.host_permissions 白名单代发，再把响应还原成
 *   AxiosResponse / AxiosError。插件源码因此一行不改，内核也不用把工具域名写进业务代码。
 *
 * 代理设置：
 *   若用户在设置页开启了「网络请求代理」，由宿主 bridge.ts 统一加 Ctool-Proxy-Url 头，
 *   插件侧无需关心，也不会因读不到宿主设置而误抛错。
 */
import _axios, {AxiosError, AxiosHeaders} from "axios";
import qs from "qs";

interface ProxyFetchBridge {
    proxyFetch?: (request: {
        url: string;
        method?: string;
        headers?: Record<string, string>;
        body?: string;
    }) => Promise<{
        ok: boolean;
        status: number;
        statusText: string;
        headers: Record<string, string>;
        body: string;
    }>;
}

const bridge = (): ProxyFetchBridge => (window as any).$ctool || {};

/** 把 axios config.data 序列化为可经 postMessage 传递的字符串 */
const serializeBody = (data: any, headers: AxiosHeaders): string | undefined => {
    if (data === undefined || data === null) {
        return undefined;
    }
    if (typeof data === "string") {
        return data;
    }
    if (data instanceof URLSearchParams) {
        headers.set("Content-Type", headers.get("Content-Type") || "application/x-www-form-urlencoded;charset=utf-8");
        return data.toString();
    }
    if (typeof Blob !== "undefined" && data instanceof Blob) {
        throw new Error("插件代请求暂不支持 Blob 请求体，请改为 JSON 或文本");
    }
    headers.set("Content-Type", headers.get("Content-Type") || "application/json;charset=utf-8");
    return JSON.stringify(data);
};

/** 按响应头解析 JSON，失败时保留原始文本，避免工具侧拿到不可读对象 */
const parseBody = (text: string, headers: Record<string, string>): any => {
    const contentType = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === "content-type")?.[1] || "";
    if (!/json/i.test(contentType)) {
        return text;
    }
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
};

export const axios = () => {
    return _axios.create({
        adapter: async (config) => {
            const api = bridge().proxyFetch;
            if (!api) {
                throw new Error("当前插件容器不支持跨域代请求（window.$ctool.proxyFetch 不可用）");
            }
            const method = String(config.method || "get").toUpperCase();
            const headers = new AxiosHeaders(config.headers);
            let url = config.url || "";
            if (config.params) {
                const connector = url.includes("?") ? "&" : "?";
                url += connector + qs.stringify(config.params);
            }
            const body = serializeBody(config.data, headers);
            const plainHeaders: Record<string, string> = {};
            const methodGroups = new Set(["common", "get", "post", "put", "patch", "delete", "head", "options"]);
            headers.forEach((value, key) => {
                if (typeof value === "string" && !methodGroups.has(key.toLowerCase())) {
                    plainHeaders[key] = value;
                }
            });

            let result: Awaited<ReturnType<ProxyFetchBridge["proxyFetch"]>>;
            try {
                result = await api({url, method, headers: plainHeaders, body});
            } catch (e) {
                throw new AxiosError(
                    (e as Error)?.message || "插件代请求失败",
                    "ERR_BAD_REQUEST",
                    config,
                    null,
                );
            }

            const data = parseBody(result.body, result.headers);
            const response = {
                data,
                status: result.status,
                statusText: result.statusText,
                headers: result.headers,
                config,
                request: null,
            };
            if (!result.ok) {
                throw new AxiosError(
                    `Request failed with status code ${result.status}`,
                    result.status >= 500 ? "ERR_BAD_RESPONSE" : "ERR_BAD_REQUEST",
                    config,
                    null,
                    response,
                );
            }
            return response;
        },
    });
};

export default axios;
