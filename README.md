# X 动图保存器（Chrome / Edge 扩展）

> 版本 **1.0.1** · Manifest V3 · 桌面 Chrome / Edge · 纯本地转换 · 界面与文档中文

在 X 推文的视频/GIF 右上角点一下「存 GIF」，扩展会在你的浏览器里把它转成**真正的动画 GIF89a**，并自动下载 `x-gif-<时间戳>.gif`。视频不上传、不经过任何第三方解析服务、不读取 X 登录凭据。

扩展有两条本地转换路径：

- **直链 MP4 路径**：`currentSrc` / `src` / `<source>` 直接是 `https://video.twimg.com/...mp4` 时，打开扩展转换小窗口，下载原 MP4 → WebCodecs 解码 → GIF89a；同时可下载原 MP4 兜底。
- **页面内实时截帧路径**：`blob:`（X 真实页面常见的 MSE/HLS 播放）、直链 `.m3u8` 或资源解析失败时，不再要求 MP4 地址，而是在当前 X 标签页里把 `<video>` 已渲染画面按 15fps 实时采样到 Canvas → 用同一套调色板/GIF 编码器生成 GIF 并自动下载。该路径拿不到源 MP4，所以不提供原 MP4 下载。

---

## 这是什么 / 为什么需要它

X 上的「GIF」现在实质是 **短视频 H.264 MP4**，网页里并没有 `.gif` 文件可以直接「另存为图片」，所以想存进相册、发到只认 GIF 的聊天工具或贴图库，会卡在「找不到 GIF」这一步。

本扩展解决的就是这一步：

1. 在 X 页面每条含视频的推文媒体容器右上角注入一个小按钮「存 GIF」（引用推文、同一推文多段媒体也各自有独立按钮）。
2. 点一下后按视频源分流：
   - 直接是 `video.twimg.com` 的 MP4：打开扩展转换小窗口，通过扩展的 `video.twimg.com` 访问权限下载源 MP4，在**浏览器本地**用 `mp4box.js` 解复用 + WebCodecs `VideoDecoder` 解码 + Canvas 缩放 + `gifenc` 量化/编码；页面提供 GIF 预览、「再存一份」、「下载原 MP4」。
   - 真实 X 常见的是 `video.src = "blob:https://x.com/..."` 的 MSE/HLS 流，而且 `performance.getEntriesByType('resource')` 里没有任何 `video.twimg.com` 候选。此路径直接在**内容脚本里**静音回放这个 `<video>`，用 `requestAnimationFrame` 按 15fps 采样 `ctx.drawImage(video, …)` + `getImageData()`（与主世界同一 DOM，实测不污染 Canvas），复用同一套 480px / 15fps / 最长 15 秒 / 256 色 / 无限循环规则在本地生成 GIF，并通过 Blob URL + `<a download>` 自动下载。不依赖 Resource Timing、不打开新窗口、不发起额外网络请求。
3. 两条路径都输出 480px 宽、偶数高、15fps、最长 15 秒、256 色全局调色板、无限循环的 GIF89a，并自动触发下载 `x-gif-<时间戳>.gif`。
4. 直链路径只要源视频下载到内存，后续任何转码失败都不会丢掉兜底：「下载原 MP4」仍可保存完整源文件。截帧路径没有源 MP4，失败时会给出可读中文错误并恢复按钮可用，不会静默或假成功。

---

## 安装（无需构建，加载即用）

`extension/` 目录已经是可直接加载的构建产物，**不需要**先运行 `npm install` 或构建。

### Chrome

1. 打开 `chrome://extensions`。
2. 打开右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」。
4. 选择本项目的 `extension/` 目录。
5. （可选）在工具栏的拼图图标里把「X 动图保存器」固定出来，方便查看使用说明 popup。

### Edge

1. 打开 `edge://extensions`。
2. 打开左下角的「开发人员模式」。
3. 点击「加载解压缩的扩展」。
4. 选择本项目的 `extension/` 目录。

> 如果安装/重新加载扩展前就已经打开了 x.com 标签页，请**刷新一下该标签页**，内容脚本才会注入。修改源码后运行 `npm run build`，再到扩展管理页点一下刷新按钮。

---

## 使用方法

1. 打开 `https://x.com/home`（或 `https://twitter.com/home`），进入时间线、推文详情或个人页。
2. 找到带 GIF / 视频的推文，把鼠标移到视频上：右上角会出现深色小按钮 **「↓ 存 GIF」**（已带无障碍标签 `aria-label="保存这条推文里的动图为 GIF"`）。
3. 点击它：
   - **直链 MP4**：按钮立即变为「正在打开…」并禁用；扩展打开一个 620×900 的转换小窗口 `converter.html?url=<编码后的 MP4 地址>`；再次点击同一条视频时只聚焦已有的转换窗口，不会再开第二个（按钮短暂显示「已打开」并提示「已切换到之前的窗口」）。
   - **blob / 流媒体截帧**：按钮变橙色并显示「准备录制…」→「录制中 N%」→「转 GIF…」，同时禁用防止重复点击；页面底部 toast 提示「正在录制视频画面转 GIF，请保持 X 标签页在前台（约 N 秒）…」。录制耗时约等于 `min(视频时长, 15 秒)`（另加少量编码时间）。录制期间视频会被静音、从头播放并临时关闭循环；结束后尽量恢复原来的播放/暂停、静音、循环和播放位置。完成后自动下载 `x-gif-YYYYMMDD-HHmmss.gif`，toast 显示尺寸、帧数、体积、时长、文件名，并说明流媒体/blob 视频没有原 MP4 可下载。
4. 直链 MP4 转换窗口会依次显示三步进度：**下载源视频 → 解码转 GIF → 完成**；完成后页面里出现真实可播放的 GIF 预览、尺寸/帧数/时长/帧率/体积/循环方式，以及「再存一份」「下载原 MP4」。
5. 点击工具栏里的扩展图标，会显示中文使用说明、默认输出参数与版本号。

### 页面内会遇到的提示

