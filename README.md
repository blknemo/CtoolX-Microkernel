# CtoolX Microkernel · 真微内核插件版

作者：Nemo（基于 [baiy/Ctool](https://github.com/baiy/Ctool)（MIT）改造，保留上游版权声明），**内核与插件完全分离**：

- 扩展包 `_release/ctoolx_chrome.zip` 约 410KB，**0 内置工具、0 插件文件、0 工具源码、0 工具专用权限**；
- 原版 Ctool 的 74 个功能全部编译为独立单文件 HTML 插件，由公共插件库仓 `blknemo/CtoolX-Plugins` 托管与维护；**插件工具链（builder/sdk/模板/构建依赖）也整体迁入插件库仓的 `toolchain/` 目录**，插件构建、上架与协作完全不依赖本仓；
- 官方公共目录：`https://blknemo.github.io/CtoolX-Plugins/catalog.json`（已内置为默认地址，也可在扩展「插件管理 → 插件库地址」改成自建目录、jsDelivr 镜像或本机静态服务）；按需下载安装并校验 SHA-256，已安装插件常驻本地，断网可用；
- 插件在 `sandbox.html` 的独立 iframe 中运行，只通过 `window.$ctool` 调用宿主能力；
- 运行链式复用 Ctool 的工具注册、路由、搜索、分类与最近使用逻辑，因此 UI 仍保留 Ctool 的布局与交互。

> **仓库边界（2027-01-02 起）**：本仓只包含扩展宿主（`packages/host` 与 `packages/ctool-adapter/*`：沙箱、`$ctool` 桥、插件管理器、平台适配器）。三仓关系：
>
> | 仓库 | 可见性 | 角色 | 依赖 |
> | --- | --- | --- | --- |
> | **CtoolX-Microkernel**（本仓） | 可私有 | 扩展宿主 | → `@ctoolx/plugin-api`、`@ctoolx/ui` |
> | [CtoolX-SDK](https://github.com/blknemo/CtoolX-SDK) | 公开 | 公共层：`@ctoolx/plugin-api`（契约）+ `@ctoolx/ui`（共享 UI/工具库） | 无 |
> | [CtoolX-Plugins](https://github.com/blknemo/CtoolX-Plugins) | 公开 | 插件源码、catalog 与自包含工具链（`toolchain/`） | → `@ctoolx/plugin-api`、`@ctoolx/ui` |
>
> 内核与插件之间**没有直接依赖**，都只依赖公共仓：`window.$ctool` 桥接口、catalog 格式与 `apiVersion` 版本协商以 `@ctoolx/plugin-api` 为准，组件/helper/store/i18n 以 `@ctoolx/ui` 为准，本仓不复制这些实现。

> **维护插件 / 新增插件**：请前往 [CtoolX-Plugins](https://github.com/blknemo/CtoolX-Plugins) 的 `CONTRIBUTING.md`，工具链协议见该仓 `toolchain/tools-builder/README.md`。

> 与原版 Ctool 的关系：本仓库以 baiy/Ctool 的基线提交 `4f9255f` 为起点，未携带上游完整 `.git` 历史；原版 Ctool 的完整 git 仓库与最小改动版改动保留在同级 `../Ctool/` 目录。
> 下方为上游 Ctool 的原版 README，仅作为来源与致谢保留，其中「安装使用 / 功能列表」描述的是原版 Ctool，并非本微内核版。

---

# 程序开发常用工具（上游 Ctool 原版 README）

使用过程中的任何问题或者需要新的工具欢迎提交`Issue`,新工具如果可以提供实现代码就完美了O(∩_∩)O

## 先睹为快

![](https://cdn.jsdelivr.net/gh/baiy/Ctool@master/images/v2.0.0.png)

## 安装使用

### 在线使用

<https://ctool.dev>

### Chrome 安装

- 在 [Chrome 应用商店](https://chrome.google.com/webstore/detail/ipfcebkfhpkjeikaammlkcnalknjahmh) 安装

### 微软 Edge 安装

- 在 [微软 Edge 应用商店](https://microsoftedge.microsoft.com/addons/detail/cihekagpnnadjjplgljkmkpcfiopfplc) 安装

### 火狐 Firefox 安装

- 在 [火狐 Firefox 应用商店](https://addons.mozilla.org/zh-CN/firefox/addon/ctool/) 安装

### Utools 安装

- [utools](https://u.tools/) 插件中心 搜索 `ctool`

### Windows 客户端安装

- 在 [Microsoft 应用商店](https://www.microsoft.com/store/apps/9P63J98XZ0M1) 安装

### 其他桌面客户端安装

- [点击下载](https://github.com/baiy/Ctool/releases)

### aur

```
paru -S ctool-bin
```

## 开发

```
# 安装依赖
pnpm install

# 开发调试
pnpm run dev

# 编译核心文件
pnpm run build

## 打包适配发布平台
// 所有平台
pnpm run release
// chrome
pnpm --filter ctool-adapter-chrome run platform-release
// edge
pnpm --filter ctool-adapter-edge run platform-release
// tauri 无法交叉编译, 请在对应操作系统下运行
pnpm --filter ctool-adapter-tauri run platform-release
// firefox
pnpm --filter ctool-adapter-firefox run platform-release
// utools
pnpm --filter ctool-adapter-utools run platform-release
// web
pnpm --filter ctool-adapter-web run platform-release
```

> 打包适配平台文件存放位置: /_release

## 功能列表

|功能|说明|离线使用 |
|--------------|-------------------------------------------------------------------------------------------------------------------------------|------|
|哈希|`md5`, `sha1`, `sha256`, `sha512`,`sm3`,`批量处理`,`支持文件` |√|
|加密/解密|`AES`,`DES`,`RC4`,`Rabbit`,`TripleDes`,`sm2`,`sm4`|√|
|BASE64编码 |`加密`,`解密`,`支持文件`|√|
|URL编码|`编码`,`解码` |√|
|时间|`时间戳双向转换`,`毫秒` ,`时区`,`时间计算器`|√|
|二维码|`生成`,`解析` |√|
|条形码|`生成` |√|
|汉字转拼音|`声调`,`首字母`,`分隔符`|√|
|IP地址查询 |`运营商`,`城市`|×|
|代码格式化|`js`, `ts`, `html`, `css`, `less`, `scss`, `graphql`, `vue`, `angular`, `markdown`, `json5`, `xml`, `yaml`, `sql`, `压缩` |√|
|Unicode|`双向转换`,`emoji`,`html 实体`,`css 实体` |√|
|进制转换 |`2-64进制`|√|
|正则表达式|`匹配`,`查找`,`替换`  |√|
|随机字符生成器|`批量`,`特殊字符` |√|
|序列化转换|`json`, `xml`, `yaml`, `phpArray`, `phpSerialize`, `properties`|√|
|文本差异化对比|`行`,`单词`,`css`  |√|
|crontab校验|`Crontab`,`规则`,`校验`,`例子`   |√|
|websocket调试  |`websocket`,`在线调试` |×|
|单位换算 |`长度`,`面积`,`体积`,`质量`,`温度`,`压力`,`功率`,`功`,`密度`,`力`,`时间`,`速度`,`数据存储`,`角度`  |√|
|时间计算器|-|√|
|JSON工具 |`格式化`,`校验`,`压缩`,`转义`,`去除转义`,`Unicode转中文`,`中文转Unicode`,`转GET参数`,`Java`, `C#`, `Go`, `Dart`,`csv`,`table`,`Protobuf`,`jsonpath` |√|
|UUID |`在线生成uuid`|√|
|ascii编码转换|`十进制`, `十六进制`, `八进制`, `二进制`, `字符串`|√|
|变量名格式转换|`Var Name`, `var-name`, `VAR_NAME`, `VarName`, `varName`, `var_name`, `var name`  |√|
|jwt解码|`header`, `payload`|√|
|Hex/String转换 |`hex to string`, `string to hex`, `十六进制转字符串`, `字符串转十六进制`|√|
|Hex/Base64转换 |`hex to Base64`, `Base64 to hex`|√|
|文本处理 |`大小写转换`, `中英文标点转换`, `简繁转换`, `替换`, `字符统计`, `行去重`, `添加行号`, `行排序`, `过滤行首尾不可见字符`,`过滤空行`|√|
|html编码 |-|√|
|原码/反码/补码 |`生成` |√|
|ARM/HEX|`互转` |×|
|Bcrypt |`加密`,`验证` |√|
|IP网络计算器|`子网掩码各个进制表示换算,IP地址进制表示换算`  |√|
|SQL参数填充|`Mybatis打印SQL的参数填充`|√|
