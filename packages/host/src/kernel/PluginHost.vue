<template>
    <div class="ctool-plugin-host">
        <div v-if="!record" class="ctool-plugin-host-empty">
            插件不存在或已被禁用：{{ pluginId }}{{ feature ? ` / ${feature}` : "" }}
        </div>
        <iframe
            v-else
            ref="frame"
            :key="`${record.id}-${record.source}-${record.installedAt || 0}`"
            class="ctool-plugin-frame"
            :src="frameSrc"
            frameborder="0"
            @load="attachBridge"
        />
    </div>
</template>

<script setup lang="ts">
/**
 * 插件承载页（微内核的「进程」边界）
 *
 * 每个插件都运行在独立 iframe 中，内核不直接执行插件代码：
 *   加载 ./sandbox.html（manifest 的 sandbox.pages 声明），由宿主通过 postMessage
 *   把用户源码注入沙箱页执行，从而避免远程/动态代码触碰宿主权限。
 *
 * 生命周期：
 *   route.params.(pluginId, feature) 变化 → 解析出实际插件记录 → Vue 用 :key 重建 iframe
 *   → onUnmounted 释放旧 bridge → 新 iframe load → attachBridge 建立新 bridge 并下发 init 上下文。
 *   这样同组内切换「编码 / 解码」页签时，会加载各自的单文件 HTML，互不干扰。
 */
import {onUnmounted, watch} from "vue";
import {useRoute} from "vue-router";
import registry from "./registry";
import {createPluginBridge} from "./bridge";
// 上下文类型与契约版本来自 @ctoolx/plugin-api：init 握手时把宿主实现的契约版本一并下发
import {PLUGIN_API_VERSION, type PluginContext} from "@ctoolx/plugin-api";

const route = useRoute();
let frame = $ref<HTMLIFrameElement | null>(null);
let disposeBridge: (() => void) | null = null;

// 依赖 registry.version，确保插件启停/覆盖安装后视图能同步刷新
const pluginId = $computed(() => String(route.params.pluginId || ""));
const feature = $computed(() => String(route.params.feature || ""));
const record = $computed(() => {
    void registry.version.value;
    return registry.resolvePluginRecord(pluginId, feature || undefined);
});

/** 插件 iframe 地址：相对 tool.html 所在目录 */
const frameSrc = $computed(() => {
    if (!record) {
        return "about:blank";
    }
    return `./sandbox.html?plugin=${encodeURIComponent(record.id)}`;
});

/** 建立/重建宿主桥，并立即下发一次上下文 */
const attachBridge = () => {
    disposeBridge?.();
    disposeBridge = null;
    if (!frame || !record) {
        return;
    }
    const context: PluginContext = {
        pluginId: record.id,
        theme: (document.getElementsByTagName("html")[0].dataset.theme || "light") as PluginContext["theme"],
        locale: document.getElementsByTagName("html")[0].dataset.locale || "zh_CN",
        source: record.source,
        apiVersion: PLUGIN_API_VERSION,
    };
    disposeBridge = createPluginBridge(frame, context, record.sourceCode);
};

// 插件被禁用或删除时 record 变为 undefined，iframe 会被 Vue 卸载；
// 此时主动释放 bridge 监听，避免 listener 一直挂到整个 tool.html 页面关闭。
watch([() => registry.version.value, () => pluginId, () => feature], () => {
    if (!record) {
        disposeBridge?.();
        disposeBridge = null;
    }
});

// 主题切换时重建桥，让插件能拿到最新的 theme 上下文
watch(
    () => document.getElementsByTagName("html")[0].dataset.theme,
    () => attachBridge(),
);

onUnmounted(() => {
    disposeBridge?.();
    disposeBridge = null;
});
</script>

<style>
.ctool-plugin-host {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
}

.ctool-plugin-frame {
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
    background: transparent;
}

.ctool-plugin-host-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    font-size: 14px;
    opacity: 0.7;
}
</style>