| 情况 | 表现 |
| --- | --- |
| `blob:` / MSE 视频（X 真实页面的常见情况） | 内容脚本在页面内实时截帧转 GIF；按钮显示「准备录制… / 录制中 N% / 转 GIF…」，toast 提示保持 X 标签页在前台；完成后自动下载 GIF 并显示结果 toast。不打开新窗口、不发起额外网络请求，也不提供原 MP4 下载。 |
| `blob:` 视频页面还没加载画面 | 先在点击手势内静音 `play()` 辅助加载并等待约 2.5 秒；就绪后正常录制。 |
| 视频迟迟无法播放 / 失效 | 中文错误 toast：「视频源暂时没有可截取的画面：请先点一下视频播放，等画面出现后再点「存 GIF」。」或「视频源无法播放或已失效，请刷新 X 页面后再点「存 GIF」。」；按钮恢复可用，不打开窗口。 |
| 直链 `.m3u8` / 其他非 `video.twimg.com` 视频源 | 同样走页面内实时截帧路径（只要能渲染播放即可截帧）；若视频无法加载则给出上述中文错误。 |
| 录制中视频被页面移除 / 暂停 / 卡住 / 播放被阻止 | 给出对应中文错误（如「视频已被页面移除，录制中断…」「视频处于暂停状态，无法继续录制…」「视频播放卡住了，录制超时…」「浏览器阻止了视频自动播放…」），不生成坏 GIF，按钮恢复可用；暂停后会自动尝试静音恢复播放。 |
| Canvas 被跨域污染（`SecurityError`） | 中文错误 toast：「无法读取这条视频的画面（受跨域保护限制，canvas 被污染），不能截帧转 GIF。」不会静默、不会假成功。 |
| 源视频超过 15 秒 | 截帧路径只录制前 15 秒（最多 225 帧）并在成功 toast 中提示已截取前 15 秒；直链路径转换完成后页面显示黄色「已截取前 15 秒」提示，完整原 MP4 仍可下载。 |
| 直链源 MP4 损坏/无法解码 | 转换窗口显示红色「转换失败」和具体中文原因；不会自动下载坏 GIF；「下载原 MP4」仍可用。 |
| 转换窗口地址非法/不是 `video.twimg.com` 的 MP4 | 转换窗口直接显示红色「链接无效」，不发起任何网络请求，下载按钮全部禁用。 |

---

## 默认输出参数

没有设置页，两条路径共用同一组默认值（集中定义在 `src/converter/core/timeline.js#GIF_DEFAULTS`）：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| 输出宽度 | **480px** | 保持源宽高比；高度四舍五入到**偶数**，最小 2px。例：640×360 → 480×270；1080×1920 → 480×854；500×500 → 480×480。源视频比 480 窄时也会输出 480 宽。 |
| 帧率 | **15 fps** | 直链路径取与每个 15fps 目标时间点最近的一帧；截帧路径按播放时间 `floor(currentTime × 15)` 取槽，缺失槽用前一帧补齐。GIF 延迟以 1/100 秒存储，1/15s 无法整除，因此用**累计取整的 7/6 厘秒交替**（7,6,7,7,6…），每 15 帧精确合计 100cs，整段不漂移。 |
| 时长上限 | **15 秒** | 超过 15 秒只取前 15 秒（最多 225 帧）；3 秒源输出 45 帧 / 3.00 秒。 |
| 调色板 | 最多 **256 色**，单张全局色表 | 两条路径都从开头最多 6 个输出帧采样（按像素步长抽样）用 `gifenc.quantize`（rgb565）生成全局色表；后续帧复用，不写本地色表，无抖动。纯色视频会自动退化为更少的颜色。 |
| 循环 | **无限循环** | 写入 `NETSCAPE2.0` 应用扩展，loop count = 0。 |
| 音轨 | **忽略** | 直链路径 `mp4box.js` 只抽取视频轨（H.264）；截帧路径录制时静音，GIF 本身无声。 |
| 文件名 | `x-gif-YYYYMMDD-HHmmss.gif` | 本地时间；直链路径的原 MP4 为 `x-video-YYYYMMDD-HHmmss.mp4`。 |
| 格式 | GIF89a | 每帧延迟显式写入图形控制扩展；256 色时 LZW 最小码长为 8。 |

---

## 权限与隐私

### Manifest 权限清单（v1.0.1 无新增权限）

| 配置 | 内容 | 用途 |
| --- | --- | --- |
| `host_permissions` | 仅 `https://video.twimg.com/*` | 直链 MP4 路径下转换页在后台用扩展权限直接 `fetch` 源 MP4（`credentials: 'omit'`、`redirect: 'error'`、`referrerPolicy: 'no-referrer'`）；截帧路径不发起任何 fetch。 |
| `content_scripts.matches` | 仅 `https://x.com/*`、`https://twitter.com/*` | 在 X 页面扫描 `video`、向单视频媒体容器注入「存 GIF」按钮、显示 toast；判断直接 MP4 或 `blob:`/HLS；截帧路径在页面内读取 `<video>` 画面、Canvas 编码 GIF、Blob URL + `<a download>` 触发下载。 |
| `permissions` | **未申请任何额外权限** | 仍然没有 `downloads`（两条路径都用 Blob URL + `<a download>` 触发下载）、没有 `tabs`、`storage`、`cookies`、`history`、`scripting`、`webRequest`、`activeTab` 等。 |
| `optional_permissions` / `optional_host_permissions` | 无 | 不动态扩权，没有 `<all_urls>`。 |
| `web_accessible_resources` / `externally_connectable` | 无 | 页面脚本不能连接扩展，外部网页不能调用扩展消息。 |
| `content_security_policy` | 未覆盖，保持 MV3 默认 CSP | 不加 `unsafe-eval`，也没有 `wasm-unsafe-eval`（没有使用 wasm）。 |

### 数据流与边界

- **直链 MP4 白名单**：只接受 `https://video.twimg.com/` 的 `.mp4`。`src/shared/url.js#parseTwimgMp4Url` 会拒绝 http、其他域名、仿冒域名（如 `video.twimg.com.evil.example`）、带用户名/密码的地址、非默认端口、`.m3u8` / `.m4s` / `.mp4.exe` 等。内容脚本、Service Worker、转换页三处都做校验；转换页在 `fetch` 之前校验，非法地址不会发起任何网络请求。
- **截帧路径零网络请求**：只读取页面里已经播放/已加载的 `<video>` 元素当前画面；`content.js` 不请求 `video.twimg.com` 也不请求任何其他地址；画面只进入本页 Canvas 与本地 GIF 编码器。
- **本地处理**：两条路径都在浏览器内存里完成解复用/截帧、缩放、量化、编码；不上传到任何服务器，不调用第三方解析 API，不加载远程脚本、字体、图片或 CDN 代码。`mp4box.js` 与 `gifenc` 全部打包进 `extension/converter.js`；`gifenc` 也随 `content.js` 打包供截帧路径使用。
- **不读取 X 登录态凭据**：内容脚本只读公开 DOM 与视频元素；直链转换页的 `fetch` 显式设置 `credentials: 'omit'`，不读取 cookie、localStorage、token 或 X API。
- **Service Worker 很薄**：`background.js` 只做内部消息路由（`XGS_OPEN_CONVERTER`，并校验 `sender.id` 为本扩展）与打开/聚焦转换窗口，不抓取、不上传、不读取页面内容。截帧路径不经过 Service Worker。
- **下载**：直链转换页与内容脚本都把 GIF / MP4 做成 Blob 对象 URL，用临时 `<a download>` 触发浏览器下载；不需要 `downloads` 权限，两条路径都经过真实浏览器下载事件验证（截帧路径直接在 X 页面内容脚本里触发）。
- **恢复页面视频状态**：截帧期间临时设置 `muted=true`、`loop=false`、`playbackRate=1`、暂停并 `currentTime=0`；结束后（成功或失败）在 `finally` 中尽量恢复原来的暂停状态、静音、循环、播放速率与播放位置，并避免视频卡在静音/暂停。

