<template>
    <!-- 插件轻量编辑器：插件沙箱不加载 ~10MB 的 monaco-editor，用原生 textarea 兜底 -->
    <div class="ctool-compat-editor" :style="{ height: cssHeight }">
        <!-- 原版 Editor.vue 的默认插槽承载语言选择/格式化按钮等工具栏，必须透传，否则这些插件会只剩一个光秃秃的输入框 -->
        <div class="ctool-compat-editor-tools"><slot /></div>
        <textarea
            v-model="modelValue"
            class="ctool-compat-editor-area"
            :placeholder="props.placeholder"
            :readonly="props.readonly"
            spellcheck="false"
        ></textarea>
    </div>
</template>

<script lang="ts" setup>
import { computed } from "vue";

/** 与 monaco Editor.vue 的常用 props 对齐，保证原版工具模板无需修改 */
const props = withDefaults(defineProps<{
    height?: string | number;
    lang?: string;
    placeholder?: string;
    readonly?: boolean;
    modelValue?: string;
    disableBorder?: boolean;
    size?: string;
}>(), {
    lang: "text",
    placeholder: "",
    readonly: false,
    modelValue: "",
});

// 兼容数值(320)与带单位字符串("320px")两种传法，避免拼出 "320pxpx"
const cssHeight = computed(() => {
    const h = props.height;
    if (h === undefined || h === null || h === "") return "100%";
    return typeof h === "number" ? `${h}px` : String(h);
});

const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
const modelValue = computed({
    get: () => props.modelValue ?? "",
    set: (v: string) => emit("update:modelValue", v),
});
</script>

<style>
.ctool-compat-editor { width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 5px; }
.ctool-compat-editor-tools:empty { display: none; }
.ctool-compat-editor-area {
    width: 100%; flex: 1; min-height: 80px;
    box-sizing: border-box; resize: none;
    padding: 8px; border: 1px solid var(--ctool-border-color, #dcdfe6);
    border-radius: 4px; background: var(--ctool-bg-color, #fff);
    color: var(--ctool-text-color, #303133);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px; line-height: 1.5;
}
</style>
