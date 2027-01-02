<template>
    <Align direction="vertical">
        <Card v-if="commonTools.length" :title="$t(`main_category_common`)">
            <Align>
                <Button type="dotted" :size="size" @click="selectTool(name)" v-for="name in commonTools">
                    {{ $t(`tool_${name}`) }}
                </Button>
            </Align>
            <template #extra>
                <Button type="primary" :text="$t('main_ui_setting')" @click="openCommon = true" size="small"/>
            </template>
        </Card>
        <Card :title="$t(`main_recently_use`)">
            <Align>
                <Button type="dotted" :size="size" @click="selectTool(item.tool.name,undefined,item.name)" v-for="item in recently">
                    {{ `${$t(`tool_${item.tool.name}`)}${item.tool.isSimple() ? `` : ` - ${$t(`tool_${item.tool.name}_${item.name}`)}`}` }}
                </Button>
            </Align>
        </Card>
        <Card :title="$t(`main_category_${cate.name}`)" v-for="cate in categories" v-show="cate.tools.length">
            <Align>
                <template v-for="tool in cate.tools">
                    <Button type="dotted" :size="size" @click="selectTool(tool.name,cate,item.name)" v-for="item in tool.features">
                        {{ `${$t(`tool_${item.tool.name}`)}${item.tool.isSimple() ? `` : ` - ${$t(`tool_${item.tool.name}_${item.name}`)}`}` }}
                    </Button>
                </template>
            </Align>
        </Card>
        <ExtendPage v-model="openCommon" disable-replace>
            <Common/>
        </ExtendPage>
    </Align>
</template>
<script setup lang="ts">
import useOperate from "@ctoolx/ui/store/operate";
import useSetting from "@ctoolx/ui/store/setting";
import {categories, toolExists, CategoryInterface, ToolType, FeatureInterface, FeatureType} from "@ctoolx/ui/config"
import Common from "./Common.vue";
import {ComponentSizeType} from "@ctoolx/ui/types";
import registry from "@/kernel/registry";

const operate = useOperate()
// 【微内核最小改动 · 版本订阅】
// 本组件从 ctool-config 读取 categories / tools 来渲染工具列表，但这两个容器是普通数组，
// 插件通过 registerRuntimeTool 运行时写入时不会触发 Vue 更新。
// 读取一次 registry.version.value 即可把本组件的计算逻辑绑定到插件变更事件上；
// 这样内置工具列表的代码一行都不用改，就获得了「插件实时出现在分类里」的能力。
void registry.version.value
const setting = useSetting()
let openCommon = $ref(false)

/** 常用工具只显示已安装的插件，顺序随用户拖拽顺序 */
const commonTools = $computed(() => {
    void registry.version.value;
    return setting.items.common.filter(name => toolExists(name))
})

const size: ComponentSizeType = "default"

const selectTool = (tool: ToolType, category?: CategoryInterface, feature?: FeatureType) => {
    operate.redirectTool(tool, feature ? feature : operate.getToolLastFeature(tool), category ? category.name : "")
}

const recently: FeatureInterface[] = $computed(() => {
    return operate.getRecently().slice(0, 10)
})
</script>
