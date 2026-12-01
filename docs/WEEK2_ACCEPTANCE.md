# Week 2 验收

用同一批合成记录完成一项可核验的比较，并在中断后继续。内置样例见 [合成记录](../packages/kernel/src/sample.ts)。

## 浏览器流程

1. 从仓库根目录运行 `pnpm dev`，打开 [任务列表](http://127.0.0.1:5173/)，点击 **Run sample comparison**。也可以用 **⌘K / Ctrl+K** 选择本地 Markdown 或 UTF-8 文本并输入目标。
2. 运行中点击 **Pause**。关闭页面后重新打开同一个任务，再点击 **Resume**。用 **Run history & usage** 核对已经准备的来源只处理过一次，执行尝试分别记录暂停和成功。
3. 样例里三个 `Sample size` 都是 `120`。`Reported score` 依次是 `0.81`、`0.86`、`0.84`，分别链接到三个文件的第 4 行。`Evaluation split` 有差异，回到第 5 行核对。
4. 编辑 `Reported score` 的分类并加一条审阅说明，再用 **Continue task** 只比较 `Evaluation split`。已保存的人工修订仍可查看。用 **Fork** 更换比较目标或模型，并展开 **Compare with parent** 核对两份成果。
5. **Download Markdown** 导出当前表格。**Mark reviewed** 保存审阅状态。**Relationships** 显示任务、最近的运行与来源，**Library** 打开文件图谱。

## 对照方法

用相同目标、三份合成输入和相同的中断点，分别走「文件管理器＋编辑器＋聊天助手」与 KnitOS。记录人工投入时间、为核对来源发生的返工、恢复时要重新提供的资料，以及从复查到可交付结果的步骤。对照时保留实际聊天助手提供的附件和会话恢复能力。

本地浏览器测试中，三份文件通过一次批量选择导入，手动复制正文零次。每个值可直接打开对应的原文行。暂停时已准备一份来源，重新打开后只准备剩余两份，保存的人工修订保留到下一次运行。人工时间和真实资料上的返工需要单独实测。

## 远程授权

远程路径显示 OpenAI 的固定接收地址、模型、每次请求的输出上限和确切文本。发送的文本包括目标、跟进指令、选中的已保存摘录及保存过的审阅修订。来源使用任务内编号。

设置 `KNITOS_OPENAI_API_KEY` 启用 OpenAI。服务在当前任务版本获准后发出请求，请求使用 `store: false` 控制生成响应的后续 API 检索。供应商对收到的数据适用其数据政策。暂停会中止本地尝试，已经送达的请求由供应商处理。测试用替身验证请求形状、重新授权和 Token 回执。 [OpenAI 请求参数](https://developers.openai.com/api/reference/resources/responses/methods/create) · [OpenAI 数据政策](https://developers.openai.com/api/docs/guides/your-data)
