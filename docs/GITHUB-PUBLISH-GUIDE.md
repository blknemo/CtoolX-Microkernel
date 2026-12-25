# CtoolX GitHub 发布与协作教程

这份教程面向「会用 git，但不熟悉 GitHub 配套设施」的人。目标是把本地这套 CtoolX 微内核安全、干净地发到 GitHub，并让插件维护者能各自只提交自己的插件，互不干扰。

**当前状态：代码与配置已全部落地在本地，尚未执行任何 git commit / push，也尚未在 GitHub 建仓。**

---

## 一、先建立整体心智模型

### 1.1 为什么不能只建一个仓库

CtoolX 的核心价值是「内核与插件彻底分离」。如果放在一个仓库里：

- 插件维护者必须有整个仓库的写权限 → 能改内核、改 manifest 权限、改构建脚本，隔离形同虚设；
- 每次内核改一个字，CI 都要重编 74 个插件；每次新增一个插件，又可能触发内核重新打包；
- 插件目录要静态托管，和内核源码混在同一个分支里，权限与部署边界模糊。

所以拆成**两个仓库**：

| 仓库 | 放什么 | 谁有写权限 | 产出 |
|---|---|---|---|
| `blknemo/CtoolX-Microkernel` | 内核源码、sdk、构建器、模板、CI | 核心维护者 | `ctoolx_chrome.zip`（0 内置工具） |
| `blknemo/CtoolX-Plugins` | 74 个插件源码、`catalog/`、Pages CI | 各插件维护者（按目录授权） | `https://blknemo.github.io/CtoolX-Plugins/catalog.json` |

用户装一次内核 zip，以后所有插件都从插件库仓的静态目录按需下载，校验 SHA-256 后存进 `chrome.storage.local`。**内核发版和插件上架完全解耦。**

### 1.2 为什么用 GitHub Pages 而不是 API 服务器

`catalog.json` 和 `plugins/*.html` 全是静态文件，不需要后端、不需要数据库、不需要鉴权。GitHub Pages 就是「把仓库里的静态文件免费发布成一个公网网站」的服务，零运维成本，还自带 HTTPS 和 CDN。

你账号里已有一个 `blknemo.github.io`（2018 年的 Jekyll 博客）。**不建议把插件目录塞进博客仓库**：Jekyll 会扫描并处理目录里的文件，模板引擎可能干扰 1MB 级的单文件 HTML，而且博客改版容易误删插件。项目 Pages（`https://blknemo.github.io/CtoolX-Plugins/`）有独立的仓库和独立部署流水线，更干净。

### 1.3 关键名词对照（GitHub 平台概念）

| 名词 | 含义 | 在本项目里的角色 |
|---|---|---|
| Repository | 仓库，一个项目的代码与历史 | 内核仓、插件库仓各一个 |
| Branch | 分支，默认 `main` | 插件库仓 `main` 一_push_ 就触发目录发布 |
| Commit / Push | 本地保存快照 / 推送到 GitHub | 本教程要求你确认后再 push |
| Tag | 给某个 commit 打的标签，如 `v2.5.0` | 推送 `v*` 标签触发内核 Release |
| Release | GitHub 的「正式发行版」页面，可附下载文件 | 挂 `ctoolx_chrome.zip` 给用户下载 |
| Actions | GitHub 的云端自动化流水线（CI） | 自动编译插件、校验、部署 Pages |
| Workflow | 一条 `.github/workflows/*.yml` 定义的流水线 | `kernel-release.yml`、`catalog-pages.yml` |
| Artifact | 某次 Actions 运行产出的文件 | 构建好的 zip / Pages 站点包 |
| GitHub Pages | 静态站点托管 | 托管 `catalog.json` 与插件 HTML |
| CODEOWNERS | 按文件路径指定自动 reviewer 的规则文件 | 让维护者只审自己负责的插件目录 |
| Fork / Pull Request | 复制仓库到个人账号 / 请求合并 | 插件维护者的标准贡献方式 |
| Permissions | 仓库权限设置 | Pages 需要 `pages: write` 与 `id-token: write` |

---

## 二、代码里已经做了哪些改动（以及为什么）

### 2.1 内核默认目录地址

`packages/ctool-core/src/kernel/marketplace.ts`

```ts
export const DEFAULT_CATALOG_URL = "https://blknemo.github.io/CtoolX-Plugins/catalog.json";
```

