<template>
    <Card :title="$t('main_ui_plugin_manager')" height="100%" padding="12px">
        <div class="ctool-pm">
            <!-- 双页签：插件库（按需安装） / 我的插件（已安装 + 手写 + 导入导出） -->
            <div class="ctool-pm-tabs">
                <button class="ctool-pm-tab" :class="{active: tab === 'library'}" @click="tab = 'library'">
                    {{ $t('main_ui_plugin_library') }} <span class="ctool-pm-count">{{ catalogPlugins.length }}</span>
                </button>
                <button class="ctool-pm-tab" :class="{active: tab === 'mine'}" @click="tab = 'mine'">
                    {{ $t('main_ui_plugin_mine') }} <span class="ctool-pm-count">{{ pluginRows.length }}</span>
                </button>
                <span class="ctool-pm-spacer"/>
                <Button size="small" :text="$t('main_ui_plugin_help')" @click="showHelp = !showHelp"/>
            </div>

            <!-- 内嵌使用说明：首次进入（未安装任何插件）时默认展开 -->
            <div v-if="showHelp" class="ctool-pm-section ctool-pm-help">
                <div class="ctool-pm-section-title">{{ $t('main_ui_plugin_help') }}</div>
                <ol class="ctool-pm-help-list">
                    <li v-for="key in HELP_KEYS" :key="key">{{ $t(key) }}</li>
                </ol>
                <div class="ctool-pm-import-hint">{{ $t('main_ui_plugin_tip') }}</div>
            </div>

            <!-- ==================== 插件库：按需安装 ==================== -->
            <div v-if="tab === 'library'" class="ctool-pm-library">
                <div class="ctool-pm-toolbar">
                    <input v-model="catalogUrlInput" class="ctool-pm-input ctool-pm-url" :placeholder="$t('main_ui_plugin_catalog_url')"/>
                    <Button size="small" type="primary" :text="$t('main_ui_plugin_catalog_refresh')" @click="loadCatalog(true)"/>
                    <span class="ctool-pm-spacer"/>
                    <input v-model="searchText" class="ctool-pm-input ctool-pm-search" :placeholder="$t('main_ui_plugin_search')"/>
                    <select v-model="categoryFilter" class="ctool-pm-input ctool-pm-select">
                        <option value="">{{ $t('main_ui_plugin_all_categories') }}</option>
                        <option v-for="cate in catalogCategories" :key="cate" :value="cate">{{ categoryLabel(cate) }}</option>
                    </select>
                </div>
                <div class="ctool-pm-import-hint">{{ $t('main_ui_plugin_catalog_hint') }}</div>

                <!-- 批量选择：支持多选 / 全选当前筛选后一次安装 -->
                <div v-if="!loading && !catalogError && catalogPlugins.length" class="ctool-pm-batch">
                    <label class="ctool-pm-check-label">
                        <input
                            type="checkbox"
                            class="ctool-pm-check"
                            :checked="allSelected"
                            :indeterminate.prop="someSelected"
                            :disabled="!selectablePlugins.length || batchBusy"
                            @change="toggleSelectAll"
                        />
                        <span>{{ $t('main_ui_plugin_select_all') }}</span>
                    </label>
                    <span class="ctool-pm-selected-count">{{ $t('main_ui_plugin_selected_count', [selectedIds.length]) }}</span>
                    <span class="ctool-pm-spacer"/>
                    <Button
                        v-if="selectedIds.length && !batchBusy"
                        size="small"
                        :text="$t('main_ui_plugin_clear_selection')"
                        @click="selectedIds = []"
                    />
                    <Button
                        size="small"
                        type="primary"
                        :text="batchBusy
                            ? `${$t('main_ui_plugin_batch_installing')} ${batchProgress.done}/${batchProgress.total}`
                            : `${$t('main_ui_plugin_batch_install')} (${selectedIds.length})`"
                        :disabled="!selectedIds.length || batchBusy"
                        @click="batchInstall"
                    />
                </div>

                <div v-if="loading" class="ctool-pm-empty">{{ $t('main_ui_plugin_catalog_loading') }}</div>
                <div v-else-if="catalogError" class="ctool-pm-empty ctool-pm-bad">{{ $t('main_ui_plugin_catalog_error') }}：{{ catalogError }}</div>
                <div v-else class="ctool-pm-list">
                    <div v-for="item in catalogPlugins" :key="item.id" class="ctool-pm-row">
                        <div class="ctool-pm-row-main">
                            <input
                                v-if="!installedById[item.id]"
                                type="checkbox"
                                class="ctool-pm-check"
                                :checked="selectedIds.includes(item.id)"
                                :disabled="batchBusy"
                                :title="item.name"
                                @change="toggleSelect(item.id)"
                            />
                            <span class="ctool-pm-title">{{ item.name }}</span>
                            <span class="ctool-pm-id">{{ item.id }}</span>
                            <span class="ctool-pm-version">v{{ item.version }}</span>
                            <span v-if="item.size" class="ctool-pm-version">{{ (item.size / 1024).toFixed(0) }} KB</span>
                        </div>
                        <div class="ctool-pm-desc">{{ item.description || item.name }}</div>
                        <div class="ctool-pm-row-actions">
                            <Button
                                v-if="!installedById[item.id]"
                                size="small"
                                type="primary"
                                :text="busyId === item.id ? $t('main_ui_plugin_installing') : $t('main_ui_plugin_install')"
                                :disabled="busyId === item.id"
                                @click="install(item)"
                            />
                            <template v-else>
                                <span class="ctool-pm-installed">{{ $t('main_ui_plugin_installed') }}</span>
                                <Button
                                    v-if="hasUpdate(item)"
                                    size="small"
                                    type="primary"
                                    :text="$t('main_ui_plugin_update')"
                                    :disabled="busyId === item.id"
                                    @click="install(item)"
                                />
                                <button v-if="installedById[item.id].enabled" class="ctool-pm-link" @click="runPlugin(item.id)">{{ $t('main_ui_plugin_run') }}</button>
                                <button class="ctool-pm-link ctool-pm-danger" @click="uninstallItem(item.id)">{{ $t('main_ui_plugin_uninstall') }}</button>
                            </template>
                        </div>
                    </div>
                </div>
            </div>

            <!-- ==================== 我的插件：手写 / 导入 / 管理 ==================== -->
            <div v-else>
                <div class="ctool-pm-toolbar">
                    <Button type="primary" size="small" :text="$t('main_ui_plugin_add')" @click="startCreate"/>
                    <Button size="small" :text="$t('main_ui_plugin_template')" @click="startTemplate"/>
                    <Button size="small" :text="$t('main_ui_plugin_export')" @click="exportPlugins"/>
                    <Button size="small" type="primary" :text="$t('main_ui_plugin_import')" @click="pickFile"/>
                    <Button size="small" :text="$t('main_ui_plugin_import_paste')" @click="showImport = !showImport"/>
                    <input ref="fileInput" type="file" accept=".json,application/json" class="ctool-pm-file" @change="onFileChange"/>
                </div>

                <div v-if="showImport" class="ctool-pm-section">
                    <div class="ctool-pm-section-title">{{ $t('main_ui_plugin_import_paste') }}</div>
                    <div class="ctool-pm-import-hint">{{ $t('main_ui_plugin_import_hint') }}</div>
                    <textarea v-model="importText" class="ctool-pm-textarea" rows="5" placeholder='{"format":"ctool-plugin-bundle","version":1,"plugins":[...]}'/>
                    <div class="ctool-pm-actions">
                        <Button type="primary" size="small" :text="$t('main_ui_plugin_import_file')" @click="pickFile"/>
                        <Button size="small" :text="$t('main_ui_plugin_import_from_text')" @click="doImport"/>
                        <Button size="small" :text="$t('main_ui_plugin_cancel')" @click="showImport = false"/>
                    </div>
                </div>

                <div v-if="editing" class="ctool-pm-section">
                    <div class="ctool-pm-section-title">{{ isNew ? $t('main_ui_plugin_add') : $t('main_ui_plugin_edit') }}</div>
                    <div class="ctool-pm-form">
                        <label>{{ $t('main_ui_plugin_id') }}</label>
                        <div>
                            <input v-model="form.id" :disabled="!isNew" class="ctool-pm-input" placeholder="my-tool"/>
                            <span v-if="isNew && form.id" class="ctool-pm-id-hint" :class="idValid ? 'ctool-pm-ok' : 'ctool-pm-bad'">
                                {{ idValid ? $t('main_ui_plugin_id_ok') : $t('main_ui_plugin_invalid_id') }}
                            </span>
                        </div>
                        <label>{{ $t('main_ui_plugin_name') }}</label>
                        <input v-model="form.name" class="ctool-pm-input" placeholder="我的工具"/>
                        <label>{{ $t('main_ui_plugin_group') }}</label>
                        <div>
                            <input v-model="form.tool" class="ctool-pm-input" placeholder="留空则独立成组（等同于 ID）" style="width: 45%; display: inline-block;"/>
                            <input v-model="form.feature" class="ctool-pm-input" placeholder="功能名，如 encoder" style="width: 45%; display: inline-block; margin-left: 8px;"/>
                            <div class="ctool-pm-import-hint">{{ $t('main_ui_plugin_group_hint') }}</div>
                        </div>
                        <label>{{ $t('main_ui_plugin_desc') }}</label>
                        <input v-model="form.description" class="ctool-pm-input" placeholder="工具简介"/>
                        <label>{{ $t('main_ui_plugin_version') }}</label>
                        <input v-model="form.version" class="ctool-pm-input" placeholder="1.0.0"/>
                        <label>{{ $t('main_ui_plugin_category') }}</label>
                        <input v-model="form.category" class="ctool-pm-input" list="ctool-pm-categories" placeholder="plugin"/>
                        <datalist id="ctool-pm-categories">
                            <option v-for="cate in categories" :key="cate.name" :value="cate.name"/>
                        </datalist>
                        <label>{{ $t('main_ui_plugin_keywords') }}</label>
                        <input v-model="form.keywords" class="ctool-pm-input" placeholder="demo, 示例"/>
                        <label>{{ $t('main_ui_plugin_source') }}</label>
                        <textarea v-model="form.sourceCode" class="ctool-pm-textarea ctool-pm-code" rows="12" spellcheck="false"/>
                    </div>
                    <div class="ctool-pm-actions">
                        <Button type="primary" size="small" :text="$t('main_ui_plugin_save')" @click="savePlugin"/>
                        <Button size="small" :text="$t('main_ui_plugin_cancel')" @click="editing = false"/>
                    </div>
                </div>

                <div v-if="!pluginRows.length" class="ctool-pm-empty">{{ $t('main_ui_plugin_empty_mine') }}</div>
                <div v-else class="ctool-pm-list">
                    <div v-for="item in pluginRows" :key="item.id" class="ctool-pm-row">
                        <div class="ctool-pm-row-main">
                            <span class="ctool-pm-title">{{ item.name }}</span>
                            <span class="ctool-pm-id">{{ item.id }}</span>
                            <span class="ctool-pm-badge" :data-source="item.source">
                                {{ item.source === 'catalog' ? $t('main_ui_plugin_from_catalog') : $t('main_ui_plugin_custom') }}
                            </span>
                            <span v-if="item.version" class="ctool-pm-version">v{{ item.version }}</span>
                        </div>
                        <div v-if="item.description" class="ctool-pm-desc">{{ item.description }}</div>
                        <div class="ctool-pm-row-actions">
                            <button class="ctool-pm-link" @click="toggleEnable(item)">
                                {{ item.enabled ? $t('main_ui_plugin_disable') : $t('main_ui_plugin_enable') }}
                            </button>
                            <button v-if="item.enabled" class="ctool-pm-link" @click="runPlugin(item.id)">{{ $t('main_ui_plugin_run') }}</button>
                            <button v-if="item.source === 'custom'" class="ctool-pm-link" @click="startEdit(item)">{{ $t('main_ui_plugin_edit') }}</button>
                            <button class="ctool-pm-link ctool-pm-danger" @click="deletePlugin(item)">{{ $t('main_ui_plugin_uninstall') }}</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </Card>
