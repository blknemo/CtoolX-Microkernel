import { join, resolve } from "path";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { readFileSync } from "fs";
import HtmlConfig from "vite-plugin-html-config";
import ReactivityTransform from "@vue-macros/reactivity-transform/vite";

export default defineConfig({
    base: "./",
    plugins: [
        nodePolyfills(),
        HtmlConfig({
            metas: [
                {
                    name: "ctool-version",
                    content: JSON.parse(readFileSync(join(__dirname, "../../package.json")).toString())["version"],
                },
                {
                    name: "ctool-build-timestamp",
                    content: `${Date.parse(new Date().toString()) / 1000}`,
                },
            ],
        }),
        vue(),
        ReactivityTransform(),
    ],
    resolve: {
        // 内核源码已彻底不含工具业务代码（工具源码、编辑器、序列化组件、monaco 助手
        // 均迁至 tools-builder/），无需再做排除别名，只需保留标准的 @ 路径映射。
        alias: [{ find: "@", replacement: resolve(__dirname, "./src") }],
    },
    build: {
        emptyOutDir: true,
        rollupOptions: {
            input: {
                index: resolve(__dirname, "index.html"),
                tool: resolve(__dirname, "tool.html"),
                // 自定义/公共库插件的隔离宿主页（manifest 的 sandbox.pages 指向它）
                sandbox: resolve(__dirname, "sandbox.html"),
            },
        },
        reportCompressedSize: false,
        chunkSizeWarningLimit: 5000,
    },
});