**为什么**：之前是空串，意味着每个人装完扩展都要手动填一次目录地址。现在内置官方 Pages 地址，开箱即用；用户仍可在「插件管理 → 插件库地址」改成自建目录、jsDelivr 镜像或本机 `http://127.0.0.1:18766/catalog.json`，覆盖值存在 `localStorage` 的 `ctoolx_catalog_url`，优先级更高。

**这不违反「0 内置工具」**：内置的是地址，不是插件源码或分类，扩展包里依然没有一行工具代码。

### 2.2 构建器支持双仓与增量合并

`tools-builder/builder/build.mjs`

新增三个环境变量，把「内核仓路径」和「插件库仓路径」解耦：

```bash
CTOOLX_KERNEL_ROOT=<内核仓路径>       # 提供 packages/ctool-core、sdk、builder
CTOOLX_PLUGINS_ROOT=<插件库仓路径>     # 提供 plugins/<id>/ 与 catalog/
```

新增三个参数：

| 参数 | 含义 | 解决什么问题 |
|---|---|---|
| `--only=id1,id2` | 只构建指定插件 | 维护者本地只编自己的插件 |
| `--changed` | 用 git diff 自动找出变更插件 ID | PR 里不用手写 ID 列表 |
| `--merge-catalog` | 把本次结果**增量合并**进现有 `catalog.json` | 不重写其他 73 个插件的 SHA-256 |
| `--prune` | 清理源码已删除的旧条目与 HTML | 删除插件时目录同步 |

**为什么不用全量重建**：74 个插件全量构建耗时较长且可能触发 Node OOM；更关键的是多人协作时，A 提交一个插件却把 B 的插件 HTML 全部重编一遍，会产生海量无意义 diff，还可能因为构建环境细微差异改变别人的 SHA-256。

**失败保护**：本次构建有任一插件失败时进程返回非零，CI 会阻止合并与部署，不会把半成品推上线。

**依赖解析兜底**：双仓下插件源码可能 checkout 在内核仓目录树外，向上找不到 `node_modules`。新增了一个 `resolveId` 插件，只对插件目录内发起的裸包 import 回退到 `packages/ctool-core/node_modules` 解析，且排在 Vite 内置 alias 之后，不会破坏 `@/tools/` 的隔离规则。

> 实测发现：把插件库仓 checkout 在内核仓目录树内（CI 采用此布局）时，产物与本地单仓构建**字节级完全一致**；独立目录布局也能构建成功，但打包体积会多约 60KB（tree-shaking 差异）。所以 CI 固定用树内布局。

### 2.3 两条 CI 工作流

| 文件 | 何时运行 | 做什么 |
|---|---|---|
| `.github/workflows/kernel-release.yml` | 推 `v*` 标签或手动触发 | 构建纯内核 zip → 校验不含插件 → 上传 Release / Artifact |
| `.github/workflows/catalog-pages.yml` | 插件库仓 `main` 更新 | 检测变更 ID → 增量构建 → SHA-256 完整性自检 → 部署 Pages → **回写 `catalog/` 到仓库 `main`** |

`catalog-pages.yml` 里有一行保护：

```yaml
if: github.repository == 'blknemo/CtoolX-Plugins'
```

**为什么**：在拆仓完成前，这份文件也存在于内核仓；加上这行条件，内核仓即使推到 `main` 也不会误触发插件目录部署。

### 2.4 拆仓脚本与审阅规则

- `scripts/split-plugin-repo.mjs`：默认 `--dry-run` 只预览，加 `--apply` 才复制生成同级 `CtoolX-Plugins/` 目录，加 `--remove-source` 才清理源目录。**不执行任何 git 命令**。
- `scripts/pack-chrome.mjs`：固化了内核打包逻辑（合并 core dist + chrome 资源、替换 manifest 占位符、移走旧哈希资产），CI 与本地共用同一份。
- `.github/CODEOWNERS` 与 `tools-builder/plugin-repo/CODEOWNERS`：按路径自动指派 reviewer。

---

## 三、从零开始的操作步骤

### 步骤 1：在 GitHub 创建两个空仓库

打开 <https://github.com/new>，建两个仓库，**都不要勾选** Add a README / .gitignore / license（避免首次 push 冲突）：

1. `CtoolX-Microkernel`（Public）
2. `CtoolX-Plugins`（Public）