</template>

<script setup lang="ts">
/**
 * 真微内核 · 插件管理 / 公共插件库面板
 *
 * 与最小改动版的区别：
 *   最小改动版的「内置工具」仍在 core 包里，这里内核零内置工具，
 *   打开面板默认进入「插件库」页签，用户按需安装后才写入本地注册表。
 *
 * 数据流：
 *   用户配置的远端 catalog.json（内核不内置任何插件目录）
 *     → fetchCatalog() → 列表/搜索/筛选
 *     → installFromCatalog() 下载单文件 HTML + SHA-256 校验
 *     → registry.installCustomPlugin(source="catalog") 落盘 + applyAll()
 *     → 既有 Tools / Header / Search / operate 链路自动识别
 *
 * 面板本身不直接操作 ctool-config / vue-router，所有状态变更统一经 registry。
 */
import {computed, onMounted, reactive, ref} from "vue";
import registry, {asStringArray} from "@/kernel/registry";
import marketplace from "@/kernel/marketplace";
import type {CatalogData, CatalogPlugin} from "@ctoolx/plugin-api";
import {categories} from "@ctoolx/ui/config";
import Message from "@ctoolx/ui/helper/message";
import useOperate from "@ctoolx/ui/store/operate";

const operate = useOperate();
const HELP_KEYS = [
    "main_ui_plugin_help_intro",
    "main_ui_plugin_library_help",
    "main_ui_plugin_help_api",
    "main_ui_plugin_help_create",
    "main_ui_plugin_help_bundle",
    "main_ui_plugin_help_dev",
];

