/**
 * 插件版 text-decoding 垫片：直接使用浏览器原生 TextEncoder / TextDecoder。
 * 原版 helper/text/uint.ts 引入 text-decoding 包（内置 517KB 编码索引表），
 * 现代 Chromium/Firefox 原生 API 已覆盖 UTF-8 等常用编码，无需额外打包。
 */
export const TextEncoder = globalThis.TextEncoder;
export const TextDecoder = globalThis.TextDecoder;
