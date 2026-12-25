# 维护者贡献指南：只新增你的插件

本仓库采用 L3 构建期隔离：每个插件是一个独立目录，看不到其他插件的源码，也不需要修改内核或公共目录。

## 1. Fork 并只动自己的目录

1. Fork `blknemo/CtoolX-Plugins` 到自己的账号，克隆后新增 remote `upstream` 指向主仓；
2. 从内核仓的 `tools-builder/_template/` 复制一份骨架到 `plugins/<plugin-id>/`；
3. **只修改 `plugins/<plugin-id>/` 下的文件**，不要改 `catalog/`（CI 生成）、不要改其他插件目录、不要改 workflow。

## 2. 填写 `manifest.json`

关键字段（完整字段协议见内核仓 `tools-builder/README.md`）：

| 字段 | 含义 |
|---|---|
| `id` | 唯一插件 ID，字母开头，仅含大小写字母/数字/`_`/`-` |
| `tool` / `feature` / `order` | 菜单按 `tool` 聚合，同组按 `order` 排页签 |
| `nameZh` / `nameEn` | 建议 `组名 · 功能名` 格式 |
| `category` / `categoryName` | 分类 ID 与中英文显示名 |
| `keywords` / `search` | **必须是字符串数组**（写成对象或数字会导致搜索崩溃） |
| `needs` | 声明构建能力：`serialize`、`formatter`、`polyfills` |
| `component` | 组件入口，如 `/tools/myTool/Encoder.vue` |

## 3. 本地自检

本仓不含构建器（构建器在内核仓），因此维护者需把内核仓克隆到与本仓**同级**的目录，只用它提供的 `tools-builder/builder/build.mjs`，不需要修改内核代码：

```bash
# 目录布局：同级两目录
#   CtoolX-Microkernel/   ← 提供 builder/sdk/core
#   CtoolX-Plugins/       ← 你 fork 的插件库仓

cd ../CtoolX-Microkernel
CTOOLX_KERNEL_ROOT="$PWD" \
CTOOLX_PLUGINS_ROOT="$PWD/../CtoolX-Plugins" \
node tools-builder/builder/build.mjs --only=<plugin-id>
```

上述命令只生成 `../CtoolX-Plugins/catalog/plugins/<plugin-id>.html`，不改写 `catalog.json`。如需模拟 CI 的增量合并，再加 `--merge-catalog`（会更新本地 `catalog.json`，**提交 PR 时不要包含 `catalog/` 的改动**，由 CI 生成）：

```bash
CTOOLX_KERNEL_ROOT="$PWD" \
CTOOLX_PLUGINS_ROOT="$PWD/../CtoolX-Plugins" \
node tools-builder/builder/build.mjs --only=<plugin-id> --merge-catalog
```

检查清单：
- 源码不 import 其他插件目录（跨工具公共代码复制到自己的 `src/`）；
- 产物为单内联 `<script>` + `<style>`，零外链；Worker 用内联 Blob；
- 跨域请求走 `window.$ctool.proxyFetch`（需在内核白名单内），不要直接 fetch；
- 中英文词条齐全，菜单分组与页签顺序正确，沙箱内真实输入验证输出。

## 4. 提交 PR

- PR 只含 `plugins/<plugin-id>/` 一个目录的变更；
- `.github/CODEOWNERS` 会自动把对应维护者加为 reviewer；
- CI 会自动做五件事：检测变更 ID → 只编译这些插件 → 增量合并 `catalog.json` 并计算 SHA-256 → 校验目录完整性后部署 Pages → **把生成的 `catalog/` 回写 `main`**（保证下一次 PR 的增量基线不会退回旧目录）；
- 任一插件构建失败，CI 返回非零并阻止部署，不会影响线上已有插件。

## 5. 删除或重命名插件

删除 `plugins/<plugin-id>/` 并提交 PR 即可；CI 的 `--prune` 会同步移除 `catalog.json` 条目与对应 HTML。修改 `id` 等同于「删除旧 ID + 新增新 ID」，请勿只重命名目录而不改 `manifest.json`。
