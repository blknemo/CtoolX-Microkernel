import {
    _tools,
    ToolInterface as _ToolInterface,
    CategoryInterface as _CategoryInterface,
    FeatureInterface as _FeatureInterface,
    ToolType as _ToolType,
    FeatureType as _FeatureType,
    _categoryTool,
    _common,
    CategoryType as _CategoryType,
} from "./config";
import Tool from "./tool";
import Feature from "./feature";
import Category from "./category";
import { mapValues } from "lodash";

export type ToolType = _ToolType
export type CategoryType = _CategoryType
export type FeatureType<T extends ToolType = ToolType> = _FeatureType<T>
export type ToolInterface<T extends ToolType = ToolType> = _ToolInterface<T>
export type CategoryInterface<T extends CategoryType = CategoryType> = _CategoryInterface<T>
export type FeatureInterface<T extends ToolType = ToolType> = _FeatureInterface<T>

// @ts-ignore
const toolContainer: { [key in ToolType]: ToolInterface<key> } = mapValues(_tools, (value, name) => {
    const tool = new Tool(name as ToolType);
    tool.parentDirectory = value.parent_directory;
    for (let feature of value.feature) {
        new Feature(tool, feature as FeatureType);
    }
    return tool;
});

// @ts-ignore
const categoryContainer: { [key in CategoryType]: CategoryInterface<key> } = mapValues(_categoryTool, (items, name) => {
    const category = new Category(name as CategoryType);
    for (let item of items) {
        category.addTool(toolContainer[item]);
    }
    return category;
});

export const tools: ToolInterface[] = Object.values(toolContainer);

export const categories: CategoryInterface[] = Object.values(categoryContainer);

export const commonTool = _common;

export const toolExists = (name: string): name is ToolType => {
    return name !== "" && name in toolContainer;
};

export const categoryExists = (name: string): name is CategoryType => {
    return name !== "" && name in categoryContainer;
};

export const getTool = <T extends ToolType = ToolType>(name: T): ToolInterface<T> => {
    // 真微内核版 ToolType 为字符串（编译期无静态工具），此处放宽为泛型返回值以保持上层调用签名不变
    return toolContainer[name] as ToolInterface<T>;
};

export const getCategory = <T extends CategoryType = CategoryType>(name: T): CategoryInterface<T> => {
    return categoryContainer[name] as CategoryInterface<T>;
};

// ==================== 运行时插件注册扩展点 ====================
// 设计背景：
// Ctool 原生的工具清单（_tools / _categoryTool）是编译期常量，generate.ts 会据此生成
// 路由表、i18n 与搜索关键字，因此新增工具必须改源码并重新构建。
// 微内核改造后，插件（内置或用户自定义）需要在运行时注册进来。
// 这里复用原有的 Tool / Feature / Category 三个模型，把插件追加到同一组容器里，
// 使得 toolExists / getTool / categoryExists / getCategory / tools / categories 等
// 既有 API 与上层 UI（Tools 列表、Header 分类、operate 最近使用）完全无需感知插件的存在。
// 边界：运行时注册只追加，不修改 _tools / _categoryTool 静态常量，因此不会影响构建期生成器。

/**
 * 注册一个运行时工具（插件组）。
 * @param name 工具组名（插件 manifest.tool，缺省为插件 ID）
 * @param categoryName 所属分类名；不存在时自动创建并追加到 categories
 * @param featureNames 组内功能名列表；单功能时 ["default"]，多页签时如 ["encoder", "decoder"]
 * @returns 已注册（或已存在）的 Tool 实例
 *
 * 注意：parentDirectory 固定为 "plugin"，使 Feature.getRouter() 生成
 *   - 单功能：/tool/plugin/<name>
 *   - 多功能：/tool/plugin/<name>/<feature>
 * 与内核动态注册的 /tool/plugin/:pluginId/:feature? 路由一一对应。
 * 复用 Ctool 既有 Tool/Feature 模型后，Header 页签栏、Tools 列表、Search 与最近使用
 * 都天然支持「一个工具组多个页签」，无需在 UI 层散落插件特判。
 */
