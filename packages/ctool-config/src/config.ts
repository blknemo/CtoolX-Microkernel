// 分类 定义
// 真微内核：内核不预置任何分类菜单，分类完全由已安装插件的 category 字段在运行时动态注册。
// 0 插件时 categories 为空，顶部不会出现一排空菜单；安装第一个插件后才出现它带来的分类。
const _categories = [] as const;

// 工具 - 功能 - 父目录 定义
/**
 * 真微内核 · 编译期静态清单（已清空）
 *
 * 与 CtoolX 最小改动版的区别：
 *   最小改动版保留了全部 50+ 内置工具，只在运行时额外追加插件；
 *   本项目的内核不静态包含任何工具功能，全部 74 个功能由 catalog/ 中的独立单文件 HTML 插件提供，
 *   用户按需从「插件库」安装后才进入 toolContainer / 路由 / 搜索 / 最近使用。
 *
 * 原始 _tools / _categoryTool / _common 已拆成 tools-builder/plugins/<id>/ 下
 * 74 个自包含插件目录（各含 manifest.json + 源码 + i18n），
 * 由 tools-builder/builder/build.mjs 逐一编译为独立插件并生成 catalog.json。
 */
export let _tools: Record<string, {feature: string[]; parent_directory: string}> = {};

// 编译期分类下工具列表为空：分类与工具一样全部由运行时插件注册表动态填充
export const _categoryTool: Record<string, string[]> = {};

// 编译期无默认常用工具：默认常用清单由插件库 catalog.json 的 common 字段下发
// （见 tools-builder/builder/order.mjs 的 DEFAULT_COMMON），内核源码不再内置任何工具名。
export const _common: string[] = [];

// ================ 类型定义 ================ //
export type ToolType = string
export type FeatureType<T extends ToolType = ToolType> = string
export type CategoryType = typeof _categories[number] | string

export interface ToolInterface<T extends ToolType = ToolType> {
    name: T,
    features: FeatureInterface<T>[]
    categories: CategoryInterface[]
    directory: string;
    root: string;
    parentDirectory: string;

    addFeature(feature: FeatureInterface<T>): void;

    addCategory(category: CategoryInterface): void;

    inCategory(name: string): name is CategoryType

    existFeature(name: string): name is FeatureType<T>

    getFeature(name: FeatureType<T>): FeatureInterface<T>

    firstCategory(): CategoryInterface

    firstFeature(): FeatureInterface<T>

    isSimple(): boolean
}

export interface CategoryInterface<T extends CategoryType = CategoryType> {
    name: T,
    tools: ToolInterface[]

    existTool(name: string): boolean

    addTool(tool: ToolInterface): void;

    firstTool(): ToolInterface
}

export interface FeatureInterface<T extends ToolType = ToolType> {
    name: FeatureType<T>,
    tool: ToolInterface<T>

    getRouter(): string

    getKey(): string

    getComponentPath(): string

    getQuery(category?: string, other?: Record<string, any>): Record<string, any>
}

