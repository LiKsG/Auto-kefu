# tests/ — 自测脚本

从仓库根目录运行（默认读 `.env`，部分测试要本地起服务）：

```bash
node tests/test-gap-module.mjs
node tests/test-gaps.mjs
node tests/test-workbench-gaps.mjs
node tests/test-kb-api.mjs
node tests/workbench-selftest.mjs
```

这些是从原 `tools/test-*.mjs` 选来的回归测试，路径已按新目录结构调整（`site/` → `web/`）。
多数测试要本地服务或 `.env`，先看各文件头部的用法。
