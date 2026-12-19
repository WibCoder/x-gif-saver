# X 动图保存器（x-gif-saver）

## 这是什么

桌面 Chrome / Edge 的 MV3 浏览器扩展：在 X（`x.com` / `twitter.com`）推文视频右上角注入「存 GIF」按钮，点击后在浏览器本地把视频转成真正的动画 GIF89a 并自动下载。完整功能、权限、验证矩阵与限制见 `README.md`。

两条路径（v1.0.1 起）：

- **直链 MP4**：`currentSrc` / `src` / `<source>` 直接是合法 `https://video.twimg.com/...mp4` → 打开转换窗口 `converter.html?url=...`，下载原 MP4 → `mp4box.js` 解复用 + WebCodecs `VideoDecoder` 解码 → GIF；保留「下载原 MP4」「再存一份」与预览。
- **页面内实时截帧**：`blob:`（真实 X 常见的 MSE/HLS）、直链 `.m3u8`、其他/缺失源 → 内容脚本直接静音回放 `<video>`，用 `requestAnimationFrame` 按 15fps 采样 `ctx.drawImage(video)` + `getImageData()`，复用同一套调色板/GIF 编码器生成 GIF，Blob URL + `<a download>` 自动下载。不依赖 Resource Timing、不打开新窗口、不发额外网络请求、无原 MP4 下载。

## 技术栈

- 纯前端 MV3 扩展，无后端、无上传、界面与文档中文；`extension/` 是已入库的可直接加载成品（构建产物不手改）。
- Node `v24.18.0` + npm `11.21.3` 仅用于开发/构建/测试。
- 构建：esbuild `0.28.2`，IIFE 打包（target `chrome116`，不压缩）；`node scripts/build.mjs`。
- 运行时依赖（全部本地打包）：`mp4box.js` `2.6.0`（解复用 + avcC，仅 `converter.js`）、`gifenc` `1.0.3`（调色板量化/索引/GIF 编码，打进 `converter.js` 与 `content.js`）、WebCodecs `VideoDecoder`（仅直链转换页）、Canvas 2D、`requestAnimationFrame`/`requestVideoFrameCallback`（截帧）。
- 测试：Node 内置 `node --test`（9 个文件、43 项单元测试）；`playwright-core` `1.66.0` 驱动 Playwright Chromium 1255（Chrome for Testing `159.0.8154.6`，headless 持久化 profile）加载解压扩展跑 13 步真实 E2E；带 Pillow `12.3.0` 的 Python 做独立 GIF 校验（直链 + 截帧各一份报告，可用 `E2E_PYTHON` 指定解释器）。
- 没有 `wasm-unsafe-eval`、没有 wasm/ffmpeg.wasm、没有远程 CDN/脚本、没有 `<all_urls>`、没有 `downloads` 权限（两条路径都用 Blob URL + `<a download>`）。

## 怎么跑

```powershell
npm install            # 仅开发/测试需要；直接加载 extension/ 不需要
npm run icons          # 可选：重生成 src/assets/icons/*.png（需 PATH 中的 python 带 Pillow）
npm run build          # 清空并重建 extension/（复制 static/icons + esbuild 四个入口）
npm test               # pretest 自动 build，再跑 Node 单元测试（9 文件 43 项）
npm run test:e2e       # pretest:e2e 自动 build，再跑真实 Chromium 本地夹具 E2E（13 步）
npm run verify         # npm test && npm run test:e2e
```