> 如果未来 X 更换 CDN 域名，直链路径必须显式修改 `manifest.json` 的 `host_permissions` 与 URL 校验规则，并重新评估权限说明；本项目刻意不把它放宽成 `<all_urls>`。截帧路径不依赖 CDN 域名，只依赖页面能渲染视频。

---

## 测试与验证结果

所有测试都可以重复运行，不依赖真实 X 登录或外网。以下结果为 **2026-12-19 在本机实际运行** 的最终结果，原始输出和证据保存在 `tests/evidence/`。

### 运行命令

```powershell
npm install            # 仅开发/测试需要；加载 extension/ 不需要
npm test               # 自动先 build，再跑 Node 单元测试（9 个文件、43 项）
npm run test:e2e       # 自动先 build，再用本机 Playwright Chromium 跑真实浏览器 E2E（13 步）
npm run verify         # 等价于 npm test && npm run test:e2e
```

- `npm test` 与 `npm run test:e2e` 都带 `pre*` 钩子，会先执行 `node scripts/build.mjs`，保证测到的是当前源码构建出的 `extension/`。
- 环境：Node `v24.18.0`、npm `11.21.3`；Playwright Chromium 1255（Chrome for Testing 159.0.8154.6，headless + 持久化 profile）；Pillow 12.3.0。
- E2E 脚本会自动在系统 Playwright 浏览器缓存（Windows 为 `%LOCALAPPDATA%\ms-playwright\chromium-*\chrome-win64\chrome.exe`）查找最高版本 Chromium；可用 `E2E_CHROME_PATH`、`E2E_PYTHON` 覆盖路径。`playwright-core` 由 npm 安装，不会另外下载浏览器。
- **测试隔离**：E2E 用一条 `context.route('**/*')` 统一拦截所有 http(s) 请求；只允许 `x.com`、`twitter.com`、`video.twimg.com` 三个域并由本地夹具应答，其他域一律 `abort` 并记录。没有登录真实 x.com，也没有发出外网业务请求。

### 结果摘要

| 测试 | 结果 | 耗时 | 证据 |
| --- | --- | --- | --- |
| `npm test`（Node 单元测试） | **43 / 43 通过，0 失败**（9 个测试文件） | 约 `0.65 s`（见 `unit-test-output.txt` 的 `duration_ms`） | `tests/evidence/unit-test-output.txt` |
| `npm run test:e2e`（真实 Chromium + 已加载扩展） | **13 / 13 步通过** | 步骤累计 `35,622 ms`（报告起止 `2026-12-19T10:37:18Z` → `10:37:56Z`，约 38.5 秒） | `tests/evidence/e2e-output.txt`、`tests/evidence/e2e-report.json` |
| Pillow 独立校验直链示例 GIF | **通过**：GIF，480×270，45 帧，`is_animated=true`，45 张不同画面，`loop=0`，总时长 3000ms，帧时长 `{60, 70}` ms | — | `tests/evidence/pillow-report.json` |
| Pillow 独立校验截帧示例 GIF | **通过**：GIF，480×270，45 帧，`is_animated=true`，42 张不同画面，`loop=0`，总时长 3000ms，帧时长 `{60, 70}` ms | — | `tests/evidence/pillow-capture-report.json` |
| 直链示例 GIF | `tests/evidence/sample-output.gif`（636,966 bytes，480×270，45 帧，3.00 秒，无限循环） | — | 同左 |
| 截帧示例 GIF | `tests/evidence/capture-output.gif`（647,005 bytes，480×270，45 帧，3.00 秒，无限循环） | — | 同左 |

### 真实浏览器 E2E 验证了什么

每一步都由 Playwright 驱动真实 Chromium 159 加载解压后的 `extension/` 执行，全部基于本地原创夹具：

