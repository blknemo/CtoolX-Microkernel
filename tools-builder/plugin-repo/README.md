# CtoolX-Plugins · 公共插件库

本仓库只存放 CtoolX 的插件源码与编译产物，**与内核代码完全分离**。

- 公共目录地址（GitHub Pages）：`https://blknemo.github.io/CtoolX-Plugins/catalog.json`
- 国内加速镜像（jsDelivr）：`https://cdn.jsdelivr.net/gh/blknemo/CtoolX-Plugins@main/catalog/catalog.json`

在 CtoolX 扩展「插件管理 → 插件库地址」填入上述任一地址即可浏览、按需安装并校验 SHA-256。已安装插件常驻本地，断网或目录暂时不可达时仍可使用。

## 目录结构

```text
plugins/<plugin-id>/   # 每个插件独立目录：manifest.json + src/ + i18n/
catalog/               # 由 CI 生成并静态托管：catalog.json + plugins/*.html
.github/workflows/     # catalog-pages.yml：增量构建 + 部署 Pages
.github/CODEOWNERS     # 按插件目录指派 reviewer
```

## 新增插件

见 [CONTRIBUTING.md](./CONTRIBUTING.md)。维护者只需提交 `plugins/<你的插件ID>/`，不需要接触内核代码，也不需要手动修改 `catalog.json`（CI 自动生成并校验 SHA-256）。

## 与内核仓的关系

内核仓 `blknemo/CtoolX-Microkernel` 提供 `packages/ctool-core`、`tools-builder/sdk`、`tools-builder/builder` 与 `tools-builder/_template`。本仓 CI 会临时 checkout 内核仓来编译插件源码，但**内核发版与本仓上架互不依赖**。
