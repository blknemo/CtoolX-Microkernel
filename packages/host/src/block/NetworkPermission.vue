<template>
    <div class="ctool-network-permission">
        <Align>
            <Input
                :model-value="input"
                :placeholder="$t('main_network_permission_input_placeholder')"
                :width="320"
                @change="(value: string) => input = value"
            />
            <Button size="small" type="primary" :text="$t('main_network_permission_grant')" @click="grant"/>
        </Align>
        <div class="ctool-network-permission-list">
            <div v-if="origins.length === 0" class="ctool-network-permission-tip">
                {{ $t('main_network_permission_empty') }}
            </div>
            <div v-for="origin in origins" :key="origin" class="ctool-network-permission-item">
                <span class="ctool-network-permission-origin">{{ origin }}</span>
                <Icon hover :size="14" name="close" :tooltip="$t('main_network_permission_revoke')" @click="revoke(origin)"/>
            </div>
        </div>
        <div class="ctool-network-permission-tip">{{ $t('main_network_permission_explain') }}</div>
    </div>
</template>

<script setup lang="ts">
/**
 * 设置页「网络权限」区块
 *
 * 为什么这个 UI 必须放在内核设置页、而不能放进插件里：
 *   1. chrome.permissions.request 要求在「用户手势」的同步调用栈中触发才能弹出
 *      浏览器授权确认框；插件跑在 opaque origin 沙箱 iframe 里，点击事件经
 *      postMessage 转发到宿主时手势激活已丢失，弹窗必然失败；
 *   2. optional_host_permissions 授权一次对整个扩展生效，是「扩展级」权限而非
 *      「插件级」权限，本质上属于宿主能力，放在设置页是最诚实的归属。
 *
 * 数据来源：不自行持久化任何授权列表——chrome.permissions 本身就是持久状态，
 * 每次用 getAll 读取实时数据，避免与浏览器真实权限状态出现两份账本。
 */
import {$t} from "@ctoolx/ui/i18n";
import Message from "@ctoolx/ui/helper/message";
import Align from "@ctoolx/ui/components/Align.vue";
import Input from "@ctoolx/ui/components/ui/Input.vue";
import Button from "@ctoolx/ui/components/ui/Button.vue";
import Icon from "@ctoolx/ui/components/ui/Icon.vue";

/** Chrome 权限 API（仅 Chromium 扩展环境存在；Setting.vue 已按此条件控制渲染） */
const chromePermissions = (globalThis as any).chrome?.permissions;

let input = $ref("")
/** 当前已授予的全部 origins（含 manifest 静态授权与用户动态授权） */
let origins = $ref<string[]>([])

/**
 * 把用户输入标准化为 Chrome 权限系统的 origin 匹配模式。
 * 授权粒度统一到「协议 + 主机 + 端口」级（scheme://host/*），忽略路径——
 * 因为 host 级授权一次即可覆盖该站点全部接口，符合「测试某平台的接口」的心智；
 * 输入 https://api.example.com/v1/foo 这类带路径的地址也能归一化。
 * 返回 null 表示输入不是合法的 http(s) 地址。
 */
const normalizePattern = (raw: string): string | null => {
    const text = raw.trim();
    if (!text) {
        return null;
    }
    // 容错：用户可能只输入 host（api.example.com），自动补 https://
    const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    try {
        const url = new URL(candidate);
        if (url.protocol !== "https:" && url.protocol !== "http:") {
            return null;
        }
        return `${url.protocol}//${url.host}/*`;
    } catch {
        return null;
    }
};

/** 从浏览器读取实时授权列表；失败时置空而非抛错，设置页不允许因权限异常崩溃 */
const refresh = async () => {
    if (!chromePermissions?.getAll) {
        origins = [];
        return;
    }
    try {
        const all = await chromePermissions.getAll();
        // 过滤 <all_urls>：它来自浏览器特殊场景，展示出来反而让用户误解授权范围
        origins = ((all?.origins || []) as string[]).filter((item) => item !== "<all_urls>");
    } catch {
        origins = [];
    }
};

/** 授权一个站点。点击处理器处于用户手势上下文，request 必须在这里同步发起 */
const grant = async () => {
    const pattern = normalizePattern(input);
    if (!pattern) {
        Message.error($t("main_network_permission_invalid"));
        return;
    }
    if (!chromePermissions?.request) {
        Message.error($t("main_network_permission_denied"));
        return;
    }
    try {
        // granted 为 false 表示用户在浏览器确认框里点了「拒绝」，不是异常
        const granted = await chromePermissions.request({origins: [pattern]});
        if (granted) {
            Message.success($t("main_network_permission_granted", [pattern]));
            input = "";
        } else {
            // 用户在浏览器确认框点了「拒绝」：用 info 级提示（Message 无 warning 方法）
            Message.info($t("main_network_permission_denied"));
        }
    } catch (e) {
        Message.error((e as Error)?.message || $t("main_network_permission_denied"));
    }
    await refresh();
};

/** 撤销一个站点授权；已撤销或从未授权时 remove 静默成功，无需特判 */
const revoke = async (origin: string) => {
    try {
        await chromePermissions.remove({origins: [origin]});
        Message.success($t("main_network_permission_revoked", [origin]));
    } catch (e) {
        Message.error((e as Error)?.message || $t("main_network_permission_denied"));
    }
    await refresh();
};

// 用户在 chrome://extensions 手动增删权限时，列表自动跟随浏览器真实状态
chromePermissions?.onAdded?.addListener?.(refresh);
chromePermissions?.onRemoved?.addListener?.(refresh);

refresh();
</script>

<style>
.ctool-network-permission {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
}

.ctool-network-permission-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.ctool-network-permission-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 2px 8px;
    border-radius: 4px;
    background-color: var(--background-color);
}

.ctool-network-permission-origin {
    font-family: monospace;
    font-size: 12px;
    word-break: break-all;
}

.ctool-network-permission-tip {
    font-size: 12px;
    color: var(--text-color-regular, #909399);
}
</style>
