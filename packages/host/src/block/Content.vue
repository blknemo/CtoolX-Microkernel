<template>
    <div class="ctool-content">
        <div class="ctool-main-tool">
            <router-view v-if="is"/>
        </div>
    </div>
    <ExtendPage v-model="openSetting">
        <Setting/>
    </ExtendPage>
    <!-- 插件管理页与其他扩展页互斥：不设 disable-replace，打开时会自动关闭设置页等页面，避免两页重叠 -->
    <ExtendPage v-model="openPluginManager">
        <PluginManager/>
    </ExtendPage>
    <Modal :title="$t('main_ui_prompt')" v-model="pwaUpdate" width="500">
        <Align :horizontal="'center'" top="15" bottom="15">
            {{ $t(`main_new_version_found`) }}
        </Align>
        <template #footer>
            <Button type="primary" long @click="pwaUpdate = false;pwaUpdater?.()" :text="$t(`main_ui_reload`)"/>
        </template>
    </Modal>
</template>

<script setup lang="ts">
import {useRouter} from 'vue-router'
import {onMounted} from 'vue'
import {report} from '@ctoolx/ui/helper/stat'
import {RouteMeta} from '@ctoolx/ui/types'
import {categoryExists, getTool, toolExists} from '@ctoolx/ui/config'
import useOperate from '@ctoolx/ui/store/operate'
import event from "@ctoolx/ui/event";
import registry from "@/kernel/registry";
import Setting from "@/block/Setting.vue"
import PluginManager from "@/block/PluginManager.vue"

const operate = useOperate()
const router = useRouter()
let pwaUpdate = $ref(false)
let pwaUpdater = $ref<(() => void) | null>(null)
let is = $ref(false)

onMounted(() => {
    window.dispatchEvent(new Event('resize'));
    // pwa 更新检测事件
    window.addEventListener('ctool_service_worker_update', (event: any) => {
        pwaUpdate = true
        pwaUpdater = event.detail.update
    })
})

// 打开设置页面
let openSetting = $ref(false)

event.addListener('open_setting', () => {
    openSetting = !openSetting
})

// 打开插件管理面板（微内核入口）
let openPluginManager = $ref(false)
event.addListener('open_plugin_manager', (e?: Event) => {
    // 顶部图标走 toggle；零工具空态引导传 {force:true} 强制打开，避免刷新页面时把已打开的插件库误关掉
    const force = (e as CustomEvent | undefined)?.detail?.force === true
    openPluginManager = force ? true : !openPluginManager
})

router.beforeResolve((to) => {
    is = false
    const meta = to.meta as RouteMeta
    // 【微内核路由守卫】
    // 插件路由由 registry.initialize() 通过 router.addRoute 动态加入，meta.type 为 "plugin"。
    // URL 为 /tool/plugin/:pluginId/:feature?，其中 pluginId 是工具组名（manifest.tool），
    // feature 是组内功能名（多页签时必填）。这里把它映射成 operate.access 需要的
    // (tool, feature, category) 三元组，复用「最近使用 / 分类记忆 / 面包屑」等既有逻辑，
    // 并通过 registry.resolvePluginRecord 校验对应插件是否仍启用或存在，避免访问已卸载插件时白屏。
    if ((meta as any).type === "plugin") {
        const tool = String(to.params.pluginId || "")
        const toolObj = toolExists(tool) ? getTool(tool as any) : null
        const category = toolObj ? toolObj.firstCategory().name : ""
        const requested = to.params.feature ? String(to.params.feature) : ""
        // 兼容组内功能数量变化：
        //   - 单功能 → 多页签：旧 URL /tool/plugin/<tool> 自动规范化到首个功能路由
        //   - 多页签 → 单功能：已卸载的 /tool/plugin/<tool>/<feature> 自动回退到 /tool/plugin/<tool>
        const feature = requested && toolObj?.existFeature(requested) ? requested : (toolObj ? toolObj.firstFeature().name : "")
        if (!toolObj || !category || !feature || !registry.resolvePluginRecord(tool, feature) || !operate.access(tool, feature, category)) {
            is = true
            return false
        }
        const canonical = toolObj.isSimple() ? "" : feature
        if (requested !== canonical) {
            is = true
            router.replace({path: canonical ? `/tool/plugin/${tool}/${canonical}` : `/tool/plugin/${tool}`, query: to.query})
            return false
        }
        report({_t: "tool", _c: category, _n: tool, _f: feature, _p: to.name || ""})
    } else if (meta.type === "tool") {
        const queryCategory = to.query.category?.toString() || ""
        const category = categoryExists(queryCategory) ? queryCategory : getTool(meta.tool).firstCategory().name
        if (!operate.access(meta.tool, meta.feature, category)) {
            is = true
            return false
        }
        report({_t: meta.type, _c: category, _n: meta.tool, _f: meta.feature, _p: to.name || ""})
    } else {
        report({_t: meta.type, _p: to.name || ""})
    }
})

router.afterEach(() => {
    is = true
})

</script>
<style>
.ctool-content {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: 5px;
    overflow: hidden;
}

.ctool-main-tool {
    width: 100%;
    height: 100%;
}
</style>