- 手动加载：Chrome 打开 `chrome://extensions`（Edge 打开 `edge://extensions`）→ 开启开发者/开发人员模式 → 加载已解压/解压缩的扩展 → 选择项目根目录下的 `extension/` 文件夹。安装/重载后刷新已打开的 X 标签页。
- E2E 不需要真实 X 登录或外网：`tests/e2e/run-e2e.mjs` 用一条 `context.route('**/*')` 拦截所有 http(s) 请求，只允许 `x.com`、`twitter.com`、`video.twimg.com` 三个域并由本地 HTML/MP4 夹具应答，其他域 `abort` 并记录为失败。
- E2E 自动在 `%LOCALAPPDATA%\ms-playwright\chromium-*\chrome-win64\chrome.exe` 找最高版本 Chromium，可用 `E2E_CHROME_PATH` 指定；Python 路径可用 `E2E_PYTHON` 指定，找不到 Pillow 时跳过 Pillow 校验（仍保留浏览器下载/GIF 块解析校验）。
- 测试证据写入 `tests/evidence/`：`sample-output.gif`（直链）、`capture-output.gif`（截帧）、Playwright 截图 `0*.png` / `10-*.png`、`pillow-report.json`、`pillow-capture-report.json`、`e2e-report.json`。E2E 每次运行只清理并重建它自己生成的图片/GIF/报告，保留 `unit-test-output.txt`、`e2e-output.txt` 等文本；重新捕获输出时把 `npm test` / `npm run test:e2e` 的标准输出覆盖到对应 `.txt`。
- 上次实际验证（2026-12-19）：单元测试 43/43 通过（0.65s，9 文件）；E2E 13/13 步通过（步骤累计 35,622 ms，约 38.5s）；直链示例 GIF 636,966 bytes / 480×270 / 45 帧 / 3.00 秒 / loop 0，Pillow 45 张不同画面、3000ms；截帧示例 GIF 647,005 bytes / 480×270 / 45 帧 / 3.00 秒 / loop 0，Pillow 42 张不同画面、3000ms。详细数字与未验证项以 `README.md` 和 `tests/evidence/*.json` 为准。

## 代码约定

- 目录结构：
  - `src/shared/url.js`：三端共用的 URL 白名单解析（仅 `https://video.twimg.com/` 且路径 `.mp4`）。
  - `src/content/`：
    - `index.js`：内容脚本入口（MutationObserver + 防抖扫描、overlay、toast、点击分流、截帧流程、Blob 下载、视频恢复）。
    - `source-resolver.js`：纯函数（直接源解析、旧 `blob:` Resource Timing 回退启发式、`chooseSaveRoute` 分流：只有 direct → converter，其余 → capture）。
    - `capture-gif.js`：页面内截帧引擎（辅助加载、seek(0)、静音/关循环回放、rAF 采样、Canvas/getImageData、污染/失败错误、visibility/暂停/loop 处理、finally 恢复原状态）。
    - `capture-core.js`：纯函数（截帧帧合成：RGBA 队列 → 全局调色板 → 索引帧；缺失槽补齐；与直链相同的 `encodeIndexedGif`、截断元数据）。
  - `src/background/`：`index.js` Service Worker（只做消息路由与打开/聚焦转换窗口）；`helpers.js` 纯函数（转换页 URL 拼接、上下文匹配）。
  - `src/converter/`：`index.js` 转换页 UI 控制器；`core/` 纯逻辑与转码核心（`timeline.js`、`mp4-demux.js`、`transcoder.js`、`palette.js`、`gif-builder.js`、`gifenc.js`、`format.js`、`errors.js`）。
  - `src/popup/`、`src/static/`、`src/assets/icons/`：popup 脚本、manifest/HTML/CSS 源文件、生成后的图标源。
  - `extension/`：**构建产物，入库、可直接加载、不要手改**；改 `src/` 后 `npm run build`。
  - `scripts/`：`build.mjs`、`generate-icons.py`、`verify-gif.py`。
  - `tests/`：`unit/` 单元、`e2e/run-e2e.mjs` + `e2e/fixtures/x-*.html`、`fixtures/` 原创 MP4、`helpers/gif-parse.mjs`、`evidence/`；临时文件放 `tests/tmp/`（已忽略）或 `$env:TEMP` 并清理。
