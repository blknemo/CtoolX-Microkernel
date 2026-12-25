/**
 * 插件版同步存储垫片（对应原版 @/helper/platform/storage.ts）。
 *
 * 为什么要有「内存镜像 + 异步回写」：
 *   原版 Ctool 的 storage.ts / pinia-plugin-persistedstate 都是同步调用
 *   `storage.get(key)` / `storage.set(key, value)`；而插件沙箱只能通过
 *   postMessage 异步访问宿主的 chrome.storage.local。
 *   因此启动时先 await $ctool.storage.getAll() 把该插件的数据一次性灌进内存 Map，
 *   之后同步读写命中内存，写操作同时 fire-and-forget 回写宿主，既保持同步 API 不变，
 *   又让工具历史 / 设置能跨会话持久化。
 *
 * 隔离性：宿主 bridge 已按插件 ID 隔离存储键，插件之间不会互相读写。
 */
interface StorageInterface {
    get<T>(key: string): any;
    set<T>(key: string, value: T): void;
    remove(key: string): void;
    clear(): void;
    getAllKey(): string[];
}

const cache = new Map<string, any>();
let ready = false;

/** 由 compat.ts 在挂载 Vue 应用前调用，等待宿主把本插件的历史数据下发完毕 */
export const hydrateStorage = async (): Promise<void> => {
    if (ready) return;
    ready = true;
    try {
        const api = (window as any).$ctool?.storage;
        if (!api?.getAll) return;
        const all = await api.getAll();
        if (all && typeof all === "object") {
            for (const [key, value] of Object.entries(all)) {
                cache.set(key, value);
            }
        }
    } catch (e) {
        console.warn("[ctool-plugin-compat] 存储预加载失败，降级为内存模式:", e);
    }
};

const storage: StorageInterface = {
    get: (key: string) => (cache.has(key) ? cache.get(key) : null),
    set: (key: string, value: any) => {
        cache.set(key, value);
        try {
            void (window as any).$ctool?.storage?.set?.(key, value);
        } catch (e) {
            console.warn("[ctool-plugin-compat] 存储回写失败:", e);
        }
    },
    remove: (key: string) => {
        cache.delete(key);
        try {
            void (window as any).$ctool?.storage?.remove?.(key);
        } catch (e) {
            console.warn("[ctool-plugin-compat] 存储删除失败:", e);
        }
    },
    clear: () => {
        cache.clear();
    },
    getAllKey: () => Array.from(cache.keys()),
};

export default storage;