1. **扩展加载与 popup**：Service Worker `background.js` 正常注册（MV3，`chrome.runtime.getManifest().version === "1.0.1"`，`chrome.runtime.getContexts` / `chrome.windows.create` 可用）；打开 `popup.html` 验证标题、`v1.0.1`、三步说明、480/15/256/本地处理/下载原 MP4 / blob / 实时录制等中文文案；截图 `07-popup.png`。
2. **X 主页初始按钮 + 引用推文动态加载**：拦截 `https://x.com/home` 返回本地深色 X 风格夹具（原创合成视频）。初始只有 1 条视频时注入 1 个按钮；验证按钮位于 `videoPlayer` 容器内、距顶部 8px、距右侧 8px、尺寸 65×28px、`aria-label` 正确、不与底部原生假控件/GIF 标重叠。页面脚本 1200ms 后模拟 SPA 动态插入引用推文（`ext_tw_video` 路径、带 `?tag=12`），MutationObserver 防抖后总数变为 2、每个容器恰好 1 个 overlay、引用卡片里有独立按钮。滚动到底再回来仍为 2 个。截图 `01-x-content-buttons.png`。
3. **直链完整主链路（保持原行为）**：点击第 1 个按钮后立即读到按钮 `disabled=true`、`aria-busy=true`、忙碌文案；打开的新页面 URL 为 `chrome-extension://<id>/converter.html?url=<encodeURIComponent(主视频地址)>`；转换中捕捉到「正在解码转 GIF… 第 x / 45 帧」并截图 `02-converter-progress.png`。完成后状态 `done`、三步全 `done`、100%、`<img>` 预览 480×270 真实可播；参数显示 480 × 270 / 45 帧 / 3.00 秒 / 15 fps / 622.0 KB / 无限循环；自动下载 `x-gif-*.gif`（**636,966 bytes**，另存 `sample-output.gif`）；Node 块解析确认 GIF89a、480×270、45 帧、NETSCAPE2.0 loop=0、6/7cs 延迟、0 本地色表、256 色全局色表、LZW 最小码长 8；Pillow 确认 45 帧 / 45 张不同画面 / 3000ms；「再存一份」逐字节相同；「下载原 MP4」340,447 bytes 与夹具逐字节相同；转换页控制台无错误；截图 `03-converter-done.png`。
4. **重复点击聚焦已有窗口**：等按钮冷却结束再点第 1 个按钮，出现「转换窗口已打开，已切换到之前的窗口。」toast，`context.pages().length` 不变，已有转换页 URL 不变且仍打开——没有开第二个窗口。
5. **SPA 路由切换**：在 X 标签页里执行 `history.pushState('/spa-route-switch')` 并把时间线 DOM 整段替换成新视频（`multi_a.mp4`）后，只剩新视频的 1 个按钮、旧按钮全部清理；再切到无视频路由并清空时间线后，按钮数变为 0。
6. **同一推文多段媒体 + `<source>`**：`https://x.com/multi` 夹具中一条推文并排两段视频、另一条视频只在 `<source>` 子元素里写地址；3 个 overlay 分别挂在 `videoPlayer`（对应 `video-a/b/c`）上，逐个点击后转换页收到的 `url` 参数依次为 `multi_a.mp4`、`multi_b.mp4`、`.../multi_c.mp4?tag=9`，没有串号。截图 `01b-x-multi-buttons.png`。
7. **twitter.com 域名**：`https://twitter.com/home` 同样注入按钮。
8. **真实 X 风格 `blob:` 视频 → 内容脚本实时截帧 → 真实下载 GIF（v1.0.1 新增）**：夹具 `x-blob.html` 用页面 `fetch` 得到 MP4 并设成 `blob:` URL，模拟真实 X：`preload="none"`、`loop=false`、`readyState=4`、`duration=3.0s`、640×360、视频暂停在 `0.4s`、静音关闭，并调用 `performance.clearResourceTimings()` 使性能时间线里**没有任何** `video.twimg.com` 候选。点击「存 GIF」后验证：
   - 按钮立即 `disabled=true`、`data-state="capturing"`、`aria-busy=true`、`aria-label` 含录制；随后进入「录制中 N%」进度并截图 `09-x-capture-progress.png`，info toast 显示「正在录制视频画面转 GIF，请保持 X 标签页在前台（约 3 秒）…」；
   - 约 3 秒后按钮短暂显示「转 GIF…」，随后真实浏览器 `download` 事件收到 `x-gif-20261219-183744.gif`（**647,005 bytes**，另存 `capture-output.gif`）；全程没有打开转换窗口/新页面（`context.pages().length` 不变），没有新增 `video.twimg.com` 请求，X 页面控制台无错误；
   - Node 块解析：GIF89a，480×270（偶数高），45 帧，NETSCAPE2.0 loop=0，延迟 6/7cs 交替（合计 300cs / 3.00 秒），0 本地色表，256 色全局色表，结束字节 0x3B；Pillow 独立确认 45 帧 / 42 张不同画面 / 3000ms / 帧时长 `{60,70}`ms；
   - 完成后按钮恢复「存 GIF」可用、`aria-label` 复原；info toast 显示「已保存 GIF：480×270，45 帧，631.8 KB，3.00 秒。已自动下载 x-gif-*.gif（流媒体/blob 视频没有原 MP4 可下载）。」并截图 `10-x-capture-done.png`；
   - 视频状态恢复为暂停、静音关闭、循环关闭、`currentTime ≈ 0.4s`、`readyState=4`。
9. **无法加载画面的 blob 视频**：夹具里只有一个不存在的 `blob:` 地址；点击后辅助播放/等待失败，页面底部出现中文错误 toast（`role=status`、`aria-live=polite`、`data-kind=error`，提示视频源无法播放/请先播放后再点「存 GIF」），不打开新窗口，按钮恢复可用且 `aria-label` 复原。截图 `06-x-no-source-toast.png`。
10. **非法 URL / host 拒绝**：分别测试 `https://evil.example/cat.mp4`、`http://video.twimg.com/tweet_video/x.mp4`、仿冒域 `https://video.twimg.com.evil.example/x.mp4`、`https://video.twimg.com/tweet_video/x.m3u8`、缺少 `url` 参数；全部进入 `invalid` 状态，红色中文错误「链接无效」+ 具体原因，进度 0%，两个下载按钮禁用、无预览、无下载事件，**网络请求新增数为 0**。截图 `04-converter-invalid-url.png`。
11. **转码失败保留兜底**：`corrupt.mp4` 路由返回 79 字节纯文本；转换页进入 `error` 状态，显示「转换失败」+「读取 MP4 失败：文件可能已损坏或不是有效的 MP4…可以点下方『下载原 MP4』保存它」，步骤为 `done / error / pending`，没有自动下载 GIF；点击「下载原 MP4」下载成功（`x-video-*.mp4`，79 bytes，与已下载源字节一致）。截图 `05-converter-failed-fallback.png`。
12. **16 秒源截取到 15 秒**：`long_16s.mp4` 转换完成约 5.5 秒；页面显示黄色提示「已截取前 15 秒 / 源视频时长约 16.00 秒，超过 15 秒上限：GIF 只截取前 15 秒。完整内容请点『下载原 MP4』。」；参数为 480 × 270、225 帧、15.00 秒、15 fps、无限循环；下载的 GIF 为 4,130,091 bytes，225 帧 / 1500cs、loop=0、含 NETSCAPE2.0。截图 `08-converter-truncated-15s.png`。
13. **全局网络卫生**：共拦截 11 个 `video.twimg.com` 请求（媒体加载 + 转换页 fetch），请求域仅 `x.com`、`twitter.com`、`video.twimg.com`；**外部请求 0 个、夹具页面脚本错误 0 个**；截帧路径没有产生任何额外请求。

### 证据清单（`tests/evidence/`）

