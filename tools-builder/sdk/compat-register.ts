/**
 * 插件版全局 UI 组件注册表。
 *
 * 与上游 @/components/register.ts 的组件清单保持一致，唯一区别是：
 *   不引入 Editor.vue（它会静态 import 整个 monaco-editor，约 10MB），
 *   改用 tools-builder/compat-editor.vue 的轻量 textarea 兜底。
 *
 * 权衡：
 *   - 收益：每个插件 HTML 从 ~11MB 降到约 100~300KB，安装/加载/存储都可行；
 *   - 代价：10 个依赖代码编辑器的工具失去语法高亮与折叠，但输入/编辑功能完整可用。
 *   若后续想要 monaco，可把 monaco 拆成单独按需加载的「基础插件」，而不是塞进每个插件。
 */
import type { App } from "vue";
import Icon from "@/components/ui/Icon.vue";
import UploadFile from "@/components/ui/UploadFile.vue";
import Display from "@/components/Display.vue";
import HeightResize from "@/components/HeightResize.vue";
import Bool from "@/components/ui/Bool.vue";
import Textarea from "@/components/ui/Textarea.vue";
import Select from "@/components/ui/Select.vue";
import Input from "@/components/ui/Input.vue";
import Button from "@/components/ui/Button.vue";
import Dropdown from "@/components/ui/Dropdown.vue";
import Tooltip from "@/components/ui/Tooltip.vue";
import Radio from "@/components/ui/Radio.vue";
import TextInput from "@/components/text/TextInput.vue";
import TextOutput from "@/components/text/TextOutput.vue";
import ExtendPage from "@/components/ExtendPage.vue";
import Card from "@/components/ui/Card.vue";
import Color from "@/components/ui/Color.vue";
import InputNumber from "@/components/ui/InputNumber.vue";
import Table from "@/components/ui/Table.vue";
import Exception from "@/components/Exception.vue";
import Modal from "@/components/Modal.vue";
import Link from "@/components/ui/Link.vue";
import Tabs from "@/components/ui/Tabs.vue";
import HelpTip from "@/components/HelpTip.vue";
import Align from "@/components/Align.vue";
import Checkbox from "@/components/ui/Checkbox.vue";
import CompatEditor from "./compat-editor.vue";

const components: Record<string, any> = {
    Icon, UploadFile, Display, HeightResize, Bool, Textarea, Select, Input, Button,
    Dropdown, Tooltip, Radio, TextInput, TextOutput,
    Editor: CompatEditor,
    Tabs, HelpTip, Table, Color, Link, Card, Modal, Exception, InputNumber,
    ExtendPage, Align, Checkbox,
};

export default (app: App) => {
    for (const [key, value] of Object.entries(components)) {
        app.component(key, value);
    }
};
