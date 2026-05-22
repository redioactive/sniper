import React from 'react';
import {
  AimOutlined,
  CloudServerOutlined,
  HistoryOutlined,
  LinkOutlined,
  RocketOutlined,
  ToolOutlined,
} from '@ant-design/icons';

const tools = [
  {
    href: '/mempool',
    title: '批量 RBF：加速待确认铸造',
    description: '一次性扫描并加速钱包中所有待确认的 Rune Blaster 铸造批次。',
    icon: <RocketOutlined />,
  },
  {
    href: '/history',
    title: '铸造历史',
    description: '查看完整铸造历史、费用汇总，并下载 CSV。',
    icon: <HistoryOutlined />,
  },
  {
    href: 'https://tx.dev',
    title: 'TX Manager',
    description: '加速或取消待确认交易、销毁铭文/符文、管理 UTXO 等高级工具。',
    icon: <ToolOutlined />,
    external: true,
  },
  {
    href: 'https://magicpool.space',
    title: 'MagicPool',
    description: '查看内存池实时洞察，配合狙击功能发现可操作机会。',
    icon: <CloudServerOutlined />,
    external: true,
  },
  {
    href: '/',
    title: '狙击',
    description: '从内存池中狙击符文和铭文，当前版本零服务费。',
    icon: <AimOutlined />,
  },
];

const ToolsPage: React.FC = () => (
  <section className="page-stack">
    <header className="page-heading">
      <h1>工具</h1>
      <p>常用的待确认交易处理、铸造历史和内存池辅助入口都在这里。</p>
    </header>

    <div className="tools-notice">
      加速、取消和销毁类高级工具已迁移到{' '}
      <a href="https://tx.dev" target="_blank" rel="noreferrer">
        tx.dev
      </a>
      。
    </div>

    <div className="tools-grid">
      {tools.map((tool) => (
        <a
          className="tool-card"
          href={tool.href}
          key={tool.title}
          target={tool.external ? '_blank' : undefined}
          rel={tool.external ? 'noreferrer' : undefined}
        >
          <span className="tool-icon">{tool.icon}</span>
          <span>
            <strong>
              {tool.title} {tool.external ? <LinkOutlined /> : null}
            </strong>
            <small>{tool.description}</small>
          </span>
        </a>
      ))}
    </div>
  </section>
);

export default ToolsPage;
