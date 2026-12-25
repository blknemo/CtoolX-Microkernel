/**
 * Ctool 工具 → 独立插件的兼容运行时入口。
 *
 * 设计目标：
 *   原版 74 个功能组件的源码一行不改，通过 Vite 单独打包成自包含单文件 HTML 后，
 *   仍能获得与在 Ctool 主程序里一致的 $t / $copy / $error、全局 UI 组件、row 指令、
 *   pinia 状态与 vue-router 路由上下文。
 *
 * 数据流：
 *   宿主(bridge.ts) → postMessage → sandbox.html → new Function(插件 HTML 内联脚本)
 *   → mountTool() → 挂载原版工具 Vue 组件 → 需要扩展能力时经 window.$ctool 反向请求宿主。
 *
 * 边界：
 *   本文件只参与 tools-builder 的插件打包，不进入内核扩展主包；
 *   插件拿不到 chrome.*，所有特权操作只能走 $ctool 白名单桥。
 */
import { createApp, defineComponent, h, Suspense, type Component } from "vue";
import { createRouter, createMemoryHistory } from "vue-router";
import { pinia } from "@/helper/pinia";
import { registerRuntimeTool } from "@/config";
// 通过 @/compat-register 虚拟说明符由构建器按 manifest.needs.serialize 选择注册表，
// 避免相对路径被解析后无法命中 alias（原 ./compat-register 导致 serialize 组件始终未注册）。
import registerComponents from "@/compat-register";
import rowDirective from "@/directive/row";
// 全局样式（原版 tool.ts 同样引入），保证插件中的 Ctool UI 组件外观一致
import "@/statics/style.css";
import { hydrateStorage } from "./compat-storage";

export interface ToolPluginMeta {
    id: string;
    tool: string;
    feature: string;
    directory: string;
    nameZh: string;
    nameEn: string;
    categories: string[];
}

/** 语言字典：zh_CN / en 合并了 Ctool 主语言包 + 本工具私有语言包 */
export interface ToolLocaleDict {
    zh_CN: Record<string, string>;
    en: Record<string, string>;
}

const bridge = (): any => (window as any).$ctool || {};

/** 占位符替换：兼容 Ctool 的 {0} / {1} 位置参数与 {name} 命名参数 */
const interpolate = (message: string, values?: Record<string, any> | any[]): string => {
    if (!values) return message;
    return message.replace(/\{([^}]+)\}/g, (match, key: string) => {
        if (Array.isArray(values)) {
            const index = Number(key);
            return Number.isInteger(index) && index >= 0 && index < values.length
                ? String(values[index])
                : match;
        }
        return key in values ? String(values[key]) : match;
    });
};

/** 根据宿主当前语言构造 $t；找不到键时回退英文、再回退键名，避免界面出现 main_xxx 裸 key */
const createTranslator = (dict: ToolLocaleDict) => {
    const locale = () => {
        const current = bridge().getLocale?.();
        return current === "en" || navigator.language?.toLowerCase().startsWith("en") ? "en" : "zh_CN";
    };
    return (key: string, values?: Record<string, any> | any[]): string => {
        // 与原版 @/i18n/index.ts 一致：main_locale 是「当前语言代码」查询键而非文案键
        if (key === "main_locale") return locale();
        const l = locale();
        const message = dict[l]?.[key] ?? dict.zh_CN?.[key] ?? dict.en?.[key] ?? key;
        return interpolate(message, values);
    };
};

const createCopy = (t: (key: string, values?: any) => string) => (text: string) => {
    void bridge().copy?.(text);
    void bridge().notify?.(t("main_ui_copy_text_ok") || "已复制", "success");
};
const createError = (t: (key: string, values?: any) => string) => (err: any, isI18n = true) => {
    const message = err instanceof Error ? err.message : String(err);
    return isI18n ? t("main_ui_error", [message]) : message;
};

