# CtoolX 官方插件开发规范（维护者指南）

本目录是**官方插件的构建期隔离区**。内核（`packages/ctool-core`）不含任何工具业务代码；每个插件是一个自包含目录，构建后产出 `../CtoolX-Plugins/catalog/plugins/<id>.html`（单文件 HTML，CSS/JS/图片全内联）与 `../CtoolX-Plugins/catalog/catalog.json`（含 SHA-256）。

> **双仓约定（重要）**：正式插件源码已物理拆到同级插件库仓 `../CtoolX-Plugins/plugins/<id>/`，由该仓的 `.github/workflows/catalog-pages.yml` 调用本目录的 `builder/build.mjs` 构建并部署 Pages。本目录的 `plugins/` 与内核仓 `catalog/` 是拆仓过渡副本，仅作本地回退；**维护者不要修改内核仓里的副本**，否则改动不会进入插件库仓与线上目录。本地构建请显式指定 `CTOOLX_KERNEL_ROOT` 与 `CTOOLX_PLUGINS_ROOT`（见第 5 节）。

新维护者只需看懂这份文档，就能独立新增、修改、分组和发布插件，不需要理解内核实现。

---

## 1. 分层与隔离约定（L3）

```
tools-builder/
├── builder/build.mjs      # 目录驱动的构建器：只认 manifest 协议，不认识任何具体工具名
├── builder/order.mjs      # 菜单布局默认值（分类顺序 / 分类内工具顺序 / 默认常用），写进 catalog.json
├── sdk/                   # 插件共享的兼容运行时（$ctool 桥、组件注册、空路由表等）
├── plugins/<id>/          # 74 个官方插件的过渡副本（正式源码在 ../CtoolX-Plugins/plugins/<id>/）
│   ├── manifest.json      # 插件清单（构建期 + 运行期协议）
│   ├── src/...            # 业务源码，跨工具公共代码已复制到自身目录
│   └── i18n/{zh_CN,en}.json
├── _template/             # 新插件骨架，复制它开始写
└── generated/             # 构建临时产物（不要手工修改）
```

构建器对 `/tools/`、`@/tools/` 的别名**只指向当前插件目录**，因此插件之间在源码与构建期互不可见；需要额外能力时在 `manifest.needs` 中声明，而不是 import 别的插件。

---

## 2. 两种插件形态

| 形态 | 位置 | 适用 | 入口 |
|---|---|---|---|
| **官方目录插件** | `../CtoolX-Plugins/plugins/<id>/`（内核仓内为过渡副本） | 随公共插件库分发、需要版本与 SHA-256 校验 | `CTOOLX_PLUGINS_ROOT=... node tools-builder/builder/build.mjs` |
| **用户手写单文件 HTML** | 扩展界面「插件管理 → 我的插件 → 新增插件」 | 个人临时工具、快速验证 | 直接在表单里写 HTML，通过 `window.$ctool` 调宿主能力 |

两者在运行期走同一条链路：`installCustomPlugin()` → `chrome.storage.local` 分键落盘 → `applyAll()` → 沙箱 iframe 执行。

---

## 3. `manifest.json` 字段协议

以 `plugins/base64-decoder/manifest.json` 为例：

```json
{
  "id": "base64-decoder",
  "tool": "base64",
  "feature": "decoder",
  "order": 1,
  "directory": "base64",
  "component": "/tools/base64/Decoder.vue",
  "nameZh": "Base64 · 解码",
  "nameEn": "Base64 · Decoder",
  "description": "Base64",
  "category": "encryption",
  "categoryName": { "zh": "加解密/签名", "en": "Encryption / Signature" },
  "categories": ["encryption", "encoder_decoder"],
  "keywords": ["base64", "decoder", "Base64", "解码", "Decoder"],
  "search": ["base64", "decoder", "解码", "jiema", "jm"],
  "version": "1.0.0",
  "source": "ctool",
  "needs": {
    "serialize": false,
    "formatter": false,
    "polyfills": ["buffer", "process"]
  }
}
```