/** 默认进入插件库：内核零内置工具，用户第一件事就是按需安装 */
const tab = ref<"library" | "mine">("library");
const showHelp = ref(true);
const catalogUrlInput = ref(marketplace.getCatalogUrl());
/** 当前目录数据实际来自哪个地址；安装必须用它，避免用户改了输入框未刷新导致条目与下载源不一致 */
const loadedCatalogUrl = ref("");
const catalogData = ref<CatalogData | null>(null);
const catalogError = ref("");
const loading = ref(false);
const busyId = ref("");
const searchText = ref("");
const categoryFilter = ref("");
/** 插件库多选安装（仅针对当前筛选结果中尚未安装的插件） */
const selectedIds = ref<string[]>([]);
const batchBusy = ref(false);
const batchProgress = ref({done: 0, total: 0});

const editing = ref(false);
const isNew = ref(true);
const showImport = ref(false);
const importText = ref("");
const fileInput = ref<HTMLInputElement | null>(null);

const form = reactive({
    id: "", name: "", tool: "", feature: "", description: "", version: "1.0.0",
    category: "plugin", keywords: "", sourceCode: "",
});

/** 显式订阅 registry.version：运行时注册表中的工具非 Vue 响应式，靠 version 触发重算 */
const pluginRows = computed(() => {
    void registry.version.value;
    return registry.records.value;
});
const installedById = computed(() => {
    void registry.version.value;
    const map: Record<string, any> = {};
    for (const item of registry.records.value) {
        map[item.id] = item;
    }
    return map;
});
const idValid = computed(() => {
    const id = form.id.trim();
    return registry.validateId(id) && !registry.records.value.some(item => item.id === id);
});

