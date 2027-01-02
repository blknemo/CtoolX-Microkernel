<template>
    <Align direction="vertical">
        <Card :title="$t('main_common_tool')">
            <Draggable v-model="selected" class="ctool-common-tool-draggable" group="tool">
                <Button :type="'dotted'" v-for="name in selected">{{ $t(`tool_${name}`) }}</Button>
            </Draggable>
            <template #extra>
                <Button type="primary" size="small" @click="reset">{{ $t('main_ui_reset') }}</Button>
            </template>
        </Card>

        <Card :title="$t('main_unselected_tool')">
            <Draggable v-model="unselected" class="ctool-common-tool-draggable" group="tool">
                <Button :type="'dotted'" v-for="name in unselected">{{ $t(`tool_${name}`) }}</Button>
            </Draggable>
            <template #extra>
                {{ $t('main_common_drag') }}
            </template>
        </Card>
    </Align>
</template>

<script setup lang="ts">
import useSetting from "@ctoolx/ui/store/setting"
import {tools, toolExists, ToolType} from "@ctoolx/ui/config"
import {watch} from "vue"
import {VueDraggableNext as Draggable} from 'vue-draggable-next'

const storeSetting = useSetting()

// 微内核里「常用」可能包含尚未安装的默认工具：拖拽面板只展示已安装项，
// 未安装项暂存在 pending 中，等用户安装后会自动回到常用列表，不被拖拽操作误删。
let pending = storeSetting.items.common.filter(name => !toolExists(name));

let selected = $ref<ToolType[]>(storeSetting.items.common.filter(name => toolExists(name)))

let unselected = $ref<ToolType[]>(tools.filter((item) => {
    return !selected.includes(item.name)
}).map(({name}) => name))

watch(() => selected, (value) => {
    storeSetting.save('common', [...value, ...pending])
})
const reset = () => {
    storeSetting.save('common', [])
    pending = storeSetting.items.common.filter(name => !toolExists(name));
    selected = storeSetting.items.common.filter(name => toolExists(name))
    unselected = tools.filter((item) => {
        return !selected.includes(item.name)
    }).map(({name}) => name)
}
</script>

<style scoped>
.ctool-common-tool-draggable {
    display: grid;
    grid-template-columns: repeat(auto-fill, 125px);
    gap: 5px;
    justify-content: center;
}
</style>
