import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { message } from 'antd';
import { ThunderboltOutlined, WarningOutlined } from '@ant-design/icons';
import { CONFIG } from '../config';
import { api } from '../services/api';
import { calculateRbfCost, executeBulkRbf, scanPendingMints, type PendingMint } from '../services/pendingRbf';
import type { ExchangeRates, FeeRate, UTXO, WalletRuntime } from '../types';

interface PendingPageProps {
  wallet: WalletRuntime | null;
}

const formatSats = (value: bigint | number) => `${CONFIG.NUMBER_FORMATTER.format(Number(value))} 聪`;

const formatUsd = (value: bigint | number, rates: ExchangeRates | null) =>
  rates ? CONFIG.CURRENCY_FORMATTER.format((Number(value) / 100_000_000) * rates.USD) : '';

const short = (value: string) => `${value.slice(0, 8)}...${value.slice(-6)}`;

const PendingPage: React.FC<PendingPageProps> = ({ wallet }) => {
  const [items, setItems] = useState<PendingMint[]>([]);
  const [fees, setFees] = useState<FeeRate | null>(null);
  const [rates, setRates] = useState<ExchangeRates | null>(null);
  const [utxos, setUtxos] = useState<UTXO[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (!wallet) return;
    setLoading(true);
    setError('');
    setConfirmation([]);

    try {
      const [pending, feeData, rateData, walletUtxos] = await Promise.all([
        scanPendingMints(wallet),
        api.getFees(),
        api.getExchangeRates(),
        api.getUTXOs(wallet.paymentAddress.address),
      ]);
      const withFastest = pending.map((item) => ({
        ...item,
        desiredFeeRate: Math.max(item.desiredFeeRate, feeData.fastestFee),
      }));
      setItems(withFastest);
      setFees(feeData);
      setRates(rateData);
      setUtxos(walletUtxos.filter((utxo) => utxo.status?.confirmed));
    } catch (err) {
      const messageText = err instanceof Error ? err.message : '扫描待确认铸造失败。';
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

  const selectedItems = useMemo(() => items.filter((item) => item.selected), [items]);

  const cost = useMemo(() => {
    if (!wallet || !selectedItems.length) return null;
    try {
      return calculateRbfCost(wallet, selectedItems, utxos);
    } catch (err) {
      return err instanceof Error ? err : new Error('计算 RBF 成本失败。');
    }
  }, [selectedItems, utxos, wallet]);

  const totalCost =
    cost && !(cost instanceof Error)
      ? Object.values(cost).reduce((sum, line) => sum + line.bumpSatsRequired, 0n)
      : 0n;

  const groups = useMemo(() => {
    const grouped = new Map<string, PendingMint[]>();
    for (const item of items) {
      const key = item.scriptpubkey || item.runeLabel;
      grouped.set(key, [...(grouped.get(key) ?? []), item]);
    }
    return Array.from(grouped.entries()).map(([key, groupItems]) => ({
      key,
      label: groupItems[0]?.runeLabel ?? '未知铸造',
      items: groupItems,
    }));
  }, [items]);

  const updateItem = (txid: string, patch: Partial<PendingMint>) => {
    setItems((current) => current.map((item) => (item.tx.txid === txid ? { ...item, ...patch } : item)));
  };

  const setGroupSelected = (key: string, selected: boolean) => {
    setItems((current) =>
      current.map((item) => (item.scriptpubkey === key ? { ...item, selected } : item))
    );
  };

  const applyFirstRateToAll = () => {
    const first = selectedItems[0]?.desiredFeeRate;
    if (!first) return;
    setItems((current) => current.map((item) => (item.selected ? { ...item, desiredFeeRate: first } : item)));
  };

  const submit = async () => {
    if (!wallet || !selectedItems.length) return;
    if (cost instanceof Error) {
      message.error(cost.message);
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const result = await executeBulkRbf(wallet, selectedItems, utxos);
      setConfirmation(result.txids);
      message.success('替换交易已广播。');
    } catch (err) {
      const messageText = err instanceof Error ? err.message : '批量 RBF 失败。';
      setError(messageText);
      message.error(messageText);
    } finally {
      setSubmitting(false);
    }
  };

  if (!wallet) {
    return (
      <section className="page-card center-card">
        <h1>待确认铸造</h1>
        <p>请先连接钱包，连接后会自动扫描待确认的 Rune Blaster 铸造批次。</p>
      </section>
    );
  }

  return (
    <section className="page-stack">
      <header className="page-heading split-heading">
        <div>
          <h1>待确认铸造</h1>
          <p>批量 RBF 加速钱包中还在内存池等待确认的铸造交易。</p>
        </div>
        <button className="secondary-button" type="button" onClick={() => load()} disabled={loading || submitting}>
          重新扫描
        </button>
      </header>

      <article className="page-card">
        <div className="bulk-fees-header">
          <strong>多批次 RBF</strong>
          <span>
            Mempool：<span className="orange">{fees ? `${fees.fastestFee} 聪/vB` : '...'}</span>
          </span>
        </div>

        {error ? <mark className="input-error">{error}</mark> : null}

        {loading ? (
          <div className="loading-panel">
            <span className="spinner" />
            正在扫描待确认铸造...
          </div>
        ) : null}

        {!loading && !items.length ? <p className="empty-state">没有找到待确认铸造。</p> : null}

        {groups.map((group) => {
          const checked = group.items.every((item) => item.selected);
          return (
            <div className="pending-group" key={group.key}>
              <label className="pending-group-title">
                <input type="checkbox" checked={checked} onChange={(event) => setGroupSelected(group.key, event.target.checked)} />
                <span>{group.label}</span>
              </label>
              <div className="pending-list">
                {group.items.map((item) => {
                  const entry = item.mempoolEntry;
                  const effectiveRate = Math.ceil(entry.fees.ancestor * 100_000_000) / entry.ancestorsize;
                  return (
                    <div className="pending-row" key={item.tx.txid}>
                      <label>
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={(event) => updateItem(item.tx.txid, { selected: event.target.checked })}
                        />
                        <span>
                          <strong>{entry.ancestorcount} 次铸造</strong>
                          <small>
                            @ {effectiveRate.toFixed(2)} 聪/vB ·{' '}
                            <a href={`${CONFIG.EXPLORER_TX_URL}/${item.tx.txid}`} target="_blank" rel="noreferrer">
                              {short(item.tx.txid)}
                            </a>
                          </small>
                        </span>
                      </label>
                      {item.selected ? (
                        <input
                          type="number"
                          min={Number((effectiveRate + 0.05).toFixed(2))}
                          step={0.01}
                          value={item.desiredFeeRate}
                          onChange={(event) => updateItem(item.tx.txid, { desiredFeeRate: Number(event.target.value) })}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {selectedItems.length ? (
          <div className="cost-panel">
            <button className="text-button" type="button" onClick={applyFirstRateToAll}>
              应用第一个费率到全部
            </button>
            <table className="summary-table">
              <tbody>
                <tr>
                  <th>RBF 成本</th>
                  <td>
                    {cost instanceof Error ? (
                      <span className="orange">{cost.message}</span>
                    ) : (
                      <>
                        <strong className="orange">{formatSats(totalCost)}</strong>
                        <small>{formatUsd(totalCost, rates)}</small>
                      </>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : null}

        <button
          className="snipe-button"
          type="button"
          onClick={submit}
          disabled={Boolean(submitting || !selectedItems.length || cost instanceof Error)}
        >
          <ThunderboltOutlined /> {submitting ? '正在广播替换交易...' : 'RBF 交易'}
        </button>

        <p className="txt-xsmall center">
          <WarningOutlined /> 钱包签名后会广播替换交易。请等待约 30 秒再重新扫描。
        </p>
      </article>

      {confirmation.length ? (
        <div className="confirmation-message">
          替换交易已进入内存池：
          <ul>
            {confirmation.map((txid) => (
              <li key={txid}>
                <a href={`${CONFIG.EXPLORER_TX_URL}/${txid}`} target="_blank" rel="noreferrer">
                  {short(txid)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
};

export default PendingPage;
