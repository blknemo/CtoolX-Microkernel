import {debug} from "@/helper/util"
import {throttle, isArray} from "lodash"

const events = [
    // 显示主题变化
    'theme_change',
    // 切换显示语言
    'locale_change',
    // 窗口高度调整
    'window_height_resize',
    // 组件尺寸更新
    'component_resize',
    // 关闭非当前需要打开扩展页面
    'extend_page_close',
    // 历史变更
    'history_change',
    // 工具切换
    'tool_change',
    // 打开设置页面
    'open_setting',
    // 打开插件管理面板（微内核）
    'open_plugin_manager',
    // 插件库下发了菜单布局元数据（微内核）
    'catalog_layout_applied',
    // 页面内容一建清空
    'content_clear'
] as const

type Event = typeof events[number]
const eventName = (name: Event) => `ctool_${name}`

type Listener = () => void

const event = {
    dispatch(name: Event, option: any = "") {
        debug(`dispatch event:${name}${option ? ` option ${option}` : ""}`)
        // 透传 option 到 CustomEvent.detail：允许「空态强制打开插件库」这类不希望被 toggle 关闭的调用
        window.dispatchEvent(new CustomEvent(eventName(name), {detail: option}))
    },
    addListener(name: Event | Event[], listener: Listener) {
        if (isArray(name)) {
            for (let item of name) {
                this.addListener(item, listener)
            }
            return;
        }
        window.addEventListener(eventName(name), listener)
    },
    removeListener(name: Event | Event[], listener: Listener) {
        if (isArray(name)) {
            for (let item of name) {
                this.removeListener(item, listener)
            }
            return;
        }
        window.removeEventListener(eventName(name), listener)
    }
}

// 获取操作区域高度（实时读取，不做模块级缓存）
// 为什么不用缓存值：sandbox iframe 可能在脚本执行时尚未完成布局，缓存会停在 0；
// 后台/隐藏 iframe 的布局变化也可能不触发 resize，缓存值将永久过期。
// 由消费方（HeightResize）在挂载时直接调用本函数拿到当前高度，主链路少一层状态同步。
export const getMainOperateHeight = (): number => {
    let el = document.querySelector<HTMLElement>('.ctool-main-tool')
    if (!el) {
        return window.innerHeight;
    }
    let styles = window.getComputedStyle(el);
    return Math.ceil(el.clientHeight - (parseFloat(styles['paddingTop']) + parseFloat(styles['paddingBottom'])));
}

export const heightResizeDispatch = throttle(function () {
    event.dispatch('window_height_resize')
    componentResizeDispatch()
}, 500)

export const componentResizeDispatch = throttle(function () {
    event.dispatch('component_resize')
}, 500)

window.addEventListener("resize", () => {
    heightResizeDispatch()
    componentResizeDispatch()
});

export default event