- 分流/权限边界：任何直链抓取前必须经过 `parseTwimgMp4Url`（content、SW、converter 三端都校验）；content script 的 `matches` 只允许 `https://x.com/*` 与 `https://twitter.com/*`，`host_permissions` 只允许 `https://video.twimg.com/*`。不要加 `<all_urls>`、`downloads`、`tabs`、`storage`、`cookies` 等非必要权限；截帧路径不得发起任何网络请求/上传；不要引入远程脚本/字体/图片。转换页 `fetch` 保持 `credentials:'omit'`、`redirect:'error'`、`referrerPolicy:'no-referrer'`。
- 消息与窗口：内容脚本只在直链路径发送 `{type:'XGS_OPEN_CONVERTER', url}`；SW 校验 `sender.id === chrome.runtime.id`，同一 URL 用 `inFlight` 防并发，`chrome.runtime.getContexts` + `knownWindows` 查找已有 `converter.html`，`tabs.update` + `windows.update({focused:true})` 聚焦，没有才 `chrome.windows.create({type:'popup'})`。截帧路径不经过 SW。
- UI/文案：用户可见文案、错误、按钮、`aria-label`、文档统一中文；动态数据只用 `textContent`，不拼 `innerHTML`（页面注入也不使用 `innerHTML`）。注入按钮用 Shadow DOM + 构造式样式表（`CSSStyleSheet`）隔离样式；overlay host 用 `pointer-events:none`，按钮自身必须 `pointer-events:auto`。按钮文本默认「存 GIF」；直链忙碌/已打开状态与截帧 `data-state="capturing"`（「准备录制…」/「录制中 N%」/「转 GIF…」）都要有 `disabled`、`aria-busy`、`aria-label` 与文案反馈；失败/完成后恢复 idle。
- 转换参数集中在 `src/converter/core/timeline.js#GIF_DEFAULTS`（480 宽 / 15fps / 15s / 256 色 / 无限循环）。两条路径必须共用这些默认值和 `paletteFromRgbaFrames` / `encodeIndexedGif` / `applyPalette`；改任何参数必须同步：单元测试、E2E 断言、popup 文案、README、AGENTS.md。
- 兜底原则（直链）：源 MP4 一 `fetch` 成功就立刻设置「下载原 MP4」为可用（Blob URL）；后续任何转码失败都必须保留该兜底、显示可读中文错误、不自动下载坏 GIF、不卡住页面。自动下载/再存一份/原 MP4 全部走页面内 `<a download>` + Blob URL；不要改成 `chrome.downloads`，除非同步修改 manifest、单测与 README。
- 截帧原则：只对非 direct 源使用；不得先开转换窗口（X 标签页会被切后台节流）。录制前保存原始 `paused/muted/loop/currentTime/playbackRate`，临时暂停/静音/关循环/倍速 1/seek(0)；无论成功失败都要在 `finally` 里尽量恢复原状态。按钮进度 + 开始提示 toast + 成功/失败 toast；成功 toast 必须含尺寸/帧数/体积/时长/自动下载文件名，并说明流媒体/blob 视频没有原 MP4 可下载；错误必须中文可读、不得静默/假成功。
- 错误：直链核心抛 `TranscodeError`（`code` + 中文 `message`），UI 不静默失败；fetch 失败与转码失败用不同状态（`fetch-error` / `error`）。截帧核心抛 `CaptureError`（`code` + 中文 `message`，如 `NOT_READY`/`VIDEO_ERROR`/`SEEK_FAILED`/`TAINTED`/`PLAY_BLOCKED`/`REMOVED`/`STALLED`/`PAUSED`/`CAPTURE_FAILED`），内容脚本捕获后 toast error 并恢复按钮。
- 测试：新增/修复逻辑要补对应单测或 E2E 断言；不依赖真实 X 登录/外网/版权素材，视频夹具必须原创合成；测试报告如实区分「真实浏览器已验证 / 仅单元测试 / 未验证」。优先跑本次改动直接相关的专项测试；全量或大范围回归需单独授权（遵循全局规则），不自行做哈希校验。只在本项目内写入（临时目录 `tests/tmp/` 或 `$env:TEMP` 用完清理），不改系统代理/DNS/全局 git 配置，不 git push、不发 npm publish。

