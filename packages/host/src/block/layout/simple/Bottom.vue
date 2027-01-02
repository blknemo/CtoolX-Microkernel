<template>
    <div class="ctool-bottom">
        <span style="font-size: 13px;font-weight: bold;cursor: pointer;" @click="openTools = !openTools">{{ $t(`main_category_common`) }}:</span>
        <div class="ctool-bottom-tools">
            <div
                v-for="tool in tools"
                class="ctool-bottom-tools-item"
                :class="storeOperate.items.tool === tool.name ? `ctool-bottom-tools-item-current` : ``"
                @click="redirectTool(tool.name)"
            >
                {{ $t(`tool_${tool.name}`) }}
            </div>
        </div>
    </div>
    <ExtendPage v-model="openTools">
        <Tools/>
    </ExtendPage>
</template>

<script setup lang="ts">
import useSetting from "@ctoolx/ui/store/setting";
import Tools from "../../Tools.vue";
import {getTool, toolExists} from "@ctoolx/ui/config";
import registry from "@/kernel/registry";
import useOperate from "@ctoolx/ui/store/operate";

const storeSetting = useSetting()
const storeOperate = useOperate()
let openTools = $ref(false);

const tools = $computed(() => {
    // 【微内核最小改动 · 版本订阅】
    // ctool-config 的 tools / categories 是普通数组，不是 Vue 响应式数据；
    // 插件启停后 applyAll() 会直接增删这些数组，Vue 不会自动感知。
    // 因此这里显式读一次 registry.version.value（单调递增的 ref），把本 computed
    // 挂到「插件注册表变更」这条响应式依赖上，分类栏/常用工具才能即时刷新。
    // 用 filter(toolExists) 兜底：用户可能把已卸载插件留在常用工具配置里，避免 getTool 返回 undefined。
    void registry.version.value;
    return storeSetting.items.common.filter(name => toolExists(name)).map(name => {
        return getTool(name)
    })
})

const redirectTool = (tool: string) => storeOperate.redirectTool(tool)
</script>

<style scoped>
.ctool-bottom {
    height: 33px;
    box-sizing: border-box;
    padding: 0 10px 0 5px;
    display: grid;
    column-gap: 5px;
    grid-template-columns: auto minmax(0px, 1fr);
    align-items: center;
    border-top: 1px var(--ctool-border-color) solid;
    background-color: var(--ctool-block-title-bg-color);
    overflow: hidden;
}

.ctool-bottom-tools {
    height: 33px;
}

.ctool-bottom-tools-item {
    line-height: 33px;
    height: 33px;
    font-size: 13px;
    display: inline-block;
    padding: 0 5px;
    cursor: pointer;
    border-left: 1px var(--ctool-border-color) solid;
    user-select: none;
}

.ctool-bottom-tools-item:first-child {
    border-left: none;
}
.ctool-bottom-tools-item-current{
    color: var(--ctool-primary);
}
.ctool-bottom-tools-item:hover {
    color: var(--ctool-primary);
}
</style>
