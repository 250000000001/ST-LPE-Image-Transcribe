// Each row has a label in both supported locales.
const strings = {
    title: ['Image Transcribe', '图像转录'],
    docked: ['LPE Control Center', 'LPE 控制中心'],
    standalone: ['Standalone Mode', '独立模式'],
    language: ['Panel language', '面板语言'],
    auto: ['Auto', '自动'],
    autoHint: ['Follow LPE language or browser language', '跟随 LPE 或浏览器语言'],
    en: ['EN', 'EN'],
    zh: ['中文', '中文'],
    close: ['Close settings', '关闭设置'],
    open: ['Open Image Transcribe', '打开图像转录'],
    collapse: ['Collapse launcher', '收起启动按钮'],
    expand: ['Expand launcher', '展开启动按钮'],
    drag: ['Drag to move the launcher', '拖动以移动启动按钮'],
    story: ['Story requests', '剧情请求'],
    enabled: ['Enable prompt image transcription', '启用提示词图像转录'],
    enabledHint: ['Render eligible outgoing story text locally as image pages for a vision-capable model.', '将发出的剧情请求中符合条件的文字在本地渲染成图片页，供支持视觉的模型阅读。'],
    scope: ['Prompt scope', '提示词范围'],
    'full-prompt': ['Full prompt', '完整提示词'],
    'latest-user': ['Latest user message', '最新用户消息'],
    user: ['All user messages', '所有用户消息'],
    conversation: ['User and assistant messages', '用户与助手消息'],
    'scopeHint.full-prompt': ['Render eligible system, user, and assistant text, including Gemini system instructions. Tool traffic and final assistant prefill stay as text.', '渲染符合条件的系统、用户和助手文字，包括 Gemini 系统指令。工具通信和末尾助手预填保留为文字。'],
    'scopeHint.latest-user': ['Render only text in the latest user message.', '仅渲染最新用户消息中的文字。'],
    'scopeHint.user': ['Render text in every eligible user message.', '渲染所有符合条件的用户消息文字。'],
    'scopeHint.conversation': ['Render user messages and assistant history. Requires provider support for assistant images.', '渲染用户消息和助手历史。服务商须支持助手消息中的图片。'],
    payloadHint: ['OpenAI messages use image_url. Gemini contents and system instructions use matching inlineData or inline_data. Existing media order, tools, and stream are preserved.', 'OpenAI 消息使用 image_url。Gemini contents 和系统指令使用对应的 inlineData 或 inline_data。保留现有媒体顺序、工具和 stream。'],
    encoding: ['Image encoding', '图像编码'],
    format: ['Image format', '图像格式'],
    webp: ['WebP', 'WebP'],
    jpeg: ['JPEG', 'JPEG'],
    png: ['PNG', 'PNG'],
    quality: ['Starting quality', '初始画质'],
    qualityHint: ['Used for WebP and JPEG. PNG uses lossless encoding.', '用于 WebP 和 JPEG。PNG 使用无损编码。'],
    adaptiveCompression: ['Adaptive compression', '自适应压缩'],
    adaptiveHint: ['Retry at lower quality near the cap. PNG can switch to WebP or JPEG; every attempt is encoded and measured separately.', '接近上限时降低画质重试。PNG 可切换为 WebP 或 JPEG；每档都会单独编码并测量。'],
    grayscale: ['High-contrast grayscale', '高对比度灰度'],
    grayscaleHint: ['Flatten to black text on an opaque white page.', '使用白底黑字并去除透明度。'],
    maxPayloadMb: ['Request size cap', '请求体积上限'],
    capHint: ['Hard cap for the complete JSON body, including base64 and existing media. 1 MB = 1,048,576 bytes; set it below your server or relay’s limit.', '完整 JSON 请求体的硬性上限，包含 Base64 和现有媒体。1 MB = 1,048,576 字节；请设为低于服务器或中转的限制。'],
    cacheHint: ['A bounded 64-entry content-hash LRU reuses encoded pages by text, typography, format, quality, and grayscale.', '有界 64 项内容哈希 LRU 按文字、排版、格式、画质和灰度复用已编码页面。'],
    overflowPolicy: ['On overflow', '超出上限时'],
    'warn-fallback': ['Warn and send original text', '警告并发送原始文字'],
    abort: ['Cancel the request', '取消请求'],
    typography: ['Page layout', '页面排版'],
    fontSize: ['Font size', '字号'],
    lineHeight: ['Line height', '行高'],
    pageWidth: ['Page width', '页面宽度'],
    diagnostics: ['Compatibility and diagnostics', '兼容性与诊断'],
    guard: ['Clerk, memory and quiet bypass active', 'Clerk、记忆和静默请求旁路已启用'],
    guardUnavailable: ['Story lifecycle unavailable. Requests pass through.', '剧情生命周期信号不可用。请求将原样通过。'],
    conflict: ['If installed, disable the destined-journey-assistant-mod image-escape hook before enabling transcription here.', '如果已安装 destined-journey-assistant-mod，请先关闭其图像转义钩子，再启用此处的文字转图像。'],
    conflictDetected: ['destined-journey-assistant-mod detected. Disable its image-escape hook before enabling transcription here.', '检测到 destined-journey-assistant-mod。请先关闭其图像转义钩子，再启用此处的文字转图像。'],
    processed: ['Last processed', '最近处理'],
    bypassed: ['Last bypass', '最近跳过'],
    empty: ['No requests yet', '暂无请求'],
    unmeasured: ['—', '—'],
    latest: ['Latest request', '最近请求'],
    'reason.processed': ['Images sent', '已发送图片'],
    'reason.disabled': ['Transcription disabled', '文字转图像已关闭'],
    'reason.inactive': ['No eligible story turn awaiting a request', '没有等待请求的有效剧情轮次'],
    'reason.clerk': ['LPE Clerk', 'LPE Clerk 后台请求'],
    'reason.memory': ['Memory extension', '记忆扩展请求'],
    'reason.auxiliary': ['Quiet, utility or structured output', '静默、辅助或结构化输出请求'],
    'reason.already': ['Already transcribed', '已转为图片'],
    'reason.unsupported': ['Unsupported request shape', '不支持的请求格式'],
    'reason.unverified': ['Story request could not be verified', '无法确认是剧情请求'],
    'reason.nothing': ['No eligible text in the selected scope', '所选范围中没有可转换的文字'],
    'reason.cancelled': ['Story turn changed or stopped', '剧情轮次已更改或停止'],
    'reason.error': ['Preparation failed. Original request forwarded.', '准备失败。已转发原始请求。'],
    'reason.overflow': ['Cap exceeded. Original request forwarded.', '超过体积上限。已转发原始请求。'],
    'reason.abort': ['Cap exceeded. Request cancelled.', '超过体积上限。已取消请求。'],
    metrics: ['{pages} page(s) · {format} · step {step}, quality {quality} · {size} · payload savings {savings}', '{pages} 页 · {format} · 第 {step} 档，画质 {quality} · {size} · 体积节省 {savings}'],
    lossless: ['lossless', '无损'],
    atLeast: ['at least {size}', '至少 {size}'],
    preview: ['Local preview', '本地预览'],
    previewHint: ['Render sample Chinese and English text locally.', '在本地渲染中英文示例文字。'],
    previewPending: ['Rendering preview…', '正在渲染预览…'],
    previewError: ['Preview could not be rendered with these settings.', '无法使用当前设置渲染预览。'],
    previewOverflow: ['Preview exceeds the cap ({size}).', '预览超过体积上限（{size}）。'],
    previewResult: ['{pages} page(s) · {format} · {size} · {dimensions}', '{pages} 页 · {format} · {size} · {dimensions}'],
    pageAlt: ['Sample page {page}', '示例第 {page} 页'],
};

export const dictionary = Object.freeze(Object.fromEntries(['en', 'zh'].map((locale, index) => [
    locale, Object.freeze(Object.fromEntries(Object.entries(strings).map(([key, pair]) => [key, pair[index]]))),
])));

export function resolveLocale(preference, lpeLanguage, browserLanguage = globalThis.navigator?.language) {
    if (preference === 'en' || preference === 'zh') return preference;
    const locales = [lpeLanguage, browserLanguage];
    for (const locale of locales) {
        if (/^zh/i.test(locale ?? '')) return 'zh';
        if (/^en(?:[-_]|$)/i.test(locale ?? '')) return 'en';
    }
    return 'en';
}

export function t(key, params = {}, locale = 'en') {
    const template = dictionary[locale]?.[key] ?? dictionary.en[key];
    if (template === undefined) throw new Error(`Missing translation: ${key}`);
    return template.replace(/\{(\w+)\}/g, (token, name) => String(params[name] ?? token));
}