### 必填与核心字段

| 字段 | 说明 |
|---|---|
| `id` | 全局唯一，匹配 `^[a-zA-Z][a-zA-Z0-9_-]*$`。同时是存储键、HTML 文件名与导入导出主键；**允许大写字母**（原版 Ctool 的 `arm-armToHex` 等 18 个 ID 含大写）。 |
| `tool` | **逻辑工具组名**，决定菜单归属。多个插件声明同一个 `tool` 时，菜单合并为一个工具，通过顶部页签切换，与原版 Ctool 一致。缺省回退为 `id`（独立成组）。 |
| `feature` | **组内功能名**，决定页签文案与路由末段。缺省回退为 `"default"`。 |
| `order` | 组内页签排序号，数字越小越靠前；同级按 `feature` 字母序。来自原版 Ctool `_tools[tool].feature` 的下标，新增插件可自行指定。 |
| `nameZh` / `nameEn` | 展示名，约定格式为 **`组名 · 功能名`**（如 `Base64 · 解码` / `Base64 · Decoder`）。内核按 ` · ` 拆分生成菜单工具名与页签名。 |
| `toolName` / `toolNameEn` | 可选，显式覆盖组显示名；缺省时取 `nameZh` / `nameEn` 中 ` · ` 之前的部分。 |
| `directory` / `component` | 构建期入口：`/tools/<directory>/<Xxx>.vue`，相对于当前插件的 `src/`。 |
| `category` | 分类 key（如 `encryption`、`conversion`、`check`、`generate`、`encoder_decoder`、`other`、`plugin`）。组内所有插件应声明同一分类，以第一个为准。 |
| `categoryName` | 分类中英文名 `{zh, en}`；内核语言包不内置任何领域分类名，菜单分类显示完全由此字段驱动。 |
| `categories` | 插件库筛选用的附加分类列表（可跨分类展示）。 |
| `keywords` / `search` | 搜索关键词与拼音检索词，运行时即时匹配；**必须是字符串数组**（如 `["base64", "解码"]`）。内核对目录、导入包与旧存储里的非数组值会做兼容归一化（字符串按逗号拆分，其它非法值忽略），但新插件请严格按数组声明，避免检索词丢失。 |
| `version` | 语义化版本，用于插件库判断更新。 |
| `needs` | 构建能力声明，见第 6 节。 |

---

## 4. 菜单聚合规则（重点）

这是「源码继续细拆、菜单回到原版」的关键约定，**写插件前务必读懂**：

1. **分组键是 `tool`**：内核 `applyAll()` 把所有启用插件按 `(record.tool || record.id)` 分组，一次性调用 `registerRuntimeTool(tool, category, [feature1, feature2, ...])`，复用 Ctool 原生 `Tool / Feature / Category` 模型。
2. **页签顺序**由 `order` 升序决定，同级按 `feature` 名字母序。因此 `base64-encoder(order=0)` + `base64-decoder(order=1)` 显示成 `编码 / 解码`，与原版一致。
3. **旧数据升级**：老版本落盘的插件记录没有 `tool`/`feature`/`order`，`registry.initialize()` 会自动从已配置的公共目录按 `id` 补齐并回写；目录不可达时按公共库 74 个 ID 统一的 `<tool>-<feature>` 规则推断，无需手工重装。
4. **i18n 注入规则**：
   - 多页签组：`tool_<tool>` ← 组名（`toolName` 或 `name` 中 ` · ` 之前），`tool_<tool>_<feature>` ← 页签名（` · ` 之后）。例如 `tool_base64 = "Base64"`、`tool_base64_decoder = "解码"`。
   - 单功能组：`tool_<tool>` ← 完整名称（如 `tool_hash = "哈希(hash)"`），不显示页签行。
   - 同时保留 `tool_<id>` 便于按插件 ID 直接查文案。