const catalogPlugins = computed(() => {
    const list = catalogData.value?.plugins || [];
    const keyword = searchText.value.trim().toLowerCase();
    return list.filter(item => {
        if (categoryFilter.value && item.category !== categoryFilter.value && !(item.categories || []).includes(categoryFilter.value)) {
            return false;
        }
        if (!keyword) return true;
        return [item.id, item.name, item.nameEn || "", item.description || "", ...asStringArray(item.keywords), ...asStringArray(item.search)]
            .join(" ").toLowerCase().includes(keyword);
    });
});
// 微内核边界：分类显示名不硬编码在内核里，而是从 catalog.json 下发的 categories
// （{id, nameZh, nameEn}）读取；目录未提供显示名或旧格式（纯字符串数组）时回退显示 key 本身。
const catalogCategories = computed<string[]>(() => {
    const list = catalogData.value?.categories || [];
    return list.map((c: any) => (typeof c === "string" ? c : c.id));
});

const categoryLabel = (key: string) => {
    const list = catalogData.value?.categories || [];
    const def: any = list.find((c: any) => (typeof c === "string" ? c === key : c.id === key));
    const locale = document.getElementsByTagName("html")[0].dataset.locale || "zh_CN";
    if (def && typeof def !== "string") {
        return (locale === "en" ? def.nameEn : def.nameZh) || key;
    }
    return key;
};

const hasUpdate = (entry: CatalogPlugin) => {
    const installed = installedById.value[entry.id];
    return !!installed && marketplace.isNewerVersion(entry.version, installed.version || "0.0.0");
};

/**
 * 目录加载请求序号：防止并发竞态。
 * 典型场景：页面按默认官方地址发起请求（可能很慢或 404），用户随即改成自建/本机地址并刷新；
 * 若不做序号校验，先发后至的失败响应会覆盖新地址的成功结果，界面一直显示旧错误。
 * 每次调用递增序号，await 返回后只有序号仍等于最新值才允许写入状态。
 */
let catalogLoadSeq = 0;