> 为什么要 Public：GitHub Pages 对公开仓库免费开放；私有仓库的 Pages 需要付费的 Pro 计划。插件目录本身也是公开分发的，没有保密需求。

### 步骤 2：本地生成插件库仓目录

```bash
cd D:/BC/Projects/WorkBuddy/spaces/2026_12_23_08-44-58/CtoolX-Microkernel

# 先预览，确认要复制哪些东西
node scripts/split-plugin-repo.mjs

# 确认无误后执行复制（默认保留源目录，最安全）
node scripts/split-plugin-repo.mjs --apply
```

执行后会在同级得到 `D:/BC/Projects/WorkBuddy/spaces/2026_12_23_08-44-58/CtoolX-Plugins/`，里面包含 `plugins/`、`catalog/`、`.github/workflows/catalog-pages.yml`、`CODEOWNERS`、`CONTRIBUTING.md`、`README.md`。

等你两边都推送并验证通过后，可以再决定是否运行 `--apply --remove-source` 把内核仓里的插件源码与 `catalog/` 清掉，让内核仓真正变成 0 插件。

### 步骤 3：推送内核仓

```bash
cd D:/BC/Projects/WorkBuddy/spaces/2026_12_23_08-44-58/CtoolX-Microkernel

# 把 origin 指向你的新仓，upstream 保留指向 baiy/Ctool 便于同步上游
git remote add origin https://github.com/blknemo/CtoolX-Microkernel.git
git add -A
git commit -m "feat: CtoolX microkernel with plugin catalog and batch install"
git branch -M main
git push -u origin main
```

