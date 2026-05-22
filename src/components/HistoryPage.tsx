import React, { useCallback, useEffect, useState } from 'react';
import { message } from 'antd';
import { DownloadOutlined, XOutlined } from '@ant-design/icons';
import { CONFIG } from '../config';
import { loadMintHistory, mintHistoryToCsv, type MintHistoryGroup, type MintHistoryItem, type MintHistorySummary } from '../services/mintHistory';
import type { WalletRuntime } from '../types';

interface HistoryPageProps {
  wallet: WalletRuntime | null;
}

const emptySummary: MintHistorySummary = {
  totalMints: 0,
  networkFees: 0n,
  serviceFees: 0n,
  totalCost: 0n,
};

const formatBtc = (sats: bigint) => `${(Number(sats) / 100_000_000).toFixed(8)} BTC`;

const HistoryPage: React.FC<HistoryPageProps> = ({ wallet }) => {
  const [items, setItems] = useState<MintHistoryItem[]>([]);
  const [groups, setGroups] = useState<MintHistoryGroup[]>([]);
  const [summary, setSummary] = useState<MintHistorySummary>(emptySummary);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!wallet) return;
    setLoading(true);
    setError('');
    try {
      const data = await loadMintHistory(wallet);
      setItems(data.items);
      setGroups(data.groups);
      setSummary(data.summary);
    } catch (err) {
      const messageText = err instanceof Error ? err.message : '加载铸造历史失败。';
      setError(messageText);
      message.error(messageText);
    } finally {
      setLoading(false);
    }
  }, [wallet]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch(() => undefined);
  }, [load]);

  const downloadCsv = () => {
    const blob = new Blob([mintHistoryToCsv(items)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rune_mints_history.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const share = () => {
    const text = encodeURIComponent(
      `我的符文铸造旅程\n\n铸造：${CONFIG.NUMBER_FORMATTER.format(summary.totalMints)} 次\n花费：${formatBtc(summary.totalCost)}\n\nhttps://runeblaster.io/history`
    );
    window.open(`https://twitter.com/intent/tweet?text=${text}`, '_blank');
  };

  if (!wallet) {
    return (
      <section className="page-card center-card">
        <h1>铸造历史</h1>
        <p>请先连接钱包，连接后会自动读取你的 Rune Blaster 铸造历史。</p>
      </section>
    );
  }

  return (
    <section className="page-stack">
      <header className="page-heading split-heading">
        <div>
          <h1>你的铸造历史</h1>
          <p>按符文汇总历史铸造次数、网络费和服务费，并支持导出 CSV。</p>
        </div>
        <button className="secondary-button" type="button" onClick={() => load()} disabled={loading}>
          重新加载
        </button>
      </header>

      <article className="page-card">
        {error ? <mark className="input-error">{error}</mark> : null}
        {loading ? (
          <div className="loading-panel">
            <span className="spinner" />
            正在读取链上历史...
          </div>
        ) : null}

        <table className="summary-table history-summary">
          <tbody>
            <tr>
              <th className="green">铸造次数</th>
              <td>
                <strong className="green">{CONFIG.NUMBER_FORMATTER.format(summary.totalMints)}</strong>
              </td>
            </tr>
            <tr>
              <th>网络费</th>
              <td>{formatBtc(summary.networkFees)}</td>
            </tr>
            <tr>
              <th>服务费</th>
              <td>{formatBtc(summary.serviceFees)}</td>
            </tr>
            <tr>
              <th className="orange">总计</th>
              <td>
                <strong className="orange">{formatBtc(summary.totalCost)}</strong>
              </td>
            </tr>
          </tbody>
        </table>

        <div className="action-row">
          <button className="secondary-button" type="button" onClick={share} disabled={!items.length}>
            <XOutlined /> 分享到 X
          </button>
          <button className="secondary-button" type="button" onClick={downloadCsv} disabled={!items.length}>
            <DownloadOutlined /> 下载 CSV
          </button>
        </div>
      </article>

      {!loading && !groups.length ? <p className="empty-state">没有找到铸造历史。</p> : null}

      <div className="history-list">
        {groups.map((group) => (
          <article className="history-card" key={group.mintId}>
            <div>
              <h3>
                {group.runeName ? (
                  <a href={`${CONFIG.MAGIC_EDEN_RUNE_URL}/${group.runeName}`} target="_blank" rel="noreferrer">
                    {group.displayName}
                  </a>
                ) : (
                  group.displayName
                )}
              </h3>
              <small>{new Date(group.lastDate * 1000).toLocaleDateString('zh-CN')}</small>
            </div>
            <p>
              <span className="green">{CONFIG.NUMBER_FORMATTER.format(group.mints)} 次铸造</span>
              <span> · </span>
              <span className="orange">{formatBtc(group.totalFees)}</span>
            </p>
          </article>
        ))}
      </div>
    </section>
  );
};

export default HistoryPage;