## 已知坑

- **按钮被 `<video>` 挡住**：overlay host 的 `pointer-events:none` 会继承到按钮，`.xgs-save` 必须显式 `pointer-events:auto`；早期 E2E 曾因漏写导致 Playwright 点击被 `<video>` 拦截。改 CSS 后保留真实点击 E2E。
- **overlay 挂载位置**：`findMediaHost(video)` 只选**仅包含这 1 个 `<video>`** 的 `[data-testid="videoPlayer"]`，再退 `videoComponent`、`tweetPhoto`、单视频祖先；绝不能挂到整条 `article` 或多视频网格（按钮会重叠、引用/多视频会串）。找不到单视频容器时 `ensurePositioned` 只在 `position: static` 时补 `relative`。X 可能回收节点，`scan()` 会清理断开 video 的 overlay/定时器、删除未被追踪的孤儿 overlay（含旧脚本实例残留），并防止同一 host 重复子节点；每 2 秒轻量扫描兜底 SPA 切换/节点复用。截帧中视频断开时 `capture-gif.js` 每帧检查 `isConnected` 并报 `REMOVED`。
- **真实 X 与 blob 路径**：实测真实 X 视频是 `preload="none"` + `video.src=blob:https://x.com/...`（MSE/HLS），`performance.getEntriesByType('resource')` 为空，所以旧 Resource Timing 回退在真实页面基本不可用；且 `canvas.drawImage(video)` + `getImageData()` 不污染。v1.0.1 起内容脚本对 blob/m3u8/其他源一律走页面内截帧，不再尝试用资源候选开转换页（`resolveVideoSource` 的旧回退仅保留做纯函数测试）。E2E `x-blob.html` 特意设置为 `preload=none`、暂停在中途、未静音、`clearResourceTimings()`，覆盖真实特征；它是完整 MP4 Blob（`URL.createObjectURL(blob)`）而非真正 MediaSource/HLS 分片流。另已于真实 X 公开推文页用 Playwright Chromium 验证截帧和自动下载（480×270、110 帧、7.33 秒、loop=0）；登录态下的不同 DOM 布局与长视频不在自动测试内。
- **截帧采样与恢复**：
  - 15fps 槽位 `slot = floor((currentTime + 0.0005) * fps)`；播放中仅在 `slot > 已采最大槽` 时 `drawImage(video,0,0,outW,outH)` + `getImageData`，缺失槽（rAF 抖动/低帧率/结尾 ended）在 `capture-core.finalizeCapturedFrames` 用前一帧补齐，复用直链同款 `encodeIndexedGif`（GIF89a、NETSCAPE2.0 loop=0、7/6cs 累计取整延迟、全局 256 色、无本地色表）。
  - 首帧在 seek(0) 后等 `requestVideoFrameCallback`（250ms 超时兜底）再采，避免采到空白/上一位置画面；再 `play()`。播放前 `muted=true`、`loop=false`、`playbackRate=1`，避免静音策略/循环绕回；`X` 自行把 `currentTime` 重置回 0 时用 `now + 0.2 < lastNow` 判定 wrap 并结束，按未知/已知时长决定是否裁剪帧数（已知时长保持计划帧数，未知时长按已采槽数裁剪）。
  - 切后台（`visibilitychange` hidden）会主动 `video.pause()`，回前台再 `play()` 恢复，避免 rAF 停摆丢帧；用户中途暂停会每 400ms 静音尝试 `play()` 恢复，5 秒无进展报 `PAUSED`/`STALLED`；`play()` reject `NotAllowedError` 报 `PLAY_BLOCKED`。
  - 内存：前 ≤6 帧保存 RGBA 建全局色表，之后立刻 `applyPalette` 只保存索引帧（最多 225 帧；纵向 854 高约 90MB，与直链相当）；不要存 225 份 RGBA。
  - 恢复：成功/失败都调用 `restoreVideoState`；原暂停 → 恢复暂停/静音/loop/倍速并 seek 回原时间；原播放 → seek 回原时间后先静音 `play()` 再恢复原静音状态。恢复在编码前执行，避免转录时视频停住。