// 部分原版工具在模块顶层（import 阶段）就调用 $t(...)，例如 json/define.ts 的选项定义，
// 早于 mountTool() 执行。构建器把当前插件的语言字典注入 window.__CTOOLX_LOCALE__，
// 这里在 compat 模块加载时先装好全局垫片，保证模块顶层调用也能拿到真实文案。
const bootstrapDict: ToolLocaleDict = (window as any).__CTOOLX_LOCALE__ || { zh_CN: {}, en: {} };
(window as any).$t = createTranslator(bootstrapDict);
(window as any).$copy = createCopy((window as any).$t);
(window as any).$error = createError((window as any).$t);

/** 给不透明源沙箱补上剪贴板与外链打开能力，均转发到宿主白名单桥 */
const patchBrowserApis = () => {
    try {
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
                writeText: async (text: string) => {
                    await bridge().copy?.(text);
                },
                readText: async () => {
                    return (await bridge().paste?.()) || "";
                },
            },
        });
    } catch (e) {
        console.warn("[ctool-plugin-compat] 剪贴板垫片注入失败:", e);
    }
    try {
        window.open = ((url?: string | URL) => {
            if (url) void bridge().openUrl?.(String(url));
            return null;
        }) as typeof window.open;
    } catch (e) {
        console.warn("[ctool-plugin-compat] window.open 垫片注入失败:", e);
    }
};

/**
 * 挂载一个原版 Ctool 工具组件为独立插件。
 * @param Component 原版工具 Vue SFC（构建期由 Vite 静态导入）
 * @param meta 插件元数据（id / 分类 / 名称等）
 * @param dict 该工具自用 + 主程序公共语言包
 */
export const mountTool = async (
    Component: Component,
    meta: ToolPluginMeta,
    dict: ToolLocaleDict,
): Promise<void> => {
    // 1) 先等宿主下发本插件的持久化数据，再初始化 pinia store 与工具组件（否则读不到历史记录）
    patchBrowserApis();
    await hydrateStorage();

    // 2) 把当前插件注册进 ctool-config 运行时容器，使 useOperate / useAction 中的
    //    toolExists(meta.id) / getTool(meta.id) 与原版行为一致
    const category = meta.categories[0] || "plugin";
    // 功能名固定 "default"，与宿主 registry.ts 的 registerRuntimeTool 保持一致
    registerRuntimeTool(meta.id, category, "default");

    // 3) 内存路由：useAction.initialize 依赖 useRoute().query，这里给一个等价的最小路由上下文
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: "/:pathMatch(.*)*", name: "plugin", component: { render: () => h("div") } }],
    });
    await router.push({
        path: `/tool/${meta.directory}`,
        query: { category, pluginId: meta.id },
    });
    await router.isReady();

    const $t = createTranslator(dict);
    const $copy = createCopy($t);
    const $error = createError($t);

    // 原版 Ctool 的 Tool.vue 用 <Suspense> 包裹整棵组件树，因为 74 个工具普遍在
    // <script setup> 顶层 `await initialize(...)`（async setup）。Vue 3 对没有 Suspense
    // 边界的 async setup 组件只会渲染一个空注释 <!---->，即使 Promise 已 resolve 也不显示内容。
    // 因此插件根节点必须显式提供 Suspense，否则沙箱里表现为「挂载成功但页面全白」。
    const PluginRoot = defineComponent({
        name: "CtoolPluginRoot",
        setup() {
            return () =>
                h(
                    Suspense,
                    null,
                    {
                        default: () => h(Component),
                        fallback: () => h("div", { style: "padding:12px;opacity:.6;font-size:13px;" }, "加载中..."),
                    },
                );
        },
    });
    const app = createApp(PluginRoot);
    app.use(pinia).use(router);
    registerComponents(app);
    rowDirective(app);
    // 与原版 @/helper/plugin 保持一致的全局属性签名
    app.config.globalProperties.$t = $t;
    app.config.globalProperties.$copy = $copy;
    app.config.globalProperties.$error = $error;
    (window as any).$t = $t;
    (window as any).$copy = $copy;
    (window as any).$error = $error;

    app.mount("#app");
};