5. **按需安装动态生效**：只安装了 `base64-decoder` 时，菜单只有一个 `Base64` 工具、没有页签行；再装 `base64-encoder` 后自动出现 `编码 / 解码` 两个页签。卸载其一，页签立即减少。
6. **路由映射**：
   - 单功能：`/tool/plugin/<tool>`
   - 多页签：`/tool/plugin/<tool>/<feature>`
   `Content.vue` 用 `(tool, feature)` 校验 `operate.access`，`PluginHost.vue` 用 `registry.resolvePluginRecord(tool, feature)` 找到实际插件记录并加载对应沙箱 iframe。
7. **手写插件自定义分组**：在「新增插件」表单填「工具组 / 功能名」即可加入已有组，例如填 `tool = base64`、`feature = encoder`、`name = "Base64 · 编码"`，就能与公共库的同组插件合并显示；留空则独立成一个工具。
8. **分类顺序与「常用」（布局元数据，配置化而非沙箱插件）**：`catalog.json` 顶层可下发 `categoryOrder`（分类栏顺序）、`categoryToolOrder`（各分类下工具顺序）、`common`（默认常用清单），由 `tools-builder/builder/order.mjs` 生成，内核不写死任何顺序。
   - 内核只按这份清单排**已安装**的工具；未安装的不会出现，保持按需安装语义。
   - 「常用」与原版一样位于分类栏首位，顺序即「设置 → 常用工具」里拖拽的顺序；用户拖拽一次后写入 `ctoolx_common_customized`，目录后续下发的 `common` 不再覆盖个人偏好。
   - 想分发一套「布局包」，只需托管一份带不同 `categoryOrder` / `common` 的 `catalog.json`，无需改内核或执行任何插件代码。

> 命名约定：`nameZh`/`nameEn` 必须带 ` · ` 分隔符，否则内核无法拆出组名与页签名（会退化为整串作为组名，且多页签时两组名字重复）。

---

## 5. 从零新增一个官方插件

以新增 `我的工具 · 编码` / `我的工具 · 解码` 两个功能为例：

1. **复制骨架**（分仓后复制到插件库仓，不要放进内核仓）：
   ```bash
   cp -r tools-builder/_template ../CtoolX-Plugins/plugins/myTool-encoder
   cp -r tools-builder/_template ../CtoolX-Plugins/plugins/myTool-decoder
   ```
2. **改 `manifest.json`**：
   - `id`：`myTool-encoder` / `myTool-decoder`（唯一）
   - `tool`：两者都填 `myTool`（这是合并的关键）
   - `feature`：`encode` / `decode`；`order`：`0` / `1`
   - `nameZh`：`我的工具 · 编码` / `我的工具 · 解码`；`nameEn` 对应英文
   - `directory`：`myTool`；`component`：`/tools/myTool/Encoder.vue` / `Decoder.vue`
   - `category` 与 `categoryName` 保持一致；按需调整 `needs`
3. **写业务组件**：放到 `src/myTool/Encoder.vue`、`Decoder.vue`。跨工具用到的公共代码复制到本插件 `src/` 下，不要 import 别的插件目录。
4. **写私有词条**：`i18n/zh_CN.json`、`i18n/en.json`，只放本插件用到的 key（公共 UI 词条由构建器从内核公共语言包自动补齐）。
5. **单插件构建调试**（只产出 HTML，不重写 `catalog.json`；双仓下必须显式给两个仓根）：
   ```bash
   CTOOLX_KERNEL_ROOT="$PWD" \
   CTOOLX_PLUGINS_ROOT="$PWD/../CtoolX-Plugins" \
   node tools-builder/builder/build.mjs --only=myTool-encoder,myTool-decoder
   ```
6. **全量重建并刷新目录**（会重写 `../CtoolX-Plugins/catalog/catalog.json` 中全部插件的 SHA-256 与分组元数据）：
   ```bash
   CTOOLX_KERNEL_ROOT="$PWD" \
   CTOOLX_PLUGINS_ROOT="$PWD/../CtoolX-Plugins" \
   node tools-builder/builder/build.mjs
   ```
   因单次全量构建 74 个插件可能触发 Node OOM，可按机器内存分批构建后再统一生成 `catalog.json`。

