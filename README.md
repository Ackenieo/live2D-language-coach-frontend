# TalkTic Live2D Language Coach Frontend

TalkTic 前端是一个基于 Live2D 的英语口语练习界面。用户登录后可以进入实时对话，与 Live2D 角色进行语音互动；页面会同步展示实时字幕、语法纠错、发音评分、会话总结、历史记录、排行榜和个人资料管理。

本仓库只包含前端代码，默认通过 Vite dev server 将 `/api` 和 `/ws` 代理到后端服务。

## 技术栈

- React 19
- TypeScript 5
- Vite 6
- React Router 7
- PixiJS 6
- pixi-live2d-display
- Live2D Cubism Core
- WebSocket
- Web Audio API
- MediaDevices / getUserMedia
- lucide-react

## 运行方式

安装依赖：

```bash
npm install
```

启动开发服务：

```bash
npm run dev
```

默认访问地址：

```text
http://127.0.0.1:5173
```

构建生产包：

```bash
npm run build
```

## 后端连接约定

开发环境下，`vite.config.ts` 会把请求代理到本地后端：

- `/api` -> `http://localhost:8520`
- `/ws` -> `http://localhost:8520`

实时对话主要使用：

- `POST /api/auth/sms/send`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `GET /api/chat/history`
- `GET /api/chat/report/:sessionId`
- `GET /api/leaderboard`
- `GET /api/user/profile`
- `PUT /api/user/profile`
- `PUT /api/user/phone`
- `POST /api/user/avatar`
- `WS /ws/bailian?token=...`

详细协议见 `doc/api/api-reference.md`。

## 主要目录

```text
src/
  App.tsx                         路由、登录态和页面跳转
  components/TopNav.tsx           顶部导航
  lib/                            API、认证、会话、排行榜/个人资料请求
  modules/auth/                   登录页
  modules/chat/                   实时字幕面板
  modules/live2d/                 Live2D 舞台、模型加载、表情控制
  modules/media/                  WebSocket、麦克风、视觉截图、语音播放和口型驱动
  pages/                          欢迎页、通话页、总结页、历史页、排行榜、个人资料页
  types/                          业务数据类型
public/
  live2D/                         Live2D 模型资源
  live2dcubismcore.min.js         Live2D Cubism Core
```

## 本项目实现的业务内容

### 登录与会话保护

前端实现了短信验证码登录、accessToken/refreshToken 本地保存、登录态恢复和受保护路由。未登录用户访问实时对话、历史记录、排行榜、个人资料或总结页时会被重定向到登录页；接口返回认证失败时会清理本地登录态并回到登录流程。

### 实时 Live2D 口语对话

`CallPage` 负责实时对话主流程：

- 点击 `START` 或欢迎页 `Start To Talk` 后主动建立 WebSocket 连接。
- 连接打开后发送角色配置和 `start` 消息。
- 通过麦克风采集用户音频，并以二进制数据推送给后端。
- 接收后端返回的 AI 音频片段并排队播放。
- 接收用户字幕、AI 流式字幕、AI 完整字幕、语法纠错、发音评分和会话结束报告。
- 点击 `STOP` 时发送 `finish`，停止麦克风、视觉采集和语音播放，并主动清理 WebSocket。
- 对 STOP 后快速重新 START、后端提前返回 `session_end` 等边界情况做了 WebSocket 实例隔离，避免旧连接回调影响新连接。

### 实时字幕与反馈展示

`ChatPanel` 展示完整对话过程，包括：

- 用户语音识别结果
- AI 流式回复字幕
- AI 完整回复
- 语法纠错
- 发音评分
- 系统状态提示

这部分把后端 WebSocket 消息整理成稳定的前端消息结构，避免流式字幕重复创建气泡或覆盖错误内容。

### TTS 播放与 Live2D 口型同步

`speechLink.ts` 将后端返回的 PCM 音频片段接入 Web Audio：

- 将 Int16 PCM 转成 Float32 音频数据。
- 用 Web Audio API 连续排程播放多个音频片段。
- 支持打断上一段 AI 语音，避免旧回复和新回复重叠。
- 从音频能量和字幕文本生成口型帧。
- 将口型帧映射到 Live2D 参数，例如 `ParamMouthOpenY`、`ParamJawOpen`、`ParamMouthForm` 等。

这使得角色在 AI 说话时能跟随音频做嘴型变化。

### 视觉模式

`useVisionCapture.ts` 负责浏览器摄像头截图采集：

- 用户进入通话后默认尝试开启视觉模式。
- 前端按相似度阈值过滤连续画面，减少重复截图。
- 开启时通过 WebSocket 发送 `screenshot` 消息。
- 关闭或结束通话时释放摄像头资源。

### 会话总结

会话结束后，前端会跳转到总结页：

- 展示综合评分、准确度、流利度、完整度。
- 展示通话时长和对话轮次。
- 展示后端生成的改进建议。
- 支持重新开始一轮新对话。
- 在没有即时总结数据时，会通过 `sessionId` 拉取最终报告。

### 历史记录、排行榜和个人资料

前端补齐了学习产品所需的外围业务页面：

- 历史记录页：展示已结束会话、时间、时长、消息数和评分，并可进入单次总结。
- 排行榜页：展示用户排名、平均评分、会话次数和当前用户排名。
- 个人资料页：支持查看资料、修改昵称、更换手机号、上传头像和退出登录。

### 页面体验与交互

前端实现了欢迎页、顶部导航、实时通话舞台、按钮状态、连接状态、响应式布局和中文总结页文案。通话区保留了清晰的状态显示，例如 `CONNECTED`、`ERROR`、`START`、`STOP`，让实时连接状态更容易被用户判断。

## 致谢与代码引用说明

本项目的 Live2D 模型加载、舞台渲染与基础参数控制逻辑参考并引用了 [entropy622/LLM_Live2D](https://github.com/entropy622/LLM_Live2D)，在此基础上扩展了口语练习业务链路。

## 备注

- 本仓库不应提交 `.env`、`.claude/`、`dist/`、`node_modules/`、`*.tsbuildinfo` 等本地或构建产物。
- Live2D 模型资源和 Cubism Core 需要遵守其各自的授权条款。
