<template>
    <div class="ctool-header">
        <div class="ctool-header-top">
            <Github />
            <div class="ctool-header-top-left">
                <div
                    v-for="name in allCategories"
                    class="ctool-header-category"
                    :class="selectedCategory === name ? `ctool-header-category-current` : ``"
                    :key="name"
                    @click="selectCategory(name)"
                >
                    {{ $t(`main_category_${name}`) }}
                </div>
            </div>
            <div class="ctool-header-top-right">
                <Align>
                    <Search/>
                    <Icon :size="18" hover @click="openTools = !openTools" name="common" :tooltip="$t(`main_tools_lists`)"/>
                    <Icon :size="18" hover @click="event.dispatch('open_plugin_manager')" name="toggle" :tooltip="$t('main_ui_plugin_manager')"/>
                </Align>
            </div>
        </div>
        <div class="ctool-header-middle">
            <div
                v-for="name in categoryTools"
                class="ctool-header-tool"
                :class="storeOperate.items.tool === name ? `ctool-header-tool-current` : ``"
                :key="name"
                @click="selectTool(name)"
            >
                <Icon v-if="storeOperate.items.tool === name" :size="14" color="var(--primary)" name="checked"/>
                <Icon v-else :size="14" color="var(--ctool-border-color)" name="unchecked"/>
                <span>{{ $t(`tool_${name}`) }}</span>
            </div>
        </div>
        <div class="ctool-header-bottom" v-if="features.length > 1">
            <div
                v-for="feature in features"
                class="ctool-header-feature"
                :class="storeOperate.items.feature === feature.name ? `ctool-header-feature-current` : ``"
                :key="`${storeOperate.items.tool}-${feature.name}`"
                @click="selectFeature(feature)"
            >
                {{ $t(`tool_${storeOperate.items.tool}_${feature.name}`) }}
            </div>
        </div>
    </div>
    <ExtendPage v-model="openTools">
        <Tools/>
    </ExtendPage>
</template>

<script setup lang="ts">
import useOperate from "@ctoolx/ui/store/operate";
import useSetting from "@ctoolx/ui/store/setting";
import {getTool, toolExists, FeatureInterface, categories, getCategory, categoryExists} from "@ctoolx/ui/config";
import Search from "../../Search.vue";
import Tools from "../../Tools.vue";
import {nextTick, watch} from "vue";
import Github from "../../Github.vue";
import event from "@ctoolx/ui/event";
import registry from "@/kernel/registry";

const storeOperate = useOperate()
const storeSetting = useSetting()

let openTools = $ref(false);
// 分类菜单由已安装插件动态带来；「常用」与原版一致放在首位，
// 但只在至少有一个已安装工具属于常用时才显示，0 插件时仍是 0 分类。
let selectedCategory = $ref(storeOperate.items.category || "")

/** 常用工具清单：只保留已安装的插件工具，顺序即用户在设置里拖拽的顺序 */
const commonTools = $computed(() => {
    void registry.version.value;
    return storeSetting.items.common.filter(name => toolExists(name));
})

const allCategories = $computed(() => {
    // 插件分类在运行时追加/注销，订阅版本号以触发分类栏实时刷新；
    // 0 插件时 categories 为空，顶部不会出现一排空菜单。
    void registry.version.value;
    const list = categories.map(({name}) => name);
    return list.length && commonTools.length ? ["common", ...list] : list;
})
// 分类随插件安装/卸载动态变化时同步选中态：
// - 首次安装插件：自动选中第一个插件带来的分类；
// - 当前分类因插件全部卸载而消失：回退到第一个仍存在的分类，或清空（0 插件）。
//
// 为什么必须用 getter 形式 watch(() => allCategories) 而不是直接 watch(allCategories)：
//   @vue-macros/reactivity-transform 会把 $computed 编译成 computed ref，并自动解包普通引用；
//   直接写 watch(allCategories) 会被编译成 watch(allCategories.value) —— 传入的是当时的数组快照，
//   Vue 无法订阅后续 computed 重算，导致首次安装插件后分类栏已出现新分类，但 selectedCategory
//   仍停留在 ""，中间工具列表一直为空。getter 形式保证 watch 订阅 computed ref 本身。
watch(() => allCategories, (list) => {
    if (list.length && !list.includes(selectedCategory)) {
        selectedCategory = list[0]
    } else if (!list.length) {
        selectedCategory = ""
    }
}, {immediate: true})
const categoryTools = $computed(() => {
    void registry.version.value;
    if (selectedCategory === "common") {
        return commonTools
    }
    if (categoryExists(selectedCategory)) {
        return getCategory(selectedCategory).tools.map(({name}) => name)
    }
    return []
})

