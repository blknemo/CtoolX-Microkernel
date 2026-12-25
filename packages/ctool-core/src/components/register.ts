import Icon from "./ui/Icon.vue";
import UploadFile from "./ui/UploadFile.vue";
import Display from "./Display.vue";
import HeightResize from "./HeightResize.vue";
import Bool from "./ui/Bool.vue";
import Textarea from "./ui/Textarea.vue";
import Select from "./ui/Select.vue";
import Input from "./ui/Input.vue";
import Button from "./ui/Button.vue";
import Dropdown from "./ui/Dropdown.vue";
import Tooltip from "./ui/Tooltip.vue";
import Radio from "./ui/Radio.vue";
// 微内核：TextInput/TextOutput（通用数据输入输出组件）只有工具插件使用，内核自身 UI 无引用；
// 内核不再全局注册（全局注册无法被 tree-shake，会把组件与其依赖一并打进内核主包），
// 插件构建时由 tools-builder/sdk/compat-register.ts 自行引入注册。
// 微内核：序列化输入/输出组件依赖工具侧 formatter，仅由工具插件使用，
// 内核 UI 不注册；插件构建时由 sdk/compat-register-serialize.ts 自行注入。
// 微内核：monaco 编辑器组件（Editor/Diff）已迁至 tools-builder/sdk/editor-src，
// 仅由需要代码编辑能力的插件按需内联，内核 UI 不注册，避免把 ~10MB monaco 打进扩展主包。
import ExtendPage from "./ExtendPage.vue";
import Card from "./ui/Card.vue";
import Color from "./ui/Color.vue";
import InputNumber from "./ui/InputNumber.vue";
import Table from "./ui/Table.vue";
import Exception from "./Exception.vue";
import Modal from "./Modal.vue";
import Link from "./ui/Link.vue";
import Tabs from "./ui/Tabs.vue";
import HelpTip from "./HelpTip.vue";
import Align from "./Align.vue";
import Checkbox from "./ui/Checkbox.vue";
import {App} from "vue";

const components = {
    // icon
    Icon,
    // 文件上传
    UploadFile,
    // 悬浮展示组件
    Display,
    // 高度自适应
    HeightResize,
    // 是否选中
    Bool,
    // 文本框
    Textarea,
    // 选择框
    Select,
    // 输入框
    Input,
    // 按钮
    Button,
    // 下拉框
    Dropdown,
    // 提示
    Tooltip,
    // 单选
    Radio,
    // tabs
    Tabs,
    // 帮助按钮
    HelpTip,
    // 简单 table
    Table,
    // 颜色选择
    Color,
    // 链接
    Link,
    // Card
    Card,
    // 弹窗
    Modal,
    // 异常提示
    Exception,
    // 数据输入框
    InputNumber,
    // 扩展页面
    ExtendPage,
    // 元素排列
    Align,
    // 多选
    Checkbox,
}


// 组件注册
export default (app: App) => {
    for (let [key, value] of Object.entries(components)) {
        app.component(key, value)
    }
}
