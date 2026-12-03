# LPE Image Transcribe / LPE 图像转录

A standalone SillyTavern extension that renders eligible text from the outgoing story prompt as local image pages for a vision-capable chat completion model.

## English

- In SillyTavern, open **Extensions → Install extension**, enter `https://github.com/250000000001/ST-LPE-Image-Transcribe`, and reload after installation. For a manual install, place the downloaded repository in `public/scripts/extensions/third-party/ST-LPE-Image-Transcribe/`. Open **Image Transcribe** in LPE's Control Center or use the floating launcher when LPE is off. Drag the launcher to move it. Escape closes its pop-up.
- Run **Local preview** to check the page layout and sample encoded size. Enable transcription when ready. It starts off, with **Full prompt**, WebP quality 0.75 and a 28 MB cap (1 MB = 1,048,576 bytes). **Auto / EN / 中文** is saved independently of encoding options. Latest-user, all-user, and conversation scopes remain available.
- **Full prompt** converts eligible system, user, and assistant/model text. Use a vision-capable model and relay that accept inline images in those roles. Tool messages and calls, the final assistant prefill, and recognizable LPE protocol text remain unchanged. Existing media stays in its original ordered position.
- OpenAI `messages` receive `image_url` parts. Native Gemini `contents` receive `inlineData` or `inline_data` parts matching the payload casing; full-prompt mode also converts both `systemInstruction` and `system_instruction` with their matching image-field casing. Other payload fields, including `tools` and `stream`, are preserved.
- A bounded 64-entry content-hash LRU caches encoded pages by text, typography, format, quality, and grayscale. Repeated pages and repeated requests can reuse encoding work, while different adaptive-compression attempts remain separate.
- The hard cap covers the complete encoded JSON request, including base64 and existing media. Adaptive compression retries at lower quality and can switch PNG to WebP or JPEG; every candidate is measured again. Overflow sends the original request with a panel warning by default, or cancels it when configured. Savings compare encoded request bytes to original JSON and can be negative. They are independent of token billing.
- The interceptor requires a live SillyTavern story lifecycle and a matching same-origin POST. It matches SillyTavern's request `type` or an explicit lifecycle signal when type is absent. The current SillyTavern Gemini backend accepts the standard `messages` envelope and converts it server-side; already-native `contents` bodies use Gemini image parts directly.
- LPE Clerk, ST-LPE-Dynamic-Memory, fish-memory, quiet, and structured auxiliary traffic bypass the transform completely. Chat history, input, World Info, preset data, and upstream replies remain untouched. Disable `destined-journey-assistant-mod`'s image-escape hook before using this feature alongside it.

## 简体中文

- 在 SillyTavern 中打开**扩展 → 安装扩展**，输入 `https://github.com/250000000001/ST-LPE-Image-Transcribe`，安装后刷新。手动安装时，将下载的仓库放到 `public/scripts/extensions/third-party/ST-LPE-Image-Transcribe/`。LPE 开启时，在控制中心打开**图像转录**。LPE 关闭时，使用可拖动的悬浮按钮，按 Escape 关闭弹窗。
- 点击**本地预览**检查排版和示例大小，再启用图像转录。默认关闭，默认范围为**完整提示词**，使用 WebP、画质 0.75、体积上限 28 MB（1 MB = 1,048,576 字节）。语言设置独立保存，仍可选择最新用户、所有用户或对话范围。
- **完整提示词**转换符合条件的系统、用户和助手/模型文字。请使用支持这些角色内嵌图片的视觉模型与中转。工具消息与调用、末尾助手预填以及可识别的 LPE 协议文字保持原样，现有媒体保留原有顺序和位置。
- OpenAI `messages` 使用 `image_url`。原生 Gemini `contents` 根据请求字段大小写使用 `inlineData` 或 `inline_data`；完整提示词模式也会转换 `systemInstruction` 和 `system_instruction`，并使用对应的图片字段大小写。包括 `tools` 和 `stream` 在内的其他请求字段保持不变。
- 有界 64 项内容哈希 LRU 按文字、排版、格式、画质和灰度缓存已编码页面。重复页面和重复请求可复用编码结果，不同自适应压缩档位仍分别编码。
- 硬上限包含完整 JSON 请求体、Base64 和现有媒体。自适应压缩会降低画质重试，也可将 PNG 切换为 WebP 或 JPEG，每次都会重新测量完整请求。超过上限时，默认在面板提示并发送原始请求，也可选择取消请求。体积差可能为负数，与模型的令牌计费无关。
- 仅处理具有有效 SillyTavern 剧情生命周期、匹配同源 POST 和请求类型或显式生命周期信号的剧情请求。当前 SillyTavern Gemini 后端可使用标准 `messages` 信封并在服务端转换；原生 `contents` 请求直接使用 Gemini 图片部件。
- LPE Clerk、ST-LPE-Dynamic-Memory、fish-memory、静默及结构化辅助请求完整旁路。聊天记录、输入框、世界书、预设数据与模型回复保持原样。请关闭 `destined-journey-assistant-mod` 的图像转义钩子再使用本扩展。

## Tests / 测试

```sh
node --test test/*.test.mjs
```
