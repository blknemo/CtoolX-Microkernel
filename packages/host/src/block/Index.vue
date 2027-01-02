<script setup lang="ts">
import useOperate from "@ctoolx/ui/store/operate"
import {getCategory, categoryExists, toolExists, tools} from "@ctoolx/ui/config";
import useSetting from "@ctoolx/ui/store/setting";
import event from "@ctoolx/ui/event";
import {onMounted} from "vue";

const operate = useOperate()

// 获取跳转参数 优先级: 最近使用 / 分类最近 / 分类第一个 / 常用第一个 / 工具第一个
const init = () => {
    let redirect = {
        tool: operate.items.tool || "",
        category: operate.items.category || "",
        feature: operate.items.feature || ""
    }

    // 最近使用
    if (toolExists(redirect.tool)) {
        return redirect
    }

    // 分类最近 / 分类第一个
    if (categoryExists(redirect.category)) {
        redirect.tool = operate.getCategoryLastTool(redirect.category)
        if (!redirect.tool) {
            // 真微内核空态：分类可能存在但尚无任何已安装插件，firstTool() 会返回 undefined
            const category = getCategory(redirect.category)
            redirect.tool = category.tools.length ? category.firstTool().name : ""
        }
        if (toolExists(redirect.tool)) {
            return redirect
        }
    }

    // 常用第一个
    redirect.tool = useSetting().items.common.filter(item => toolExists(item))[0] || ""
    if (toolExists(redirect.tool)) {
        return redirect
    }

    // 真微内核空态：tools 可能为空（0 内置工具且尚未安装任何插件），
    // 不能无条件读 tools[0].name，否则首屏直接抛 Cannot read properties of undefined (reading 'name')。
    redirect.tool = tools.length ? tools[0].name : ""

    return redirect
}

onMounted(() => {
    const {tool, feature, category} = init()
    if (!tool) {
        // 零工具时直接打开插件库面板，引导用户配置目录并按需安装，而不是跳进空工具页
        event.dispatch('open_plugin_manager', {force: true})
        return
    }
    operate.redirectTool(tool, feature, category)
})
</script>
<template>
    <HeightResize />
</template>