| 文件 | 内容 |
| --- | --- |
| `sample-output.gif` | 直链 MP4 路径由真实浏览器下载并另存的成品示例（636,966 bytes，480×270，45 帧，3 秒，无限循环）。 |
| `capture-output.gif` | v1.0.1 真实 X 风格 `blob:` 视频由**内容脚本实时截帧**生成并由浏览器下载的成品示例（647,005 bytes，480×270，45 帧，3 秒，无限循环）。 |
| `01-x-content-buttons.png` | 模拟 X 主页（原创测试夹具）：初始推文与动态加载的引用推文各自右上角有「存 GIF」按钮。 |
| `01b-x-multi-buttons.png` | 同一推文两段媒体 + `<source>` 视频的 3 个独立按钮截图。 |
| `02-converter-progress.png` | 直链转换页「正在解码转 GIF…」进度中状态（步骤 2 进行中）。 |
| `03-converter-done.png` | 直链转换完成：GIF 预览、尺寸/45 帧/3.00 秒/622.0 KB/无限循环、自动下载文件名、两个按钮。 |
| `04-converter-invalid-url.png` | 非法 host 被拒绝的中文「链接无效」页面。 |
| `05-converter-failed-fallback.png` | 损坏 MP4 的「转换失败」状态 + 仍可用的「下载原 MP4」兜底。 |
| `06-x-no-source-toast.png` | 无法加载画面的 `blob:` 视频：辅助播放失败后的中文错误 toast。 |
| `07-popup.png` | 工具栏 popup 中文说明（含双路径说明）、默认参数与 `v1.0.1` 版本号。 |
| `08-converter-truncated-15s.png` | 16 秒源截取前 15 秒的提示与 225 帧/15.00 秒结果。 |
| `09-x-capture-progress.png` | 截帧路径录制中：按钮「录制中 0%」+ 提示保持标签页在前台的 toast。 |
| `10-x-capture-done.png` | 截帧路径完成：成功 toast（尺寸/帧数/体积/时长/自动下载/无原 MP4 边界），按钮恢复「存 GIF」，视频恢复到 0.4 秒暂停画面。 |
| `unit-test-output.txt` / `e2e-output.txt` | 最终运行的完整原始输出（UTF-8，含构建清单与每项测试结果）。 |
| `e2e-report.json` / `pillow-report.json` / `pillow-capture-report.json` | E2E 的结构化报告（步骤、下载、网络统计、截帧状态与恢复、Pillow 校验），便于复查数字。 |

### 验证范围矩阵（如实区分）

**已由真实 Chromium 159 加载扩展后验证：**

- 扩展加载、Service Worker 注册、popup 内容与版本 `v1.0.1`；
- x.com 主页按钮注入、位置/尺寸/无障碍标签/不遮挡原控件、引用推文动态加载后的二次注入、滚动稳定、SPA `pushState` + DOM 替换后的清理与重注、twitter.com 注入；
- 同一推文多段媒体与 `<source>` 子元素的按钮—视频对应关系；
- 点击按钮的即时反馈；直链路径的 `encodeURIComponent` 参数、popup 转换窗口打开；重复点击聚焦已有窗口且不新建窗口；
- 直接 `https://video.twimg.com/...mp4` 完整链路：下载、解复用、WebCodecs 解码、调色板量化、GIF 编码、Blob 自动下载、再存一份、下载原 MP4；
- **`blob:` 视频截帧链路**：`preload="none"`、资源时间线清空、暂停在 0.4 秒且未静音的真实 X 风格夹具；按钮进度状态与 toast；内容脚本在真实扩展隔离世界中完成 `video` → Canvas → `getImageData` → 全局调色板 → GIF89a 编码 → Blob URL + `<a download>` 真实下载；不打开新窗口、不新增网络请求；录制后恢复暂停/静音/循环/播放位置；Node GIF 块解析 + Pillow 独立校验（45 帧、42 张不同画面、3000ms、loop=0、60/70ms、480×270）；
- 无法播放的 `blob:` 视频：辅助播放/等待失败后的中文错误 toast、不打开窗口、按钮恢复；
- 损坏 MP4 的可读中文错误 + 原 MP4 兜底真实下载；16 秒源直链转码截取 15 秒（225 帧 / 15.00 秒）提示与真实输出；
- 非法 host / http / 仿冒域 / m3u8 / 缺参数的转换页中文拒绝与 0 网络请求；
- 测试全程外部网络请求 0 个、夹具页面脚本错误 0 个。

**仅由 Node 单元测试覆盖（未单独在浏览器里验证）：**

- 新增 `capture-core.js`：捕获帧最终合成（RGBA 队列 → 全局调色板 → 索引帧；已有调色板时继续转换队列）；前导/中间/缺失槽用前一帧补齐；15fps 6/7cs 延迟表（如 8 帧合计 53cs）；截断标记/源时长原样传出；非法尺寸/帧数/空帧/尺寸不匹配抛 `RangeError`；
- 新增 `chooseSaveRoute`：只有直接 `video.twimg.com` MP4（含 `<source>`）走 converter；`blob:`（即使性能时间线有候选）、m3u8、其他 host、空源全部走页面内截帧；
- `resolveVideoSource` 的旧 Resource Timing 候选启发式仍保留为纯函数并由原单测覆盖（内容脚本 v1.0.1 起不再用 blob 资源候选开转换页）；
- `parseTwimgMp4Url` 的其余边界输入（端口、userinfo、尾随点、超长 URL、大小写 scheme、`.mp4.exe` 等 27 组拒绝用例）；
- 输出尺寸的更多宽高比（1080×1920、720×1280、奇数源尺寸、正方形等）与精确 15 秒/未知时长等时间线规划；
- `gifenc` 编码器的自定义延迟、有限循环次数、单色（1 色）调色板、全局色表与 LZW 码长匹配、非法输入校验；取色函数纯色/红蓝双色/非法帧测试；
- `mp4box` 解复用对空输入/纯文本/过短缓冲的中文报错；16 秒夹具按 DTS 截取 15.5 秒后再解码的策略；`buildDecoderConfig` 有无 description 两种情况；
- 背景窗口去重辅助函数（不同编码等价、查询参数顺序、无 windowId 的 context 等）；文件名/体积格式化与错误消息兜底；
- manifest 静态契约：MV3、名称/描述/版本与 `package.json` 一致、4 个 PNG 图标头与尺寸、`host_permissions` 仅 `video.twimg.com`、无额外 permissions（仍无 `downloads`）、content script 仅匹配两域、`extension/` 目录文件集合、HTML 无内联脚本/事件处理器/远程资源、未放宽 CSP、bundle 不含 CDN / `importScripts` / `chrome.downloads` 等。

**未验证 / 需要如实说明的项：**

