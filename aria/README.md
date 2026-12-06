# Aria 本地音乐播放器 (iOS Safari PWA)

零依赖，纯原生 ES 模块。

## 运行
    python3 serve.py          # http://localhost:5173
手机使用：电脑与手机同一局域网，Safari 访问需 HTTPS（Service Worker 与 PWA 要求），
可用 Cloudflare Tunnel / ngrok / 自签证书；打开后 分享 -> 添加到主屏幕。

## AI 搜歌代理 (可选)
    export ANTHROPIC_API_KEY=... JAMENDO_CLIENT_ID=... ALLOWED_ORIGINS=https://你的前端域名
    node proxy/dev-server.mjs          # 本地
    cd proxy && npx wrangler deploy    # 部署到 Cloudflare Workers
然后在 App 的 设置 中填写代理地址。仅导入 CC 等开放许可来源；直链需勾选版权确认。

## 测试
    node tests/unit.mjs && node proxy/test.mjs
    python3 tests/make_fixtures.py && python3 tests/e2e.py
