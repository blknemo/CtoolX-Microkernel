<template>
    <div :style="`height:${height}`" class="ctool-height-resize" v-if="slotHeight > 0">
        <slot :height="slotHeight" :small="small" :large="large"></slot>
    </div>
</template>
<script setup lang="ts">
import event, { getMainOperateHeight } from "@/event";
import { onMounted, PropType, onUnmounted, watch, nextTick, onUpdated } from "vue";
import { debounce } from "lodash";
const props = defineProps({
    append: {
        type: Array as PropType<string[]>,
        default: [],
    },
    reduce: {
        type: Number,
        default: 0,
    },
    fatherHeight: {
        type: Number,
        default: 0,
    },
    remove: {
        type: Array as PropType<string[]>,
        default: [],
    },
    ignore: {
        type: Boolean,
        default: false,
    },
});

let height = $ref("auto");
let slotHeight = $ref(0);

// 上下布局高度
// small Math.min(160, Math.ceil(height * 0.4))
// large height - small
let small = $ref(100);
let large = $ref(100);

const emit = defineEmits<{ (e: "resize", height: number): void }>();

const getAbsoluteHeight = (select: string) => {
    let el = document.querySelector<HTMLElement>(select);
    if (!el) {
        return 0;
    }
    let styles = window.getComputedStyle(el);
    return Math.ceil(el.offsetHeight + parseFloat(styles["marginTop"]) + parseFloat(styles["marginBottom"]));
};

/**
 * 实际高度计算（同步、无定时器与缓存依赖）。
 * 为什么挂载时直接读实时高度而非模块级缓存：
 *   sandbox iframe 可能在 event 模块加载后才完成布局，缓存值会停在 0；
 *   隐藏/后台 iframe 的布局变化还未必触发 resize，缓存值将永久过期，
 *   使根模板 v-if="slotHeight > 0" 恒为 false（白屏）。
 *   实时读取 getMainOperateHeight() 让首屏挂载自洽；后续常规尺寸变化仍走 300ms debounce 合并。
 */
const computeHeight = function () {
    let current: number = props.fatherHeight || getMainOperateHeight();
    // 当前内核没有默认扣除块，仅按插件通过 append 声明的块扣除；remove 保留用于剔除 append 项
    const filterBlock = (props.append || []).filter(item => !props.remove.includes(item));
    for (let block of filterBlock) {
        current = current - getAbsoluteHeight(block);
    }
    if (props.reduce > 0) {
        current = current - props.reduce;
    }
    if (!props.ignore) {
        height = `${current}px`;
    }
    slotHeight = current;
    small = Math.min(160, Math.ceil(current * 0.4));
    large = current - small;
    emit("resize", current);
    event.dispatch("component_resize");
};
const resize = debounce(computeHeight, 300);

const windowResize = async () => {
    await nextTick();
    // 首屏还没拿到有效高度时同步计算，绕过 debounce 定时器；稳态仍用 debounce 合并抖动
    if (slotHeight <= 0) {
        computeHeight();
    } else {
        resize();
    }
};
onMounted(() => {
    event.addListener("window_height_resize", windowResize);
    // 首次挂载同步算一次，保证首屏立即可见（不等待 300ms）
    computeHeight();
});
onUnmounted(() => {
    event.removeListener("window_height_resize", windowResize);
});
onUpdated(() => {
    windowResize();
});

watch(() => {
    return {
        append: props.append,
        ignore: props.ignore,
        reduce: props.reduce,
        remove: props.remove,
        fatherHeight: props.fatherHeight,
    };
}, windowResize);
</script>
<style>
.ctool-height-resize {
    width: 100%;
}
</style>
