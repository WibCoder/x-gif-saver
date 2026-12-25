# 贡献指南

## 提交信息约定（Conventional Commits 轻量约定）

本仓库采用 [Conventional Commits](https://www.conventionalcommits.org/) 风格的前缀格式，让提交历史与版本变更一目了然：

```text
<type>(可选 scope): <简短描述>
```

常用前缀：

- `feat`：新增功能或用户可见行为变化（如 `feat: 支持页面内实时截帧保存 GIF`）
- `fix`：修复缺陷（如 `fix: 修复 overlay 按钮被 video 遮挡`）
- `ci`：CI 配置、工作流或构建发布流水线改动（如 `ci: 添加 Windows 单测与 E2E 工作流`）
- `docs`：文档、README、注释或许可声明说明改动（如 `docs: 补充第三方许可声明`）
- `chore`：杂务、依赖升级、配置或仓库维护（不直接改业务逻辑）
- `test`：新增或调整测试用例与测试辅助代码
- `refactor`：不改变外部行为的代码重构
- `perf`：性能优化
- `style`：代码格式调整（不影响逻辑）

约定说明：

- 这是一条**轻量约定**：请提交者自觉遵守，仓库**不通过 CI 强制校验或拦截提交信息**，直接推 `main` 的临时修复也不必为过 lint 改写历史。
- 提交描述中英文均可，项目文档与用户可见文案统一使用中文（见 `AGENTS.md`）。

## 本地开发与验证

- 环境要求：Node.js 24 与 npm。直接加载 `extension/` 使用扩展无需安装依赖；开发与测试需先运行 `npm ci`（或 `npm install`）。
- `extension/` 是入库的构建产物，不要手工编辑；修改 `src/` 后由 `npm run build` 重建（`npm test` 与 `npm run test:e2e` 的 `pretest` 钩子会自动构建）。
- 常用检查：
  - `npm test`：单元测试（`node --test`，9 个测试文件、43 项用例）。
  - `npm run test:e2e`：Playwright 驱动真实 Chromium 加载扩展跑 13 步本地夹具测试，全程拦截网络、无需登录 X。默认在 `%LOCALAPPDATA%\ms-playwright\chromium-*` 查找 Chromium，也可用环境变量 `E2E_CHROME_PATH` 指定 Chrome/Chromium 可执行文件；Python 可用 `E2E_PYTHON` 指定（无 Pillow 时自动跳过 Pillow 独立校验）。
- 提交前请确保 `npm test` 与 `npm run test:e2e` 通过；E2E 会刷新 `tests/evidence/` 下的截图与报告，只提交与本次改动相关的必要更新。
- 请勿引入不必要的权限（如 `<all_urls>`、`downloads`）或远程脚本/资源，具体边界见 `AGENTS.md`。
