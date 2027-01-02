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
        // @vue-macros/reactivity-transform 默认排除所有 node_modules，但公共包 @ctoolx/ui
        // 以源码直发且大量使用 $ref/$computed 语法糖（从原 ctool-core/src 迁入）；
        // 这里只放行 @ctoolx/ui 的路径，其余第三方包仍按默认排除，避免误转换。
        ReactivityTransform({
            exclude: [/[/\\]node_modules[/\\](?!(?:\.pnpm[/\\]@ctoolx\+ui|@ctoolx[/\\]ui))/],
        }),
    ],
    resolve: {
        // 内核源码已彻底不含工具业务代码（工具源码、编辑器、序列化组件、monaco 助手
        // 均迁至 tools-builder/），无需再做排除别名，只需保留标准的 @ 路径映射。
        alias: [
            { find: "@", replacement: resolve(__dirname, "./src") },
            // nodePolyfills 注入的 shims 是裸导入，Rollup 从被注入文件（如 adapter 的 dist）
            // 所在目录解析；pnpm 严格隔离下 adapter 看不到宿主装的 polyfills 包，
            // 因此显式映射到宿主 node_modules，避免构建期找不到 shims/global。
            {
                find: /^vite-plugin-node-polyfills\/shims\//,
                replacement: resolve(__dirname, "./node_modules/vite-plugin-node-polyfills/shims/") + "/",
            },
        ],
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
