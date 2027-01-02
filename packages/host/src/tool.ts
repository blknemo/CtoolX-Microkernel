import { createApp } from "vue";
import { pinia } from "@ctoolx/ui/helper/pinia";
import platform from "@ctoolx/ui/helper/platform";
import ctool from "@ctoolx/ui/helper/plugin";
import router from "@/helper/router";
import "@ctoolx/ui/statics/style.css";
import Tool from "@/Tool.vue";
import { initPermission as initClipboardPermission } from "@ctoolx/ui/helper/clipboard";
import registry from "@/kernel/registry";
// 平台运行时注入：@ctoolx/ui 的 platform 单例默认是 web 兜底，
// 宿主在这里探测 adapter 平台（chrome/edge/firefox/utools/tauri）并覆盖之。
// 必须先于任何使用 platform 的初始化（clipboard 权限检测会按平台分支）。
import {hostRuntime} from "@/helper/platform/runtime";

(async () => {
    if (hostRuntime) {
        platform.setRuntime(hostRuntime);
    }
    await initClipboardPermission();
    // 微内核初始化：加载持久化插件、注册动态路由并把插件工具并入 Ctool 清单。
    // 必须在 app.use(router) 之前完成，保证首次渲染时插件路由已经存在。
    await registry.initialize(router);
    if (document.body.clientWidth > 850 || platform.isUtools() || platform.isWeb() || platform.isDesktop()) {
        const page = document.getElementById("ctool");
        if (page) {
            page.style.width = "auto";
            page.style.height = "auto";
        }
    }
    const app = createApp(Tool);
    app.use(pinia).use(router).use(ctool).mount("#app");
})();
