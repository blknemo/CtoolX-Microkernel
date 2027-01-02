/**
 * 自定义插件沙箱宿主页
 *
 * 背景：
 *   Chrome MV3 的 extension_pages CSP 禁止执行动态代码（eval / new Function / 外部脚本），
 *   但 manifest 的 sandbox.pages 可以为指定页面声明独立的 sandbox CSP，允许 unsafe-eval，
 *   且该页面运行在不透明源（opaque origin）中，无法访问 chrome.* 与宿主 DOM。
 *   FeHelper 的 dynamic/sandbox.html 正是同一思路。
 *
 * 数据流向：
 *   宿主 PluginHost → postMessage(render, {html: 用户源码}) → sandbox.ts 拆分 HTML/CSS/JS
 *   → 静态结构写入 #ctool-plugin-root，<style> 注入 <head>，<script> 用 new Function 执行
 *   → 插件通过 window.$ctool（由契约包 @ctoolx/plugin-api/client 注入）经 postMessage 调用宿主能力。
 *
 * 为什么用 new Function 而不是创建 <script> 元素：
 *   sandbox CSP 为 "script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'"，
 *   允许 eval 但不允许 inline script 标签；用 new Function(code)() 才与 CSP 严格一致。
 *   new Function 在全局作用域执行，插件中声明的 function / var 可正常跨脚本块共享。
 */
// 客户端实现（postMessage 信封、requestId 配对、超时）已下沉到契约层 @ctoolx/plugin-api/client：
// 本仓只负责把它装到 window.$ctool 上，沙箱页不再自带一份协议实现。
import {installPluginClient} from "@ctoolx/plugin-api/client";

installPluginClient();

const SANDBOX_CHANNEL = "ctool-plugin-sandbox";

/**
 * 从单文件 HTML 中剥离 <style> 与 <script>，分别收集以便按 CSP 规则安全执行。
 * 同时记录被引用的外链资源，因为 opaque origin + sandbox CSP 下外链脚本/样式无法可靠加载，
 * 静默忽略会让插件作者误以为「代码写了却没生效」，因此要在页面上给出可见提示。
 */
const splitHtml = (html: string) => {
    const styles: string[] = [];
    const scripts: string[] = [];
    const ignored: string[] = [];
    const body = html
        // 提取 style 块
        .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_match, css: string) => {
            styles.push(css);
            return "";
        })
        // 提取无 src 的内联 script 块；带 src 的外链脚本在沙箱中不保证可加载，记录后忽略
        .replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (_match, attrs: string, code: string) => {
            const src = attrs.match(/\bsrc\s*=\s*["']?([^"'\s>]+)/i)?.[1];
            if (src) {
                ignored.push(`脚本 ${src}`);
            } else {
                scripts.push(code);
            }
            return "";
        })
        // 外链样式表同样剥离并记录，避免浏览器发出注定失败的资源请求
        .replace(/<link\b([^>]*)>/gi, (match: string, attrs: string) => {
            const href = attrs.match(/\bhref\s*=\s*["']?([^"'\s>]+)/i)?.[1];
            if (href && /stylesheet/i.test(attrs)) {
                ignored.push(`样式 ${href}`);
                return "";
            }
            return match;
        })
        // 单文件插件是完整 HTML 文档，而这里要写入的是 div#ctool-plugin-root 的 innerHTML。
        // 若把 <head>/<meta>/<title>/<html>/<body> 原样塞进 div，HTML 解析器会产生异常嵌套，
        // 甚至把 <div id="app"> 挪出预期位置；所以只保留 <body> 里的真实内容。
        .replace(/<!DOCTYPE[^>]*>/gi, "")
        .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "")
        .replace(/<\/?(?:html|body)\b[^>]*>/gi, "");
    return {body, styles, scripts, ignored};
};

// 宿主在 iframe load 与主题切换重建桥时都会下发 render；用标志避免同一 iframe 重复执行插件脚本
let rendered = false;

const render = (html: string) => {
    if (rendered) {
        return;
    }
    rendered = true;
    const root = document.getElementById("ctool-plugin-root");
    if (!root) {
        return;
    }
    const {body, styles, scripts, ignored} = splitHtml(html);
    root.innerHTML = body;
    if (ignored.length) {
        root.insertAdjacentHTML(
            "afterbegin",
            `<div style="padding:8px 12px;margin-bottom:8px;border:1px solid #f56c6c;border-radius:4px;color:#f56c6c;font-size:12px;">` +
            `沙箱不支持外链资源，已忽略：${ignored.join("、")}。请把 CSS/JS 内联到单文件 HTML 中。` +
            `</div>`,
        );
    }
    for (const css of styles) {
        const style = document.createElement("style");
        style.textContent = css;
        document.head.appendChild(style);
    }
    for (const code of scripts) {
        try {
            // 在 sandbox CSP 下用 new Function 执行，等价于全局作用域下的脚本求值
            new Function(code)();
        } catch (e) {
            console.error("[ctool-sandbox] 插件脚本执行失败:", e);
            root.insertAdjacentHTML(
                "beforeend",
                `<div style="padding:12px;color:#f56c6c;">插件脚本执行失败：${(e as Error).message}</div>`,
            );
        }
    }
};

window.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as {channel?: string; type?: string; payload?: any};
    if (!data || data.channel !== SANDBOX_CHANNEL) {
        return;
    }
    if (data.type === "render" && typeof data.payload?.html === "string") {
        render(data.payload.html);
    }
});
