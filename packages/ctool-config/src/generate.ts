import {allLocales, buildI18n} from "./generate/i18n"
import {buildRoute} from "./generate/router"
import {buildKeywords} from "./generate/keyword"
import {buildIcon} from "./generate/icon"
import {buildAddition, buildData, buildType} from "./generate/fileSystem";
import {copyFileSync} from "fs";
import {join} from "path";

// 路由配置文件
buildRoute();

// 语言包
buildI18n()

// 关键字
buildKeywords()

// icon
buildIcon()

// 工具信息
buildAddition.add('i18n', allLocales)

// 复制其他文件
// 真微内核版不再把仓库 README 复制进扩展包（它是开发文档，不是用户扩展内容）；
// LICENSE 按 MIT 要求保留随包分发。
copyFileSync(join(__dirname, '../../../', 'LICENSE'), join(__dirname, '../../../packages/ctool-core/public', 'LICENSE'))

// 编译数据写入
buildData.write()
buildType.write()
// 真微内核版不生成 ctool.addition.json：内核 UI 文案已由 buildDataTemp.ts 提供，
// 工具关键词与 i18n 全部随各插件自带，避免把构建期元数据打进扩展包。
