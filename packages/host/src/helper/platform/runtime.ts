/**
 * 宿主平台运行时探测（扩展宿主层）。
 *
 * 为什么这里只做「选 adapter」：
 *   platform 单例已下沉到 @ctoolx/ui/helper/platform（内核与插件共用同一份），
 *   原内核 Runtime 类的门面方法（webSecurity / initialize(storage, router) / call /
 *   storage / openUrl / getLocale）已由 ui 的 Platform 内部 Facade 提供。
 *   宿主层只剩一件事：探测当前环境是哪个平台（chrome/edge/firefox/utools/tauri），
 *   把对应 adapter 作为平台运行时交给 ui 的 platform 单例。
 *
 * 未命中任何 adapter 时返回 undefined：platform 单例保持内置的 web 兜底（行为与原实现一致）。
 */
import {PlatformRuntime} from "@ctoolx/ui/helper/platform";
import {runtime as edge} from "ctool-adapter-edge";
import {runtime as chrome} from "ctool-adapter-chrome";
import {runtime as firefox} from "ctool-adapter-firefox";
import {runtime as utools} from "ctool-adapter-utools";
import {runtime as tauri} from "ctool-adapter-tauri";

const platforms: PlatformRuntime[] = [edge, chrome, firefox, utools, tauri];

/** 命中 adapter 平台时返回其运行时；普通 Web 环境返回 undefined（ui 保持 web 兜底） */
export const hostRuntime: PlatformRuntime | undefined = platforms.find((platform) => platform.is());