- **截帧下载**：内容脚本里 `URL.createObjectURL(blob)` + 临时 `<a download>` + click 在真实 Chromium 的 E2E 与真实 X 公开推文页均已成功下载真实 GIF（无需 `downloads` 权限）；blob URL 60 秒后 revoke。登录态 X 标签页未单独区分，但与公开页使用同一内容脚本路径。
- **X 夹具与真实 DOM**：E2E 的 X 页面是本地原创深色夹具，引用推文在 1200 ms 后动态插入以测试 MutationObserver；`findMediaHost` 依赖 `data-testid`，真实 X 改版时需维护。卸载/重载扩展后已打开的 X 页面要刷新才会重新注入。
- **mp4box.js 2.6 API**：用 `MP4BoxBuffer.fromArrayBuffer(ab, 0)`、`file.appendBuffer(buf, true)`、`file.flush()`；`createFile(true)` 保留 mdat（moov 在文件尾也能抽到样本）。时长优先取 `movie.duration / movie.timescale`（edit-list 准确；`track.duration` 可能比实际多一帧，如 3s 夹具给出 3.033s）。`avcC` 用 `DataStream` 写出后要跳过前 8 字节 box 头（size+fourcc），再 `slice()` 成独立 `Uint8Array`。纯文本/坏文件不会触发 `onReady`，要按 `!movie` 报 `MP4_PARSE`。
- **WebCodecs H.264**：`VideoDecoder` 只在安全上下文存在（`chrome-extension://` 可以，`about:blank` 不行）；`avc1` 必须带 `description`（avcC），`codedWidth/Height` 取轨道尺寸。每个 `VideoFrame` 必须 `close()`，算法只保留至多 1 个 pending 帧（`handleFrame`/`finalizePending` 的 `finally`），否则解码器的输出帧池会耗尽卡死。喂块超过高水位（`decodeQueueSize > 24`）时 `await setTimeout(0)` 让出事件循环。超 15s 的源按 DTS（减去最小 DTS）只喂前 15.5s，避免白解整段长视频。
- **选帧/延迟**：直链输出占位槽 `slot = Math.round(relSec * fps)`，同一槽取离目标时间最近的一帧；低帧率源缺失的槽用前一帧索引补齐。GIF 延迟单位 1/100 秒，1/15s 不能整除，必须用 `buildDelayTable` 的累计取整 7/6 厘秒交替（每 15 帧精确 100cs）；不要固定每帧 7cs。gifenc 的 `delay` 参数是毫秒、内部 `Math.round(ms/10)`，传 `delayCs * 10`。
- **gifenc 的全局色表与兼容层**：`writeFrame` 只在第一帧传 `{palette, repeat:0, colorDepth}`；后续帧不能再传 palette，否则每帧都写本地色表。`colorDepth` 必须与调色板大小匹配且最小 2（1 色纯色视频 `quantize` 只返回 1 个颜色，也要能编码，`colorTableSize` 至少 2）。gifenc 包同时有 ESM（esbuild 用）与 CJS（Node 直接解析到）构建，Node 命名导入会失败，因此统一经 `src/converter/core/gifenc.js` 的命名空间导入取 `default ?? namespace` 再解构；不要改回 `import { GIFEncoder } from 'gifenc'`。
- **调色板与体积**：取开头最多 6 个最终输出帧、按 `pixelCount > 200000 ? 4 : 2` 步长抽样后 `quantize(sample, 256, {format:'rgb565'})`；后续帧都套同一张全局色表，没有抖动；`quantize`/`applyPalette` 使用 `new Uint32Array(t.buffer)`，传入的 RGBA 数组必须是 offset 0 的整块 buffer（`ImageData.data` 满足；不要传带偏移的 subarray）。全量索引帧数组最多 225 帧，纵向 854 高时约 90 MB 内存，属可接受范围。
- **mp4box 2.6 与 Node 单测**：`demuxMp4Video` 在 Node 可用（纯 JS），`tests/unit/mp4-demux.test.mjs` 直接解析两个原创夹具；解复用结果里 `samples[].data` 是 Uint8Array 视图，sample 有独立 `timescale`。不要给 `demuxMp4Video` 传会被 detach 的 buffer。
- **自动下载**：直链转换页与内容脚本都用 `<a download>` + Blob URL，真实 Chromium 中由 Playwright 页面 `download` 事件捕获成功；不要误加 `downloads` 权限。`x-gif-<时间戳>.gif` 时间戳是本地 `YYYYMMDD-HHmmss`，同一秒内点「再存一份」会与首次同名（内容逐字节相同），属预期。GIF 自动下载失败未单独模拟；直链页面保留「再存一份」，截帧路径重新点「存 GIF」。
- **GIF 下载校验**：E2E 不计算哈希，用 `Buffer.equals` 对比字节、`parseGif` 校验结构、`scripts/verify-gif.py`（Pillow）分别校验直链与截帧 GIF（45 帧/不同画面/3000ms/loop=0/60-70ms）。E2E 报告里不要声称真实登录态 x.com 或 Edge 已验证。
- **Playwright 夹具路由**：单条 `context.route('**/*')` 覆盖所有页面（含 popup 转换页与 SW 发起的 fetch），顺序是最后注册优先，所以别再多注册互相覆盖的 route。视频响应要带 `access-control-allow-origin: *`（blob 夹具的页面 `fetch` 需要 CORS）、`content-length`；`x.com/favicon.ico` 返回 204。`context.waitForEvent('page')` 必须先在点击前设好；popup 页刚创建时先 `setViewportSize({width:600,height:900})` 再截图，等待其 URL 变为 `chrome-extension://` 再解析参数。
- **E2E 进度截图与等待**：直链转换页先进入 `downloading` 再 `decoding` → `encoding` → `done`；进度截图要在 `decoding/encoding` 状态 20ms 轮询窗口里截（3 秒夹具约 1.5 秒解码时间）。截帧步骤要在点击前先挂 `blobPage.waitForEvent('download')`，25ms 轮询按钮 `.xgs-label` 出现「录制中/转 GIF」并截图；截帧完成等待 toast 含「已保存 GIF」且按钮恢复 idle，再校验视频恢复 paused/muted/currentTime 与无新页面/无新请求。重复点击步骤要等主按钮 1.5s 冷却结束；点击前记录 `context.pages().length`，再验证不变与 toast 含「已切换到之前的窗口」。
- **SPA 测试**：`history.pushState` 不触发 `popstate`，所以 E2E 在页面里同时替换 `#timeline` 的 DOM，让内容脚本靠 MutationObserver / 2 秒安全扫描清理旧按钮并注入新按钮；切到无视频路由必须变为 0 个 overlay。
- **PowerShell 控制台/证据编码**：`tests/evidence/*.txt` 是 UTF-8；本机 PowerShell 管道显示中文可能乱码（`Tee-Object` 曾出现替换符），读取文件用 `read` 工具或 `Get-Content -Encoding UTF8`；重新捕获输出时用 Node `fs` 直接写 UTF-8，或设置 `[Console]::OutputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)`。证据文件实际内容以 UTF-8 读取为准。
- **依赖安装提示**：npm 11 安装 esbuild 时可能提示 `install-scripts` 未 approve，但可选平台二进制已就位，`./node_modules/.bin/esbuild` 与构建均正常；不要为此改全局 npm 配置。图标脚本 `npm run icons` 使用 PATH 中的 `python`（需 Pillow），换机器也可直接运行 `scripts/generate-icons.py` 或手动放图标；图标已生成，普通构建不需要运行。
