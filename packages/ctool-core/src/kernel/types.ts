/**
 * 内核内部类型
 *
 * 跨端共享的协议类型（PluginManifest / PluginContext / PluginMessage / PluginClientApi…）
 * 已迁出本仓，唯一来源是 `@ctoolx/plugin-api`（契约层）。
 * 本文件只保留「只有内核才需要知道」的运行态字段：已启用状态、源码、下载校验信息等，
 * 这些是内核的持久化实现细节，不属于插件能依赖的契约。
 */
import type {PluginManifest, PluginSource} from "@ctoolx/plugin-api";

/** 内核内部维护的插件记录，包含运行态与持久化字段 */
export interface PluginRecord extends PluginManifest {
    source: PluginSource;
    /** 是否启用；禁用后从工具注册表与路由中移除，但保留配置与源码 */
    enabled: boolean;
    /** 自定义 / 公共库插件的完整单文件 HTML 源码 */
    sourceCode?: string;
    /** 安装/更新时间戳（毫秒） */
    installedAt?: number;
    /** 公共库插件源码的 SHA-256，用于完整性校验与更新比对 */
    sha256?: string;
    /** 公共库目录地址，便于后续检查更新 */
    catalogUrl?: string;
}
