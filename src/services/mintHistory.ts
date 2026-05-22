import { CONFIG } from '../config';
import { api } from './api';
import { decodeRunestoneMint } from './runestone';
import type { MempoolTx, WalletRuntime } from '../types';

export interface MintHistoryItem {
  tx: MempoolTx;
  mintId: string;
  displayName: string;
  runeName?: string;
  networkFee: bigint;
  serviceFee: bigint;
  totalCost: bigint;
}

export interface MintHistoryGroup {
  mintId: string;
  displayName: string;
  runeName?: string;
  mints: number;
  totalFees: bigint;
  lastDate: number;
  transactions: MintHistoryItem[];
}

export interface MintHistorySummary {
  totalMints: number;
  networkFees: bigint;
  serviceFees: bigint;
  totalCost: bigint;
}

const serviceFeeAddresses = new Set(CONFIG.LEGACY_SERVICE_FEE_ADDRESSES);

const getMintId = (tx: MempoolTx) => {
  const opReturnOutput = tx.vout.find((vout) => vout.scriptpubkey_type === 'op_return');
  return decodeRunestoneMint(opReturnOutput?.scriptpubkey);
};

const fetchAllChainTransactions = async (address: string) => {
  const stats = await api.getAddressStats(address);
  const expectedCount = stats.chain_stats.tx_count;
  const seen = new Set<string>();
  const transactions: MempoolTx[] = [];
  let lastTxid: string | undefined;

  while (transactions.length < expectedCount) {
    const page = await api.getAddressChainTransactions(address, lastTxid, 1000);
    if (!page.length) break;

    for (const tx of page) {
      if (!seen.has(tx.txid)) {
        seen.add(tx.txid);
        transactions.push(tx);
      }
    }

    lastTxid = page[page.length - 1]?.txid;
    if (!lastTxid) break;
  }

  return transactions;
};

const fetchRuneLabels = async (mintIds: string[]) => {
  const labels = new Map<string, { displayName: string; runeName?: string }>();
  await Promise.all(
    mintIds.map(async (mintId) => {
      try {
        const data = await api.getRuneInfo(mintId);
        const entry = data as unknown as { entry?: { symbol?: string; spaced_rune?: string } };
        const runeName = entry.entry?.spaced_rune;
        labels.set(mintId, {
          displayName: runeName ? `${entry.entry?.symbol ? `${entry.entry.symbol} ` : ''}${runeName}` : mintId,
          runeName,
        });
      } catch {
        labels.set(mintId, { displayName: mintId });
      }
    })
  );
  return labels;
};

export const loadMintHistory = async (wallet: WalletRuntime) => {
  const transactions = await fetchAllChainTransactions(wallet.ordinalAddress.address);
  const mintTransactions = transactions
    .map((tx) => ({ tx, mintId: getMintId(tx) }))
    .filter((item): item is { tx: MempoolTx; mintId: string } => Boolean(item.mintId))
    .sort((a, b) => (b.tx.status.block_time ?? 0) - (a.tx.status.block_time ?? 0));

  const labels = await fetchRuneLabels([...new Set(mintTransactions.map((item) => item.mintId))]);
  const items: MintHistoryItem[] = mintTransactions.map(({ tx, mintId }) => {
    const label = labels.get(mintId) ?? { displayName: mintId };
    const networkFee = BigInt(tx.fee);
    const serviceFee = tx.vout.reduce(
      (sum, vout) => sum + (vout.scriptpubkey_address && serviceFeeAddresses.has(vout.scriptpubkey_address) ? BigInt(vout.value) : 0n),
      0n
    );
    return {
      tx,
      mintId,
      displayName: label.displayName,
      runeName: label.runeName,
      networkFee,
      serviceFee,
      totalCost: networkFee + serviceFee,
    };
  });

  const groupMap = new Map<string, MintHistoryGroup>();
  for (const item of items) {
    const existing = groupMap.get(item.mintId);
    if (existing) {
      existing.mints += 1;
      existing.totalFees += item.totalCost;
      existing.lastDate = Math.max(existing.lastDate, item.tx.status.block_time ?? 0);
      existing.transactions.push(item);
    } else {
      groupMap.set(item.mintId, {
        mintId: item.mintId,
        displayName: item.displayName,
        runeName: item.runeName,
        mints: 1,
        totalFees: item.totalCost,
        lastDate: item.tx.status.block_time ?? 0,
        transactions: [item],
      });
    }
  }

  const summary = items.reduce<MintHistorySummary>(
    (total, item) => ({
      totalMints: total.totalMints + 1,
      networkFees: total.networkFees + item.networkFee,
      serviceFees: total.serviceFees + item.serviceFee,
      totalCost: total.totalCost + item.totalCost,
    }),
    { totalMints: 0, networkFees: 0n, serviceFees: 0n, totalCost: 0n }
  );

  return {
    items,
    groups: Array.from(groupMap.values()).sort((a, b) => b.lastDate - a.lastDate),
    summary,
  };
};

export const mintHistoryToCsv = (items: MintHistoryItem[]) => {
  const rows = [
    ['日期', '符文', '交易 ID', '网络费（聪）', '服务费（聪）', '总计（聪）'],
    ...items.map((item) => [
      new Date((item.tx.status.block_time ?? 0) * 1000).toISOString(),
      item.displayName,
      item.tx.txid,
      item.networkFee.toString(),
      item.serviceFee.toString(),
      item.totalCost.toString(),
    ]),
  ];

  return rows
    .map((row) =>
      row
        .map((field) => {
          const escaped = String(field).replace(/"/g, '""');
          return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
        })
        .join(',')
    )
    .join('\n');
};