/** 拉取目录；saveUrl=true 时把用户填写的新地址持久化 */
const loadCatalog = async (saveUrl = false) => {
    const url = catalogUrlInput.value.trim();
    const seq = ++catalogLoadSeq;
    // 有默认官方地址；只有用户主动清空输入框时才回到「未配置」提示态
    if (!url) {
        if (saveUrl) marketplace.setCatalogUrl(url);
        catalogData.value = null;
        loadedCatalogUrl.value = "";
        catalogError.value = "尚未配置插件库地址：请填入托管的 catalog.json URL（仓库根目录 catalog/ 可直接静态托管）";
        loading.value = false;
        return;
    }
    loading.value = true;
    catalogError.value = "";
    try {
        // 地址校验（协议白名单）与目录拉取放在同一 try 内，
        // 否则输入 javascript:/file: 等非法地址时异常会直接冒泡到点击事件，界面无任何提示。
        if (saveUrl) marketplace.setCatalogUrl(url);
        const data = await marketplace.fetchCatalog(url);
        if (seq !== catalogLoadSeq) return;
        catalogData.value = data;
        loadedCatalogUrl.value = url;
    } catch (e) {
        if (seq !== catalogLoadSeq) return;
        catalogError.value = (e as Error).message;
        catalogData.value = null;
        loadedCatalogUrl.value = "";
    } finally {
        if (seq === catalogLoadSeq) loading.value = false;
    }
};

const install = async (entry: CatalogPlugin) => {
    busyId.value = entry.id;
    try {
        // 传入目录的分类定义，安装记录随之持久化分类中英文名（内核语言包不再内置分类名）
        const action = await marketplace.installFromCatalog(entry, loadedCatalogUrl.value, catalogData.value?.categories as any);
        selectedIds.value = selectedIds.value.filter(id => id !== entry.id);
        Message.success(`${action === "updated" ? $t("main_ui_plugin_updated_ok") : $t("main_ui_plugin_installed_ok")}：${entry.name}`);
    } catch (e) {
        Message.error(`${entry.name}：${(e as Error).message}`);
    } finally {
        busyId.value = "";
    }
};

/** 当前筛选结果中可安装的插件（已安装的不可勾选） */
const selectablePlugins = computed(() => catalogPlugins.value.filter(item => !installedById.value[item.id]));
const allSelected = computed(() =>
    selectablePlugins.value.length > 0 && selectablePlugins.value.every(item => selectedIds.value.includes(item.id))
);
const someSelected = computed(() =>
    !allSelected.value && selectedIds.value.some(id => selectablePlugins.value.some(item => item.id === id))
);
const toggleSelect = (id: string) => {
    selectedIds.value = selectedIds.value.includes(id)
        ? selectedIds.value.filter(item => item !== id)
        : [...selectedIds.value, id];
};
const toggleSelectAll = () => {
    selectedIds.value = allSelected.value ? [] : selectablePlugins.value.map(item => item.id);
};
/** 逐个下载 + SHA-256 校验安装，失败项不阻断其余安装，并汇总结果 */
const batchInstall = async () => {
    const targets = catalogPlugins.value.filter(item => selectedIds.value.includes(item.id) && !installedById.value[item.id]);
    if (!targets.length || batchBusy.value) return;
    batchBusy.value = true;
    batchProgress.value = {done: 0, total: targets.length};
    let success = 0;
    let failed = 0;
    const failures: string[] = [];
    for (const entry of targets) {
        try {
            await marketplace.installFromCatalog(entry, loadedCatalogUrl.value, catalogData.value?.categories as any);
            success++;
        } catch (e) {
            failed++;
            failures.push(`${entry.name}：${(e as Error).message}`);
        }
        selectedIds.value = selectedIds.value.filter(id => id !== entry.id);
        batchProgress.value = {done: success + failed, total: targets.length};
    }
    batchBusy.value = false;
    Message.success($t("main_ui_plugin_batch_done", [success, failed]));
    if (failures.length) console.warn("[CtoolX] 批量安装失败明细", failures);
};

const uninstallItem = async (id: string) => {
    if (!window.confirm($t("main_ui_plugin_confirm_uninstall"))) return;
    await registry.removePlugin(id);
    Message.success($t("main_ui_plugin_uninstalled_ok"));
};

const TEMPLATE = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { padding: 16px; box-sizing: border-box; }
  textarea { width: 100%; height: 140px; box-sizing: border-box; }
  button { padding: 6px 14px; margin-top: 10px; cursor: pointer; }
