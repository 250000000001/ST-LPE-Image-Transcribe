# LPE Image Transcribe / LPE 图像转录

A standalone SillyTavern extension that renders selected outgoing story text as images for a vision-capable chat completion model.

## English

- In SillyTavern, open **Extensions → Install extension**, enter `https://github.com/250000000001/ST-LPE-Image-Transcribe`, and reload after installation. For a manual install, place the downloaded repository in `public/scripts/extensions/third-party/ST-LPE-Image-Transcribe/`. Open **Image Transcribe** in LPE's Control Center or use the floating launcher when LPE is off. Drag the launcher to move it. Escape closes its pop-up.
- Run **Local preview** to check the page layout and sample encoded size. Enable transcription when ready. It starts off, with **Latest user message**, WebP quality 0.75 and a 28 MB cap (1 MB = 1,048,576 bytes). **Auto / EN / 中文** is saved independently of encoding options.
- Use a vision-capable model and relay that accept inline images. The conversation scope also requires assistant image support. The extension preserves role and media order, leaves system and tool messages as text, and preserves assistant prefill and recognizable LPE protocol text.
- The cap covers the complete encoded JSON request. Compression retries use lower quality and can switch PNG to WebP or JPEG. Overflow sends the original request with a panel warning by default, or cancels it when configured. Savings compare encoded request bytes to original JSON and can be negative. They are independent of token billing.
- The interceptor requires a live SillyTavern story lifecycle and a matching same-origin POST. It matches SillyTavern's request `type` or an explicit lifecycle signal when type is absent. The current SillyTavern Gemini backend accepts the standard `messages` envelope and converts it server-side. Already-native `contents` bodies use Gemini image parts.
- Clerk, memory, quiet and structured auxiliary traffic bypass the transform. Chat history, input, World Info, preset data, and upstream replies remain untouched. Disable `destined-journey-assistant-mod`'s image-escape hook before using this feature alongside it.

## 简体中文

- 在 SillyTavern 中打开**扩展 → 安装扩展**，输入 `https://github.com/250000000001/ST-LPE-Image-Transcribe`，安装后刷新。手动安装时，将下载的仓库放到 `public/scripts/extensions/third-party/ST-LPE-Image-Transcribe/`。LPE 开启时，在控制中心打开**图像转录**。LPE 关闭时，使用可拖动的悬浮按钮，按 Escape 关闭弹窗。
- 点击**本地预览**检查排版和示例大小，再启用文字转图像。默认关闭，默认范围为**最新用户消息**，使用 WebP、画质 0.75、体积上限 28 MB（1 MB = 1,048,576 字节）。语言设置独立保存。
- 请使用支持内嵌图片的视觉模型与中转。转换助手历史需要服务商支持助手消息中的图片。系统和工具消息、续写预填以及可识别的 LPE 协议文字保留原样。
- 上限包含完整 JSON 和 Base64。超过上限时，默认在面板提示并发送原始请求，也可选择取消请求。体积差可能为负数，与模型的令牌计费无关。
- 仅处理已确认的剧情请求。Clerk、记忆、静默及结构化辅助请求原样通过。聊天记录、输入框、世界书、预设数据与模型回复保持原样。请关闭 `destined-journey-assistant-mod` 的图像转义钩子再使用本扩展。

## Tests / 测试

```sh
node --test test/*.test.mjs
```