---

## 6. `needs` 能力声明与沙箱约束

| `needs` 字段 | 作用 |
|---|---|
| `serialize: true` | 切换到 `compat-register-serialize.ts`，注册 `SerializeInput` 等序列化组件 |
| `formatter: true` | 不打 `compat-formatter.ts` 恒等垫片，引入真正的格式化引擎 |
| `polyfills: [...]` | 注入 `vite-plugin-node-polyfills`（如 `buffer`、`process`、`crypto`） |

沙箱是 `sandbox.html` 的 opaque origin iframe，因此：

- **所有 CSS 与 JS 必须内联**（构建器负责内联；手写单文件 HTML 要自己写 `<style>` / `<script>`）；外链 JS/CSS/图片不会加载。
- **Worker 必须用内联 Blob**：`new URL('./worker', import.meta.url)` 在单文件沙箱里会请求不存在的 `/worker-*.js`，bcrypt / sign 已改为 Blob 方案可作参考。
- 宿主能力统一通过 `window.$ctool`：`copy(text)`、`paste()`、`notify(msg, level)`、`storage.get/getAll/set/remove(key)`（按插件 ID 隔离）、`openUrl(url)`、`proxyFetch({url, method, headers, body})`、`getTheme()`、`getLocale()`。
- **在线能力**：沙箱无扩展 host 权限，跨域请求须经 `$ctool.proxyFetch` 由宿主代发；白名单为 `ctool-config/src/proxy.ts` 的 `domains` 与 manifest `host_permissions` 的交集（目前仅 `armconverter.com`、`api.jdoodle.com`），且不带用户 Cookie。官方插件沿用 `@/helper/proxy`，构建时由 `sdk/compat-proxy.ts` 自动接到这条桥；开启「网络请求代理」时由宿主统一加 `Ctool-Proxy-Url` 头，插件无需感知。
- **历史记录**：插件沿用 `@/store/action` / `@/helper/history`，经 `sdk/compat-storage.ts` 写入 `tool_history_<tool>_<feature>`；宿主桥会把该键镜像到宿主历史面板，因此「历史」图标、角标、查看与加载对插件自动生效，插件无需额外 API。
- `localStorage` 在 opaque origin 沙箱不可直接使用，一律走 `$ctool.storage`。
- 插件私有数据存于宿主扩展页的 localStorage（键前缀 `ctool_plugin_data_<id.length>_<id>_`，长度前缀避免跨插件键歧义）；**插件清单与 HTML 源码存于 `chrome.storage.local`**，清缓存不会丢。

---

## 7. 发布与验收清单

1. `catalog/` 原样静态托管（GitHub Pages / jsDelivr / 自建服务），在插件管理里填 `catalog.json` 地址并刷新目录。
2. 发布包由 `packages/ctool-core/dist` 与 `manifest.json` 打包生成（`_release/ctoolx_chrome.zip`），扩展包内**不含**任何插件 HTML。
3. 提交前自检：
   - [ ] `id` 符合正则且不与已有插件冲突；`tool` / `feature` / `order` 正确，`nameZh` 与 `nameEn` 都带 ` · `
   - [ ] `categoryName` 中英文齐全；`i18n/zh_CN.json` 与 `i18n/en.json` 包含插件用到的全部 key
   - [ ] 构建产物为单内联 `<script>` + `<style>`，零外链；`catalog.json` 的 `sha256` 与 HTML 实测一致
   - [ ] 在「插件库」安装该插件 → 菜单分组与页签顺序正确 → 沙箱内真实输入并验证输出
   - [ ] 只装组内一个功能、再装另一个、卸载其一，三种状态下菜单页签均符合预期
   - [ ] 导出插件包 → 导入插件包，`tool` / `feature` / `order` 不丢失