- **真实 MSE/HLS 与登录态 X 页面的覆盖范围**：自动化 E2E 使用本地 `blob:` 视频夹具复现「`preload=none`、`video.src` 为 `blob:`、性能时间线为空、暂停在中途、未静音」等特征（夹具是完整 MP4 Blob，不是真正的 MediaSource/HLS 分片流，缓冲/seek 细节可能与真实 MSE 不同），不依赖真实 X 登录或外网。另已在真实 X 公开推文页（Chrome for Testing 159、新构建扩展、无需登录）验证：X 的 `blob:` MSE 视频可在内容脚本中通过 Canvas 截帧并自动下载有效 GIF（480×270、110 帧、7.33 秒、loop=0）。真实登录态下的不同 DOM 布局、长视频，以及真正的 MediaSource/HLS 分片流细节未纳入可重复自动测试。
- **Canvas 跨域污染错误分支未做真实 E2E**：`SecurityError` / 画面读取失败会给出明确中文错误，但本地夹具的 `blob:` 视频同源，不会触发污染；该分支只有代码路径与错误文案，未在真实跨域污染视频上运行验证。
- **暂停 / 切后台 / 播放被拦截 / 中途移除 / X 自行 loop 分支未逐项做 E2E**：代码中有对应的暂停自动恢复与超时、`visibilitychange` 暂停/恢复、`wrap` 检测、移除检测和中文错误；E2E 覆盖的是「开始前已暂停但可播放」「正常播放」「无法加载」三种场景，其余分支未单独构造浏览器级夹具。
- **真实 `.m3u8` HLS 截帧未做 E2E**：没有本地 HLS 夹具；路由单测确认 m3u8 会走截帧路径，但浏览器内 HLS 渲染/录制效果未实测。若 X 的视频在浏览器里能正常播放，截帧路径理论上即可录制；若无法播放会显示中文错误。
- **超过 15 秒的截帧路径未做 E2E**：截帧 E2E 夹具为 3 秒；15 秒上限与 225 帧逻辑由共享 `timeline.js` 与 `capture-core.js` 单测覆盖，16 秒直链转码有 E2E 覆盖。
- **Microsoft Edge 未实际启动验证**：实现只使用标准 Chromium MV3 / Canvas 2D / WebCodecs API，理论上桌面 Edge 同源可用，但本次真实浏览器证据只来自 Playwright Chromium 159（Chrome for Testing）；Edge、macOS/Linux 均未运行验证。
- **`blob:` 多候选歧义场景**（旧 Resource Timing 回退，仅纯函数保留）未做真实 E2E；直接 `video.twimg.com` MP4 不受此限制。真实 X blob 截帧路径完全不读取资源时间线，故无候选歧义。
- **H.264 之外的编码**：直链路径实测夹具为 H.264 Main（3 秒）与 Constrained Baseline（16 秒）；高规格 H.264 或其他编码（AV1/HEVC 等）依赖 WebCodecs 支持，未逐项测试；不支持的编码会显示中文错误并保留原 MP4 兜底。截帧路径不依赖 WebCodecs，只依赖 `<video>` 能在浏览器里播放并渲染。
- **竖屏/超长/高码率/超大文件未做真实 E2E**：竖屏偶数高、不同宽高比只由单测覆盖；E2E 为 16:9 夹具。直链路径会把源 MP4 完整下载进内存；截帧路径实时录制期间最多保留 6 个 RGBA 采样帧 + 最多 225 个索引帧（480×854 时约 90 MB 索引数据），特别大或高码率视频未做压力测试。
- **自动下载被用户浏览器策略拦截的情况未单独模拟**：两条路径都验证了默认设置下自动下载成功；若浏览器策略或「下载前询问保存位置」影响自动下载，直链转换页可点「再存一份」重试；截帧路径没有独立页面，需要再点一次「存 GIF」。
- **真实桌面窗口管理器的“聚焦已有窗口”视觉行为未观察**：无头环境中验证了「不新建页面 + 已有窗口保持 + 返回 focused 提示 + 聚焦已有窗口的 toast」；无法观察 Windows 任务栏是否真的把窗口置前。若极端情况下 `chrome.windows.update` 失败，代码会退回新建窗口，不会静默卡住。
- **无 WebCodecs 的旧版浏览器**：直链路径会显示「当前浏览器不支持 WebCodecs 视频解码…」并要求下载原 MP4（未在旧浏览器实际运行验证）；截帧路径不依赖 WebCodecs，但两条路径都只支持较新的桌面 Chrome / Edge。
- **Pillow 校验依赖外部 Python**：`scripts/verify-gif.py` 需要带 Pillow 的 Python（可用 `E2E_PYTHON` 指定解释器；默认尝试 PATH 中的 `python` / `python3`）。若找不到 Pillow，E2E 会跳过 Pillow 并仍用浏览器 `<img>`/下载事件与 Node 块解析校验；本次两条 GIF 都实际运行了 Pillow 校验。

---

## 已知限制与合规提醒

- **仅桌面 Chrome / Edge**：不做手机端、不提供 Firefox/Safari 版本；直链路径依赖 WebCodecs `VideoDecoder` 与 Canvas 2D，截帧路径依赖 Canvas 2D 与 `requestAnimationFrame`。
- **X 改 DOM 时需要维护选择器**：按钮优先挂到 `[data-testid="videoPlayer"]`，其次 `videoComponent`、`tweetPhoto`，再退回单视频祖先；若 X 改了这些 `data-testid` 或页面结构，更新 `src/content/index.js` 并重新构建/测试。
- **截帧路径的耗时与前台要求**：截帧是实时回放采样，耗时约 `min(视频时长, 15 秒)`，期间请保持 X 标签页在前台；切到后台会暂停视频并在切回后继续（录制变慢但不会丢帧）。录制时视频会静音并从头播放，结束后恢复原状态。截帧路径没有转换窗口、预览或「再存一份」按钮，也没有原 MP4 下载；成功后会直接自动下载并显示结果 toast。
- **截帧只录前 15 秒**：与直链路径一致；超过 15 秒的视频截帧路径只取前 15 秒，并在成功 toast 中提示。
- **GIF 是 256 色、无抖动**：调色板取自开头最多 6 个输出帧，画面色彩极丰富、渐变多或后半段突然换场景时，可能出现色带/偏色；GIF 体积通常明显大于源 MP4（本次直链示例 GIF 636,966 bytes vs 源 MP4 340,447 bytes；截帧示例 647,005 bytes）。
- **480px 宽、15fps、最长 15 秒是固定默认值**：不提供设置页；源视频比 480 窄时会放大到 480 宽；超过 15 秒只转前 15 秒。
- **Canvas 被污染时无法截帧**：如果页面视频本身污染 Canvas（跨域保护），会显示明确中文错误；此时无法用截帧路径，也不会静默生成坏 GIF。
- **仅 `video.twimg.com` 直链可走转换窗口**：若 X 更换视频 CDN 域名，需要显式更新权限与校验，不会静默放宽；新域名视频若通过 blob/流媒体渲染，仍可走截帧路径。
- **直链路径先完整下载再转换**：源 MP4 会先进入内存作为兜底；长视频/高码率文件消耗内存与下载时间，但 15 秒后的帧不会被送进解码器。
- **版权与平台条款**：请尊重创作者版权与 X 服务条款，仅保存你有权保存的内容，勿批量搬运、绕过访问限制或公开再分发。本扩展不内置任何第三方版权素材；扩展图标、X 测试夹具页面、合成 H.264 测试视频、示例 GIF 都由本项目本地生成或合成。

