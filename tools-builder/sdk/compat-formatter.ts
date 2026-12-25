/**
 * 插件版 @/tools/code/formatter 轻量替代（用于不需要格式化器的普通插件）。
 *
 * 原版 formatter/index.ts 用动态 import 引入了 prettier / uglify-js / terser /
 * sql-formatter / php-parser 等全量格式化引擎；在 inlineDynamicImports 下会全部
 * 内联到每个插件里，导致单插件超过 10MB。
 * 这里提供一个「恒等」实现，只满足 SerializeOutput.vue 的 simple() 接口；
 * 真正需要格式化能力的 code-code / code-run 插件在构建时跳过此别名，保留原版引擎。
 */
const identity = {
    set(code: string | object) {
        return {
            format: async () => (typeof code === "string" ? code : JSON.stringify(code)),
        };
    },
    setName(_name: string) {
        return identity;
    },
};

export default {
    simple: async (_lang: string, _type: "compress" | "beautify", code: string | object) =>
        typeof code === "string" ? code : JSON.stringify(code),
    isEnable: () => false,
    load: async () => identity,
    languages: {},
    allLanguageType: [],
};
