/**
 * 插件版 @/helper/code 轻量替代。
 *
 * 原版 helper/code.ts 顶部 `import * as monaco from "monaco-editor"` 仅用于取
 * monaco.languages.getLanguages() 的语言显示名，却会把约 10MB 的 monaco 打进每个插件。
 * 这里只保留语言显示名查询与默认映射，功能等价、体积可忽略。
 */
export const getDisplayName = (lang: string): string => {
    const names: Record<string, string> = {
        javascript: "JavaScript", typescript: "TypeScript", json: "JSON", html: "HTML",
        css: "CSS", scss: "SCSS", less: "Less", xml: "XML", yaml: "YAML", markdown: "Markdown",
        php: "PHP", java: "Java", sql: "SQL", vue: "Vue", graphql: "GraphQL", text: "Text",
        plaintext: "Text", csv: "CSV", ini: "INI", toml: "TOML", shell: "Shell",
    };
    return names[lang?.toLowerCase()] || lang;
};

export const allLanguage: string[] = [];

export const getEditorLanguage = (lang: string) => ({
    id: lang,
    aliases: [],
    extensions: [],
    mimetypes: [],
});
