# 插件模板 · 快速上手

完整协议与菜单分组规则见上一级 [`../README.md`](../README.md)。

复制整个 `_template/` 目录到**插件库仓** `../CtoolX-Plugins/plugins/<你的插件ID>/`（不要复制到内核仓的过渡副本），然后改 4 处：

1. `manifest.json`：`id`、`tool`、`feature`、`order`、`nameZh` / `nameEn`（格式 `组名 · 功能名`）、`directory`、`component`、`category` / `categoryName`。
   - 想和已有工具合并成页签：`tool` 填同一个组名，`feature` 填不同的功能名，`order` 决定页签顺序。
   - 想独立成一个工具：`tool`、`feature` 留空或删掉，`order` 填 0。
2. `src/myPlugin/Demo.vue`：改成你的业务组件（可按需拆多个文件，都放在自己插件的 `src/` 下）。
3. `i18n/zh_CN.json` 与 `i18n/en.json`：补齐组件里用到的 `$t(...)` 词条，中英文一一对应。
4. 构建（在内核仓执行，显式指向插件库仓）：
   ```bash
   CTOOLX_KERNEL_ROOT="$PWD" \
   CTOOLX_PLUGINS_ROOT="$PWD/../CtoolX-Plugins" \
   node tools-builder/builder/build.mjs --only=<你的插件ID>
   ```
   产物是 `../CtoolX-Plugins/catalog/plugins/<id>.html`。

沙箱里只能用 `window.$ctool` 调宿主能力，不要写外链资源或 `new URL('./worker', import.meta.url)`。