export const registerRuntimeTool = (
    name: string,
    categoryName: string = "plugin",
    featureNames: string | string[] = "default",
): ToolInterface => {
    const features = Array.isArray(featureNames) ? featureNames : [featureNames];
    let tool: ToolInterface;
    if (toolExists(name)) {
        tool = getTool(name as ToolType);
        for (const feature of features) {
            if (!tool.existFeature(feature)) {
                new Feature(tool, feature as FeatureType);
            }
        }
    } else {
        tool = new Tool(name as ToolType);
        tool.parentDirectory = "plugin";
        for (const feature of features) {
            new Feature(tool, feature as FeatureType);
        }
        // toolContainer 是按联合键映射的强类型表，运行时按字符串键追加需放宽为 Record 才能通过 DTS 检查
        (toolContainer as Record<string, ToolInterface>)[name] = tool;
        tools.push(tool);
    }

    if (!categoryExists(categoryName)) {
        const category = new Category(categoryName as CategoryType);
        (categoryContainer as Record<string, CategoryInterface>)[categoryName] = category;
        categories.push(category);
    }
    const category = getCategory(categoryName as CategoryType);
    if (!category.existTool(name)) {
        category.addTool(tool);
    }
    return tool;
};

/**
 * 注销一个运行时工具（卸载/禁用插件时调用）。
 * 只清理运行时容器与动态分类，不触碰静态配置；真微内核编译期清单为空，
 * 因此注销只影响插件通过 registerRuntimeTool 注册的工具，不会误伤其他逻辑。
 */
export const unregisterRuntimeTool = (name: string): void => {
    if (!toolExists(name)) {
        return;
    }
    const tool = getTool(name as ToolType);
    // 从分类中移除，并清理空的动态分类
    for (const category of [...categories]) {
        if (category.existTool(name)) {
            const list = category.tools as ToolInterface[];
            const index = list.indexOf(tool);
            if (index >= 0) {
                list.splice(index, 1);
            }
            // 默认插件分类 "plugin" 即使暂时为空也保留，避免 applyAll 每次「先全量注销再注册」
            // 都把它从 categories 删掉再追加到末尾，导致顶部分类栏顺序跳动。
            if (list.length === 0 && !(category.name in _categoryTool) && (category.name as string) !== "plugin") {
                const cIndex = categories.indexOf(category);
                if (cIndex >= 0) {
                    categories.splice(cIndex, 1);
                }
                delete (categoryContainer as Record<string, CategoryInterface>)[category.name];
            }
        }
    }
    const tIndex = tools.indexOf(tool);
    if (tIndex >= 0) {
        tools.splice(tIndex, 1);
    }
    delete (toolContainer as Record<string, ToolInterface>)[name];
};

// 存储
export interface StorageDataStructureInterface<T = any> {
    v: T,
    u: string,
    e: number,
    es: string
}

export type StorageDataStructure<T = any> = StorageDataStructureInterface<T> | null

export interface StorageInterface {
    get<T = any>(key: string): StorageDataStructure<T>;

    set<T = any>(key: string, value: StorageDataStructureInterface<T>): void;

    remove(key: string): void;

    clear(): void;

    getAllKey(): string[];
}

export type Storage = {
    get<T = any>(key: string, def: T | null, isVersion: boolean | null): T | null
    set<T = any>(key: string, value: T, expiry: number, isVersion: boolean): void
    setNoVersion<T = any>(key: string, value: T, expiry: number): void
}

// 平台入口初始化对象
export type Initializer = {
    // 存储对象
    storage(): Storage,
    // 路由跳转
    push(path: string, query?: Record<string, string | number>): void
}

// 平台
export interface PlatformRuntime {
    is(): boolean

    name: string

    openUrl(url: string): any,

    storage?: () => StorageInterface

    getLocale?: () => string

    initialize?: (initializer: Initializer) => void

    // 是否开启 web同源策略(跨域) 默认为不开启
    webSecurity?: () => boolean
}

// 多语言
export const localesReal = ["zh_CN", "en"] as const;
export type LocaleLists = typeof localesReal[number];
export const locales = ["_default", ...localesReal] as const;
export type Locale = typeof locales[number];

export interface LocaleStructure {
    message: string,
    placeholders?: string[]
}

export interface LocalListsStructure {
    code: Locale,
    name: string
}

export interface AllLocaleStructure {
    lists: LocalListsStructure[],
    detail: { [_k in LocaleLists]: { [_k: string]: LocaleStructure } }
}

// 历史数据
export interface HistoryItemStructure<T> {
    t: string,
    v: T
}

// 路由
export type ToolRouteConfig<T extends ToolType = ToolType> = {
    tool: T, // 工具标示
    feature: FeatureType<T>, // 功能标示
    component: any
}

export type RouteMeta = {
    type: "tool"
    tool: ToolType
    feature: FeatureType
} | { type: "index" | "other" }

// 显示主题
export const themes = ["light", "dark", "auto"] as const;
export type ThemeType = typeof themes[number];
export type ThemeRawType = Exclude<ThemeType, "auto">;

// 代理配置
export { default as proxy } from "./proxy";
