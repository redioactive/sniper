# 符文狙击

这是一个面向比特币 Ordinals / Runes 的前端狙击工具，界面已完整中文化，并保留零服务费配置。项目使用 React、TypeScript、Vite 和本地 Node.js 代理服务构建。

## 功能概览

- 支持输入铭文 ID 或符文 UTXO，格式为 `txid:vout`。
- 自动读取内存池交易、输出状态、符文或铭文基础信息。
- 支持连接 Xverse、Unisat、Magic Eden 和 Oyl 钱包。
- 支持狙击单个目标或在原始交易中批量扫货。
- 支持优化狙击交易费率。
- 支持串联 `UNCOMMON*GOODS` 铸造。
- 当前版本服务费固定为 `0`，只计算链上网络费。

## 技术栈

- React 19
- TypeScript
- Vite
- Ant Design
- Express 代理服务
- `@scure/btc-signer` 比特币交易构建与 PSBT 处理

## 目录结构

```text
.
├── public/              # 静态资源
├── server/              # 本地 API 代理服务
├── src/
│   ├── assets/          # 前端图片资源
│   ├── components/      # 页面组件
│   ├── services/        # API、钱包、交易服务
│   ├── types/           # TypeScript 类型定义
│   ├── config.ts        # API、网络、服务费等配置
│   └── main.tsx         # 前端入口
├── package.json
└── vite.config.ts
```

## 环境要求

- Node.js 18 或更高版本
- npm
- 支持比特币主网的钱包插件，例如 Xverse、Unisat、Magic Eden 或 Oyl

## 安装依赖

首次运行项目时，需要分别安装前端和代理服务依赖：

```powershell
git clone https://github.com/redioactive/sniper.git
cd sniper
npm install

cd server
npm install
```

## 本地启动

项目需要同时启动后端代理和前端开发服务。

先启动后端代理：

```powershell
cd sniper
npm run serve
```

再打开一个新的 PowerShell 窗口启动前端：

```powershell
cd sniper
npm run dev
```

启动后访问：

```text
http://localhost:5173/
```

停止服务时，在两个终端窗口中分别按 `Ctrl + C`。

## 常用命令

```powershell
npm run dev      # 启动前端开发服务
npm run serve    # 启动本地 API 代理服务
npm run build    # 类型检查并构建生产包
npm run lint     # 运行 ESLint 检查
npm run preview  # 预览生产构建
```

## 服务费说明

当前构建已禁用服务费：

```ts
SERVICE_FEE_SATS: 0
SERVICE_FEE_PERCENT: 0
```

页面汇总中显示的总成本由目标价格、网络费、隔离交易费和可选铸造费组成，不额外收取平台服务费。

## 注意事项

- 本项目面向比特币主网，请在签名前仔细检查钱包弹窗中的交易内容。
- 网络费率、UTXO 状态和内存池交易可能快速变化，提交交易前请确认成本估算。
- 不建议狙击 Alkanes，页面中也保留了相关风险提示。
- 本地代理用于绕过浏览器 CORS 限制，并转发 mempool、ord、Magic Eden 等外部接口。

## 构建

```powershell
npm run build
```

构建产物会输出到 `dist/` 目录。