---

## 架构与目录说明

### 运行链路

```text
X / Twitter 页面 (content.js)
  ├─ MutationObserver + 防抖扫描 + 滚动/定时兜底
  ├─ 为每个仅含 1 个 <video> 的媒体容器挂 Shadow DOM overlay「存 GIF」
  ├─ chooseSaveRoute(video)
  │    ├─ currentSrc / src / <source> 直接是合法 video.twimg.com MP4
  │    │     └─ chrome.runtime.sendMessage({type:'XGS_OPEN_CONVERTER', url})
  │    │              │
  │    │              ▼
  │    │        Service Worker (background.js)
  │    │          ├─ 校验 sender.id 与 URL；inFlight 防并发
  │    │          ├─ chrome.runtime.getContexts 找同 URL 的 converter.html → 聚焦已有窗口
  │    │          └─ 否则 chrome.windows.create({type:'popup', width:620, height:900, url: converter.html?url=...})
  │    │                   │
  │    │                   ▼
  │    │             转换页 (converter.html + converter.js)
  │    │               ├─ URL 非法 → 中文「链接无效」，0 请求
  │    │               ├─ fetch(credentials:'omit', redirect:'error', referrerPolicy:'no-referrer')
  │    │               │    └─ 源到手立即启用「下载原 MP4」（Blob URL 兜底）
  │    │               ├─ mp4box.js 解复用视频轨 + WebCodecs VideoDecoder 解码
  │    │               ├─ Canvas 480px/偶数高 → 开头 6 帧采样 → gifenc.quantize 全局调色板
  │    │               ├─ gifenc.applyPalette 每帧 → GIFEncoder（loop=0、7/6cs、全局色表）
  │    │               └─ Blob URL → <a download> 自动下载；预览/再存一份/下载原 MP4
  │    │
  │    └─ 否则（blob:、m3u8、其他/缺失源）
  │          └─ capture-gif.js（仍在 content.js 内、不开窗口）
  │               ├─ 未就绪则静音 play() 辅助加载并等待；校验 <video> 尺寸/时长
  │               ├─ 保存原播放状态 → 暂停/静音/loop=false/playbackRate=1/seek(0)
  │               ├─ 捕获 t=0 帧 → play() → rAF 按 currentTime 采样 15fps 槽位（≤15s）
  │               ├─ ctx.drawImage(video) + getImageData（污染则中文报错）
  │               ├─ 前 ≤6 帧建全局调色板；之后立即量化并只存索引帧
  │               ├─ capture-core.js 补齐缺失槽位 → encodeIndexedGif（GIF89a/loop=0/7-6cs）
  │               ├─ finally 恢复暂停/静音/循环/播放位置
  │               └─ Blob URL → <a download> 自动下载（零 downloads 权限）+ toast 结果/错误
  └─ 页面内 toast（role=status / aria-live=polite，成功/错误/录制提示）
```

### 目录结构

```text
x-gif-saver/
├─ extension/                     # 可直接加载的成品（构建产物，已随项目交付，不手改）
│  ├─ manifest.json               # MV3 1.0.1；仅 host_permissions video.twimg.com
│  ├─ background.js               # Service Worker：消息路由 + 窗口去重/打开
│  ├─ content.js                  # X 页面按钮注入、路由分流、截帧转 GIF、下载、toast（含 gifenc，约 79 KB）
│  ├─ converter.html / converter.css / converter.js   # 转换页 UI + 本地 MP4→GIF 全链路（约 463 KB）
│  ├─ popup.html / popup.css / popup.js               # 工具栏说明弹层
│  └─ icons/icon{16,32,48,128}.png
├─ src/
│  ├─ shared/url.js               # 三端共用：严格解析 https://video.twimg.com/*.mp4
│  ├─ background/index.js         # SW 入口；helpers.js 为可单测的 URL 拼接/上下文匹配
│  ├─ content/index.js            # 内容脚本入口（扫描/overlay/toast/点击/分流/截帧流程/下载）
│  ├─ content/source-resolver.js  # 可单测：直接源解析、blob: resource 旧启发式、chooseSaveRoute 路由
│  ├─ content/capture-gif.js      # 页面内实时截帧引擎：准备/seek/静音回放/rAF 采样/Canvas/恢复状态
│  ├─ content/capture-core.js     # 可单测：截帧结果定性/补齐缺失槽/调色板/编码为 GIF89a
│  ├─ converter/index.js          # 转换页 UI 控制器：fetch、进度、预览、下载、错误/兜底
│  ├─ converter/core/
│  │   ├─ timeline.js             # 默认值、输出尺寸、15s 截取规划、7/6cs 延迟表
│  │   ├─ mp4-demux.js            # mp4box.js 解复用 + avcC 提取（浏览器/Node 均可用）
│  │   ├─ transcoder.js           # WebCodecs 解码选帧、Canvas 渲染、调色板/编码编排
│  │   ├─ palette.js              # 多帧采样生成全局调色板（纯 JS，可单测）
│  │   ├─ gif-builder.js          # GIFEncoder 封装：全局色表、loop、逐帧延迟/码长
│  │   ├─ gifenc.js               # gifenc ESM/CJS 命名空间兼容层（Node/浏览器共用）
│  │   ├─ format.js / errors.js   # 体积/时间戳/文件名、TranscodeError 与中文消息
│  ├─ popup/index.js              # 读取 manifest.version 显示版本
│  ├─ static/                     # manifest、HTML、CSS 源文件（构建时复制到 extension/）
│  └─ assets/icons/               # 生成的 PNG 图标源
├─ scripts/
│  ├─ build.mjs                   # esbuild 打包 + 复制静态/图标到 extension/ + 清单输出
│  ├─ generate-icons.py           # Pillow 生成 16/32/48/128 图标（1024px 母版 Lanczos 缩放）
│  └─ verify-gif.py               # Pillow 独立校验 GIF（帧数、动画、循环、不同画面、时长）
├─ tests/
│  ├─ unit/*.test.mjs             # 9 个文件共 43 项 Node 单元测试
│  ├─ e2e/run-e2e.mjs             # 真实 Chromium 加载扩展的 13 步 E2E 脚本
│  ├─ e2e/fixtures/x-*.html       # 原创 X 风格本地夹具（home 含动态引用 / multi / blob / no-source）
│  ├─ fixtures/original-3s.mp4    # ffmpeg testsrc2 640×360 30fps 3s H.264 原创合成（340,447 bytes）
│  ├─ fixtures/long-16s.mp4       # ffmpeg testsrc2 320×180 10fps 16s H.264 原创合成（181,146 bytes）
│  ├─ helpers/gif-parse.mjs       # 无依赖 GIF 块解析器（结构/帧数/延迟/循环/色表）
│  └─ evidence/                   # 测试输出摘要、报告、示例 GIF、Playwright 截图
├─ package.json / package-lock.json
├─ README.md / AGENTS.md / .gitignore
```

