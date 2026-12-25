/**
 * 菜单布局默认值（对齐原版 Ctool 的界面顺序）
 *
 * 这些顺序不是内核硬编码，而是由构建器写进 catalog.json 的「分发元数据」：
 *   - categoryOrder: 顶部分类栏顺序
 *   - categoryToolOrder: 每个分类下工具出现顺序
 *   - common: 默认「常用」工具列表（用户可在设置里拖拽覆盖）
 *
 * 来源：Ctool 的 _categories / _categoryTool / _common，
 * 分类栏顺序按 Ctool 2.062 界面（常用在最前，其后加解密/签名、校验、编解码、转换、生成、其他）。
 * 内核只负责按清单渲染已安装的工具，不内置任何工具名或分类名。
 */

export const CATEGORY_ORDER = [
    "encryption",
    "check",
    "encoder_decoder",
    "conversion",
    "generate",
    "other",
];

export const CATEGORY_TOOL_ORDER = {
    encryption: ["hash", "hmac", "aes", "des", "tripleDes", "rc4", "rabbit", "sm2", "sm4", "rsa", "sign", "base64", "bcrypt"],
    check: ["sign", "regex", "diffs", "crontab", "bcrypt", "dataValidation"],
    encoder_decoder: ["base64", "url", "unicode", "jwt", "hexString", "html", "gzip", "asn1", "punycode"],
    conversion: ["json", "pinyin", "radix", "serialize", "unit", "time", "ascii", "variableConversion", "hexString", "arm", "httpSnippet", "color", "urlParse", "dockerCompose", "zhNumber"],
    generate: ["qrCode", "barcode", "randomString", "uuid", "binary", "ipcalc", "sqlFillParameter", "httpSnippet"],
    other: ["ip", "code", "websocket", "unit", "text"],
};

export const DEFAULT_COMMON = [
    "hash", "json", "base64", "url", "time", "qrCode", "pinyin", "ip",
    "code", "unicode", "text", "randomString", "diffs",
];