</style>
</head>
<body>
<h3>我的第一个 CtoolX 插件</h3>
<textarea id="input" placeholder="输入一些文本"></textarea>
<div>
  <button id="copy">复制</button>
  <button id="save">保存到插件存储</button>
  <button id="load">读取上次保存</button>
</div>
<script>
  const input = document.getElementById('input');
  document.getElementById('copy').onclick = () => window.$ctool.copy(input.value);
  document.getElementById('save').onclick = () =>
    window.$ctool.storage.set('last', input.value).then(() => window.$ctool.notify('已保存', 'success'));
  document.getElementById('load').onclick = () =>
    window.$ctool.storage.get('last').then(v => { if (v) input.value = v; });
<\/script>
</body>
</html>`;

const resetForm = () => {
    Object.assign(form, {id: "", name: "", tool: "", feature: "", description: "", version: "1.0.0", category: "plugin", keywords: "", sourceCode: ""});
};
const startCreate = () => { resetForm(); isNew.value = true; editing.value = true; showImport.value = false; };
const startTemplate = () => {
    resetForm();
    Object.assign(form, {
        id: "my-first-plugin", name: "我的第一个插件", description: "演示插件桥 API 的最小模板",
        keywords: "模板, template, demo", sourceCode: TEMPLATE,
    });
    isNew.value = true; editing.value = true; showImport.value = false;
};
const startEdit = (item: any) => {
    Object.assign(form, {
        id: item.id, name: item.name || "", tool: item.tool || "", feature: item.feature || "",
        description: item.description || "",
        version: item.version || "1.0.0", category: item.category || "plugin",
        keywords: asStringArray(item.keywords).join(", "), sourceCode: item.sourceCode || "",
    });
    isNew.value = false; editing.value = true; showImport.value = false;
};
const savePlugin = async () => {
    try {
        await registry.installCustomPlugin(
            {
                id: form.id, name: form.name,
                tool: form.tool.trim() || undefined, feature: form.feature.trim() || undefined,
                description: form.description, version: form.version,
                category: form.category,
                keywords: form.keywords.split(/[,，]/).map(s => s.trim()).filter(Boolean),
            },
            form.sourceCode,
            !isNew.value,
        );
        Message.success($t("main_ui_plugin_saved"));
        editing.value = false;
    } catch (e) {
        Message.error((e as Error).message);
    }
};
const toggleEnable = async (item: any) => { await registry.setEnabled(item.id, !item.enabled); };
const deletePlugin = async (item: any) => { await uninstallItem(item.id); };
const runPlugin = (id: string) => {
    const item = registry.getPlugin(id);
    if (!item) return;
    operate.redirectTool(item.tool || item.id, item.feature || "default", item.category || "plugin");
};

const exportPlugins = () => {
    // 导出全部本地插件（公共库安装的 + 手写的），不包含内核零内置工具
    const all = registry.records.value;
    if (!all.length) {
        Message.info($t("main_ui_plugin_export_empty"));
        return;
    }
    const blob = new Blob([registry.exportBundle()], {type: "application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "ctool-plugins.json"; a.click();
    URL.revokeObjectURL(url);
    Message.success(`已导出 ${all.length} 个插件：ctool-plugins.json`);
};
const applyImport = async (json: string) => {
    try {
        const result = await registry.importBundle(json);
        // 跳过项的原因（非法 / 版本不兼容）必须显示给用户，否则只会看到「跳过 N 项」却不知道为何被拒
        const skipped = result.errors.length ? `，跳过 ${result.errors.length} 项（${result.errors[0]}）` : "";
        const text = `已导入 ${result.imported} 个插件${skipped}`;
        if (result.errors.length && result.imported === 0) {
            Message.error(text);
        } else {
            Message.success(text);
        }
        importText.value = ""; showImport.value = false;
    } catch (e) {
        Message.error((e as Error).message);
    }
};
const pickFile = () => fileInput.value?.click();
const onFileChange = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
        await applyImport(await file.text());
    } catch (e) {
        Message.error(`读取插件包失败：${(e as Error).message}`);
    } finally {
        input.value = "";
    }
};
const doImport = () => applyImport(importText.value);

onMounted(() => { void loadCatalog(false); });
</script>

<style>
/* Pico CSS 全局给 button/input 设置了 display:block; width:100%；
   插件管理面板内的原生控件需显式复位，否则页签撑满整行、文字按钮被挤成竖排。 */
.ctool-pm { box-sizing: border-box; }
.ctool-pm button,
.ctool-pm input,
.ctool-pm select,
.ctool-pm textarea { box-sizing: border-box; }
.ctool-pm-tabs { display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color, #ddd); margin-bottom: 12px; }
.ctool-pm-tab { display: inline-flex; align-items: center; width: auto; border: 0; background: none; padding: 6px 12px; cursor: pointer; font: inherit; color: inherit; opacity: .65; border-bottom: 2px solid transparent; white-space: nowrap; }
.ctool-pm-tab.active { opacity: 1; border-bottom-color: var(--primary, #409eff); font-weight: 500; }
.ctool-pm-count { font-size: 11px; opacity: .7; }
.ctool-pm-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.ctool-pm-toolbar > .ctool-pm-input { width: auto; }
.ctool-pm-url { flex: 0 1 420px; min-width: 220px; }
.ctool-pm-search { flex: 0 1 240px; min-width: 160px; }
.ctool-pm-select { flex: 0 0 150px; width: 150px; }
.ctool-pm-spacer { flex: 1; }
.ctool-pm-batch { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 8px 10px; margin-bottom: 10px; border: 1px solid var(--border-color, #ddd); border-radius: 6px; }
.ctool-pm-check-label { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; white-space: nowrap; }
.ctool-pm-check { display: inline-block; width: auto; height: auto; margin: 0; flex: 0 0 auto; cursor: pointer; }
.ctool-pm-selected-count { font-size: 12px; opacity: .75; white-space: nowrap; }
.ctool-pm-section { border: 1px solid var(--border-color, #ddd); border-radius: 6px; padding: 12px; margin-bottom: 12px; }
.ctool-pm-section-title { font-weight: 500; margin-bottom: 10px; }
.ctool-pm-import-hint { font-size: 12px; opacity: .75; margin-bottom: 8px; }
.ctool-pm-help-list { margin: 0 0 10px; padding-left: 20px; font-size: 13px; line-height: 1.7; }
.ctool-pm-help-list li { margin-bottom: 4px; }
.ctool-pm-file { display: none; }
.ctool-pm-form { display: grid; grid-template-columns: 90px minmax(0, 1fr); gap: 8px 10px; align-items: center; }
.ctool-pm-form label { text-align: right; font-size: 13px; }
.ctool-pm-input, .ctool-pm-textarea {
    box-sizing: border-box; width: 100%; padding: 6px 8px;
    border: 1px solid var(--border-color, #ddd); border-radius: 4px;
    background: var(--background-color, transparent); color: inherit; font: inherit;
}
.ctool-pm-code { font-family: monospace; font-size: 12px; }
.ctool-pm-id-hint { display: block; font-size: 11px; margin-top: 3px; }
.ctool-pm-ok { color: var(--success, #67c23a); }
.ctool-pm-bad { color: #f56c6c; }
.ctool-pm-actions { display: flex; gap: 8px; margin-top: 10px; }
/* 卡片网格：宽屏下多列排布，避免 74 个全宽长条纵向堆叠 */
.ctool-pm-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 8px; }
.ctool-pm-row { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--border-color, #ddd); border-radius: 6px; padding: 10px 12px; }
.ctool-pm-row-main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ctool-pm-title { font-weight: 500; }
.ctool-pm-id, .ctool-pm-version { font-size: 12px; opacity: .65; font-family: monospace; }
.ctool-pm-badge { font-size: 11px; padding: 1px 6px; border-radius: 3px; border: 1px solid currentColor; }
.ctool-pm-desc { font-size: 12px; opacity: .75; margin-top: 4px; }
.ctool-pm-row-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 8px; }
.ctool-pm-installed { display: inline-block; width: auto; font-size: 12px; opacity: .7; white-space: nowrap; flex-shrink: 0; }
/* 不换行：卡片操作区较窄时「已安装」等按钮不能被挤压成竖排 */
.ctool-pm-link { display: inline-block; width: auto; border: 0; background: none; padding: 0; color: var(--primary, #409eff); cursor: pointer; font-size: 12px; white-space: nowrap; flex-shrink: 0; }
.ctool-pm-danger { color: #f56c6c; }
.ctool-pm-empty { text-align: center; padding: 28px 0; font-size: 13px; opacity: .7; }
</style>
