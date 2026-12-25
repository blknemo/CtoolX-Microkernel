/**
 * 需要序列化输入/输出组件的插件专用注册表。
 * 仅 10 个工具使用 SerializeInput / SerializeOutput，其余插件用 compat-register.ts，
 * 避免 php-parser / js-yaml / toml 等序列化依赖被塞进每个插件。
 */
import type {App} from "vue";
import baseRegister from "./compat-register";
import SerializeInput from "@/components/serialize/SerializeInput.vue";
import SerializeOutput from "@/components/serialize/SerializeOutput.vue";

export default (app: App) => {
    baseRegister(app);
    app.component("SerializeInput", SerializeInput);
    app.component("SerializeOutput", SerializeOutput);
};