### 构建与依赖说明

- `npm run build` 会清空并重建 `extension/`：把 `src/static/`、`src/assets/icons/` 复制进去，再用 esbuild 把四个入口打成 IIFE（target `chrome116`，不压缩以便审阅）：
  - `content` ← `src/content/index.js`（含截帧引擎、`gifenc` 量化/编码与 `capture-core`，约 79 KB）
  - `background` ← `src/background/index.js`
  - `converter` ← `src/converter/index.js`（内含 `mp4box.js` 与 `gifenc` 的本地打包代码，约 463 KB）
  - `popup` ← `src/popup/index.js`
- `npm run icons` 用 Python + Pillow 重新生成 `src/assets/icons/icon{16,32,48,128}.png`（读取 PATH 中的 `python`，或手动运行 `scripts/generate-icons.py`）；图标已经生成并随构建产物交付，普通使用无需运行。
- 测试夹具由本机 ffmpeg 合成，命令记录如下（`testsrc2` 为 ffmpeg 自带测试图，不含第三方版权素材）：

```powershell
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=size=640x360:rate=30:duration=3" -an -c:v libx264 -profile:v main -pix_fmt yuv420p -g 30 -keyint_min 30 -sc_threshold 0 -crf 22 -preset medium -movflags +faststart tests/fixtures/original-3s.mp4
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=size=320x180:rate=10:duration=16" -an -c:v libx264 -profile:v baseline -pix_fmt yuv420p -g 20 -crf 32 -preset veryfast -movflags +faststart tests/fixtures/long-16s.mp4
```

- 损坏样本 `corrupt.mp4` 不是文件，而是 E2E 脚本里内联的 79 字节纯文本，由 `video.twimg.com` 拦截路由返回，用于验证直链转码失败兜底。
- `x-blob.html` 夹具用页面 `fetch` 把同一原创合成 MP4 变成 `blob:` URL，设置 `preload="none"`、暂停在 0.4 秒并清空 Resource Timing，以覆盖真实 X 的 blob 截帧路径；它不包含真实 X 页面或版权素材。
- 第三方组件与许可证：`mp4box.js` 2.6.0（BSD-3-Clause）、`gifenc` 1.0.3（MIT）打包进扩展；开发期使用 `esbuild` 0.28.2（MIT）、`playwright-core` 1.66.0（Apache-2.0）。`node_modules/` 仅用于开发/测试，不属于交付物。

---

## 常见问题

**按钮没有出现？**
确认扩展已加载且 X 标签页是在加载后刷新过的；打开的是 `https://x.com/...` 或 `https://twitter.com/...` 页面且推文里确有 `<video>`。如果真实 X 改版导致选择器失效，按上文「已知限制」更新 `src/content/index.js` 后 `npm run build` 并刷新扩展。

**点了「存 GIF」为什么不是打开转换窗口，而是按钮显示「录制中」？**
说明这条视频的源是 `blob:`（真实 X 目前常见的 MSE/HLS）或不是直接的 `video.twimg.com` MP4。扩展会在当前页面内实时截帧转 GIF，通常约等 视频时长（最长 15 秒）后自动下载；请保持 X 标签页在前台，录制期间不要关闭或切走页面。这是正常路径，不会打开新窗口，也没有原 MP4 可下载。

**截帧失败提示没有画面 / 无法播放？**
先点一下视频让它播放、画面出现后再点「存 GIF」；若仍提示视频源无法播放或已失效，刷新 X 页面后重试。如果提示 canvas 被污染，说明该视频受跨域保护无法读取画面，无法截帧转 GIF。

**自动下载没看到文件？**
先看浏览器下载栏或默认下载目录；如果用户设置里开启了「下载前询问保存位置」，浏览器会按你的设置弹窗询问。直链转换页还可以点「再存一份」手动触发；截帧路径可再次点击「存 GIF」重新录制下载。

**转换失败后还能拿到视频吗？**
直链路径能：只要源视频已下载成功，「下载原 MP4」按钮就一直可用，完整原文件会照常保存；失败原因会以中文显示在红色提示框里。截帧路径拿不到原 MP4，失败只显示中文错误并恢复按钮，不会生成坏 GIF。

**可以加 720px / 30fps / 设置页吗？**
当前 MVP 没有设置页，两条路径固定为 480px / 15fps / 最长 15 秒 / 256 色 / 无限循环。参数集中在 `src/converter/core/timeline.js#GIF_DEFAULTS`，后续扩展设置需同时更新 manifest、popup、转换/截帧逻辑、测试与文档。

---

## 版本

- **v1.0.1（2026-12-18）**：针对真实 X 页面 `blob:`/HLS 视频补「内容脚本实时截帧转 GIF」兜底路径。内容脚本按直链 MP4 与非直链分流（`chooseSaveRoute`）；新增 `capture-gif.js`（静音回放、`requestAnimationFrame` 按 15fps 采样、Canvas `drawImage` + `getImageData`、视频状态恢复、中文错误与进度 toast、Blob URL 下载）与 `capture-core.js`（缺失槽补齐、共享调色板与 GIF89a 编码）；不依赖 Resource Timing、无新增权限；升级 popup/README/AGENTS；单元测试扩至 9 文件 43 项，E2E 13 步（blob 步骤改为真实截帧下载 + Pillow 校验，新增 `capture-output.gif` 与截帧截图证据）。
- **v1.0.0（2026-12-17）**：首个 MVP。包含 X 内容脚本按钮注入（含引用推文/多视频/SPA）、Service Worker 窗口去重、本地 MP4→GIF 转换页、自动下载与预览、原 MP4 兜底、工具栏 popup、中文 README/AGENTS、38 项单元测试与 13 步真实 Chromium E2E 证据。