const selectCategory = (name: string) => {
    selectedCategory = name
    let tool = ""
    if (categoryExists(name)) {
        tool = storeOperate.getCategoryLastTool(name)
    } else if (name === "common") {
        // 与原版一致：切到「常用」时优先打开最近使用过的常用工具
        for (const feature of storeOperate.getRecently()) {
            if (commonTools.includes(feature.tool.name)) {
                tool = feature.tool.name
                break
            }
        }
    }
    selectTool(tool || categoryTools[0])
}

const selectTool = (name: string) => {
    storeOperate.redirectTool(name, storeOperate.getToolLastFeature(name), selectedCategory)
}

const features = $computed(() => {
    // 订阅 registry.version：安装/卸载组内某个功能后，页签行必须立即出现或收敛
    void registry.version.value;
    return toolExists(storeOperate.items.tool) && !getTool(storeOperate.items.tool).isSimple() ? getTool(storeOperate.items.tool).features : []
})

const selectFeature = (feature: FeatureInterface) => {
    storeOperate.redirectTool(storeOperate.items.tool, feature.name, storeOperate.items.category)
}
watch(() => {
    return {
        tool: storeOperate.items.tool,
        category: storeOperate.items.category,

    }
}, ({tool, category}) => {
    if (!categoryTools.includes(tool as any)) {
        selectedCategory = category
    }
})

watch(() => {
    return {
        selectedCategory,
        tool: storeOperate.items.tool,
    }
}, async () => {
    await nextTick()
    window.dispatchEvent(new Event('resize'));
}, {immediate: true})
</script>

<style scoped>
.ctool-header-top {
    padding: 0 10px;
    height: 33px;
    box-sizing: border-box;
    display: grid;
    grid-template-columns: auto minmax(0px, 1fr) auto;
    border-bottom: solid 1px var(--ctool-border-color);
    background-color: var(--ctool-block-title-bg-color);
    overflow: hidden;
}

.ctool-header-top-left {
    display: inline-flex;
    align-items: center;
    padding-left: 5px;
    /* 分类数量增加（含运行时「插件」分类）时，窄窗口下允许横向滚动兜底，
       而不是让 grid 中间列被压成 0 后把分类文字挤成竖排单字。
       隐藏滚动条以保持原视觉，滚轮/触控板仍可横向滑动。 */
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
}
.ctool-header-top-left::-webkit-scrollbar {
    display: none;
}

.ctool-header-top-right {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
}

.ctool-header-category {
    font-size: 14px;
    display: inline-flex;
    height: 100%;
    align-items: center;
    padding: 0 .85rem;
    cursor: pointer;
    /* 关键：防止 flex 子项在窄容器里被压缩导致中文逐字换行 */
    white-space: nowrap;
    flex-shrink: 0;
}
[data-locale="en"] .ctool-header-category{
    padding: 0 .3rem;
}
.ctool-header-middle {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    line-height: 20px;
    padding: 10px 10px 5px;
}

.ctool-header-tool {
    cursor: pointer;
    font-size: 14px;
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.ctool-header-category-current {
    color: var(--ctool-primary);
    border-bottom: 2px solid var(--ctool-primary);
}

.ctool-header-category:hover {
    background-color: var(--primary-focus);
}

.ctool-header-bottom {
    box-sizing: border-box;
    font-size: 14px;
    padding: 0 10px;
    height: 26px;
    border-bottom: solid 1px var(--ctool-border-color);
    overflow: hidden;
    display: flex;
    justify-content: center;
}

.ctool-header-feature {
    display: inline-flex;
    height: 100%;
    align-items: center;
    justify-content: center;
    padding: 0 1rem;
    cursor: pointer;
}

.ctool-header-feature:hover {
    background-color: var(--primary-focus);
}

.ctool-header-feature-current {
    color: var(--ctool-primary);
    border-bottom: 2px solid var(--ctool-primary);
}

</style>
