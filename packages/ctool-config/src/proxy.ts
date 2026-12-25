// 在平台 platform.runtime.webSecurity() === true 时 需要配置代理访问的域名
const domains: string[] = [
    "api.jdoodle.com",
    "armconverter.com"
]

export default {
    defaultProxyUrl: "https://ctool.dev/api/proxy",
    is(url: string) {
        if (url !== "") {
            for (let domain of domains) {
                if (url.includes(domain)) {
                    return true;
                }
            }
        }
        return false;
    },
    getDomains() {
        return domains
    },
    // 宿主 manifest.json 已显式声明 sandbox 插件代发所需的 host_permissions，
    // 构建期不再注入权限字符串（避免内核构建依赖插件清单）。
    getManifestPermissions() {
        return [];
    }
}
