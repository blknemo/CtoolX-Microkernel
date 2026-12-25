import { createApp } from "vue";
import { pinia } from "@/helper/pinia";
import platform from "@/helper/platform";
import ctool from "@/helper/plugin";
import router from "@/helper/router";
import "@/statics/style.css";
import Tool from "@/Tool.vue";
import { initPermission as initClipboardPermission } from "@/helper/clipboard";
import registry from "@/kernel/registry";

(async () => {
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