**首次推送需要 GitHub 身份认证**：用 Personal Access Token（PAT）或 GitHub Desktop 登录，不能直接用账号密码。最省事的是装 [GitHub Desktop](https://desktop.github.com/) 登录一次，之后 `git push` 会自动走它的凭据；命令行方式则去 Settings → Developer settings → Personal access tokens → Tokens (classic) 生成勾选 `repo` 权限的 token，在提示输入密码时粘贴 token。

### 步骤 4：发布内核扩展包（打 tag）

```bash
git tag v2.4.0
git push origin v2.4.0
```

推送 `v*` 标签会触发 `kernel-release.yml`：Actions 构建 zip 并自动创建 Release。去仓库 **Actions** 标签页可看运行日志，完成后在 **Releases** 页下载 `ctoolx_chrome.zip`。

> 也可以不建 tag，直接在 Actions 页手动点 `kernel-release` → `Run workflow`，产物在本次运行的 Artifacts 里下载，不会创建正式 Release。

### 步骤 5：推送插件库仓并开启 Pages

```bash
cd D:/BC/Projects/WorkBuddy/spaces/2026_12_23_08-44-58/CtoolX-Plugins
git init
git add .
git commit -m "init plugin catalog"
git branch -M main
git remote add origin https://github.com/blknemo/CtoolX-Plugins.git
git push -u origin main
```

然后打开 `https://github.com/blknemo/CtoolX-Plugins/settings/pages`：

- **Build and deployment → Source**：选 **GitHub Actions**（**不要**选 "Deploy from a branch"）。
  原因：我们的 `catalog-pages.yml` 用官方 `actions/deploy-pages` 上传构建后的 `site/` 目录，这是 GitHub 现在推荐的部署方式，也支持构建前做 SHA-256 校验。
- 保存后，回到 **Actions** 页，会看到 `catalog-pages` 自动运行（若没自动触发，点 `Run workflow` 手动跑一次）。
- 等待绿色完成，访问 `https://blknemo.github.io/CtoolX-Plugins/catalog.json`，能看到 JSON 且 `plugins.length === 74` 即成功。

**验证插件 HTML 也能访问**：

```bash
curl -I https://blknemo.github.io/CtoolX-Plugins/plugins/aes-decrypt.html
```

返回 200 且带 `Access-Control-Allow-Origin: *` 即可（GitHub Pages 默认带该头，扩展页跨域拉取不会失败；`manifest.json` 也已经预埋 `https://*.github.io/*` 权限）。

### 步骤 6：在扩展里切换到官方目录

如果之前填过 `http://127.0.0.1:18766/catalog.json`，打开 CtoolX → 插件管理 → 插件库地址，改成：

```text
https://blknemo.github.io/CtoolX-Plugins/catalog.json
```

点刷新，74 个插件出现即可勾选批量安装。国内若访问慢，可换成 jsDelivr 镜像：

```text
https://cdn.jsdelivr.net/gh/blknemo/CtoolX-Plugins@main/catalog/catalog.json
```

`resolvePluginUrl()` 会自动从目录地址推导 `plugins/<id>.html` 的 URL，所以填 `.../catalog.json` 或 `.../catalog/` 都可以。

### 步骤 7：维护者新增一个插件（日常协作流程）

1. 维护者 Fork `CtoolX-Plugins`，从内核仓 `tools-builder/_template/` 复制骨架到自己的 `plugins/<id>/`；
2. 只改 `manifest.json`、`src/`、`i18n/`（字段协议见 `tools-builder/README.md` 和插件库仓 `CONTRIBUTING.md`）；
3. 本地自检（双仓下需显式指定两个仓根）：
   ```bash
   cd ../CtoolX-Microkernel
   CTOOLX_KERNEL_ROOT="$PWD" \
   CTOOLX_PLUGINS_ROOT="$PWD/../CtoolX-Plugins" \
   node tools-builder/builder/build.mjs --only=<id>
   ```
4. 提 Pull Request，PR 只包含 `plugins/<id>/`（**不要提交 `catalog/`，它由 CI 统一生成并回写**）；
5. `CODEOWNERS` 自动指派 reviewer；CI 自动增量构建、校验 SHA-256、部署 Pages，并把生成的 `catalog/` 提交回 `main`；
6. 合并后用户打开扩展就能在插件库看到新插件，内核 zip 不需要重新发版。

> **为什么 CI 必须回写 `catalog/`**：`--merge-catalog` 以仓库里已有的 `catalog.json` 为基线。如果 CI 只把产物部署到 Pages 而不回写仓库，第二次 PR 时 check out 到的仍是旧目录，本次只构建新插件，上一次新增/更新的插件就会从线上目录静默消失。回写只改 `catalog/`，而 workflow 的 push 触发路径只监听 `plugins/` 与工作流文件，因此不会造成循环部署。

---

## 四、常见问题与排查

| 现象 | 原因 | 处理 |
|---|---|---|
| Pages 地址 404 | 没开 Pages，或 Source 选了分支但目录下没有 `index.html` | Settings → Pages 选 **GitHub Actions**，重跑 `catalog-pages` |
| Actions 报权限错误 | 首次部署 Pages 缺少写权限 | Settings → Actions → General → Workflow permissions 选 **Read and write permissions**，并允许 Actions 创建 PR（如提示） |
| Actions 构建失败 | 某个插件编译报错，或 `keywords` 不是数组 | 看 Actions 日志的 `[1/N] FAIL <id>`；失败时 CI 不会部署，线上不受影响 |
| 扩展里目录加载失败 | 地址写错或网络不通 | 在浏览器直接打开目录 URL 看是否返回 JSON；本机开发可用 `node <临时目录>/catalog-server.mjs` |
| jsDelivr 显示旧插件 | CDN 缓存（通常几分钟） | 等缓存过期，或在 URL 后加 `?v=时间戳`；SHA-256 校验能保证即使拿到旧目录也不会静默装错代码 |
| 装好的插件目录挂了还能用吗 | 能 | 安装时 HTML 已写入 `chrome.storage.local`，断网/目录失效均不影响已装插件 |

---

## 五、命令速查

```bash
# 本地全量构建 74 个插件 + 重写 catalog.json
node tools-builder/builder/build.mjs

# 只构建某插件（本地调试，不改 catalog.json）
node tools-builder/builder/build.mjs --only=aes-decrypt

# 模拟 CI 增量合并（双仓路径）
CTOOLX_KERNEL_ROOT=<内核仓> CTOOLX_PLUGINS_ROOT=<插件库仓> \
  node tools-builder/builder/build.mjs --only=aes-decrypt --merge-catalog

# 组装纯内核扩展目录
node scripts/pack-chrome.mjs

# 预览 / 执行拆仓
node scripts/split-plugin-repo.mjs
node scripts/split-plugin-repo.mjs --apply
```

---

## 六、为什么这样设计（一句话总结）

**两仓**守住权限边界，**Pages** 零成本静态托管目录，**Actions** 保证每次上架都自动校验 SHA-256，**增量合并**让多人协作不互相覆盖，而**固定扩展 ID + 0 内置工具**让用户只装一次内核、终身按需取插件。
