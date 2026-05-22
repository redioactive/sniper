import { NETWORK, Transaction } from '@scure/btc-signer';
import { base64, hex } from '@scure/base';
import { CONFIG } from '../config';
import { api } from './api';
import { decodeRunestoneMint } from './runestone';
import {
  TX_OPTS,
  addressInputSize,
  addressOutputSize,
  ensureFinal,
  finalizeInputs,
  signMultiplePsbts,
  walletInput,
} from './snipeTransactions';
import type { MempoolEntry, MempoolTx, UTXO, WalletRuntime } from '../types';

export interface PendingMint {
  tx: MempoolTx;
  mempoolEntry: MempoolEntry;
  scriptpubkey: string;
  mintId: string | null;
  runeLabel: string;
  desiredFeeRate: number;
  selected: boolean;
}

export interface RbfCostLine {
  bumpSatsRequired: bigint;
  utxos: UTXO[];
  adjustedFeeRate: number;
}

export interface ExecuteBulkRbfResult {
  txids: string[];
  broadcastResult: unknown;
}

const RBF_SEQUENCE = 0xfffffffd;

const sats = (value: number | bigint | undefined) => BigInt(value ?? 0);

const short = (value: string) => `${value.slice(0, 8)}...${value.slice(-6)}`;

const inputAddressMatchesWallet = (tx: MempoolTx, wallet: WalletRuntime) =>
  tx.vin.every((input) => {
    const address = input.prevout?.scriptpubkey_address;
    return address === wallet.paymentAddress.address || address === wallet.ordinalAddress.address;
  });

const isEligibleRuneBlasterMint = (tx: MempoolTx, wallet: WalletRuntime) => {
  let validOutputs = false;
  let validAlkaneOutputs = false;

  if (tx.vout.length === 2) {
    validOutputs =
      tx.vout[0].scriptpubkey_type === 'op_return' &&
      tx.vout[1].scriptpubkey_address === wallet.ordinalAddress.address &&
      tx.vout[1].value === CONFIG.TAPROOT_DUST_LIMIT;
    validAlkaneOutputs =
      tx.vout[1].scriptpubkey_type === 'op_return' &&
      tx.vout[0].scriptpubkey_address === wallet.ordinalAddress.address &&
      tx.vout[0].value === CONFIG.TAPROOT_DUST_LIMIT;
  } else if (tx.vout.length === 3) {
    validOutputs =
      tx.vout[0].scriptpubkey_type === 'op_return' &&
      tx.vout[2].scriptpubkey_address === wallet.paymentAddress.address;
    validAlkaneOutputs =
      tx.vout[2].scriptpubkey_type === 'op_return' &&
      tx.vout[1].scriptpubkey_address === wallet.paymentAddress.address;
  } else if (tx.vout.length === 4) {
    validOutputs =
      tx.vout[0].scriptpubkey_type === 'op_return' &&
      tx.vout[2].scriptpubkey_address === wallet.paymentAddress.address &&
      tx.vout[3].scriptpubkey_address === CONFIG.LEGACY_SERVICE_FEE_ADDRESSES[0];
  }

  return (validOutputs || validAlkaneOutputs) && inputAddressMatchesWallet(tx, wallet);
};

const uniqueByTxid = (transactions: MempoolTx[]) =>
  Array.from(new Map(transactions.map((transaction) => [transaction.txid, transaction])).values());

const fetchRuneLabel = async (mintId: string | null) => {
  if (!mintId) return 'Alkanes（可能）';
  try {
    const data = await api.getRuneInfo(mintId);
    const entry = data as unknown as { entry?: { symbol?: string; spaced_rune?: string }; mintable?: boolean };
    const spacedRune = entry.entry?.spaced_rune ?? mintId;
    return entry.entry?.symbol ? `${entry.entry.symbol} ${spacedRune}` : spacedRune;
  } catch {
    return mintId;
  }
};

export const scanPendingMints = async (wallet: WalletRuntime): Promise<PendingMint[]> => {
  const [paymentTxs, ordinalTxs] = await Promise.all([
    api.getAddressMempoolTransactions(wallet.paymentAddress.address).catch(() => []),
    api.getAddressMempoolTransactions(wallet.ordinalAddress.address).catch(() => []),
  ]);

  const eligibleTxs = uniqueByTxid([...paymentTxs, ...ordinalTxs]).filter((tx) =>
    isEligibleRuneBlasterMint(tx, wallet)
  );

  const items = await Promise.all(
    eligibleTxs.map(async (tx) => {
      const mempoolEntry = await api.getMempoolEntry(tx.txid);
      const scriptpubkey = tx.vout[0].scriptpubkey_type === 'op_return' ? tx.vout[0].scriptpubkey : tx.vout[2]?.scriptpubkey;
      const mintId = decodeRunestoneMint(scriptpubkey);
      const effectiveRate = Math.ceil(mempoolEntry.fees.ancestor * 100_000_000) / mempoolEntry.ancestorsize;
      const desiredFeeRate = Number((effectiveRate + 0.05).toFixed(2));
      return {
        tx,
        mempoolEntry,
        scriptpubkey,
        mintId,
        runeLabel: await fetchRuneLabel(mintId),
        desiredFeeRate,
        selected: false,
      };
    })
  );

  return items.sort((a, b) => a.runeLabel.localeCompare(b.runeLabel, 'zh-CN'));
};

export const calculateRbfCost = (
  wallet: WalletRuntime,
  selected: PendingMint[],
  walletUtxos: UTXO[]
): Record<string, RbfCostLine> => {
  const result: Record<string, RbfCostLine> = {};
  const availableUtxos = walletUtxos
    .filter((utxo) => utxo.status?.confirmed)
    .sort((a, b) => a.value - b.value);

  for (const item of selected) {
    const { tx, mempoolEntry } = item;
    const desiredFeeRate = Number(item.desiredFeeRate);
    let replacementTxSize = mempoolEntry.vsize;
    const restBatchSize = mempoolEntry.ancestorsize - mempoolEntry.vsize;
    const restBatchFees = Math.ceil(mempoolEntry.fees.ancestor * 100_000_000) - tx.fee;
    let replacementFees = Math.ceil((restBatchSize + replacementTxSize) * desiredFeeRate) - restBatchFees;

    if (replacementFees < tx.fee + replacementTxSize) {
      replacementFees = tx.fee + replacementTxSize + 1;
    }

    const inputSats = tx.vin.reduce((sum, input) => sum + (input.prevout?.value ?? 0), 0);
    let availableSats = inputSats - CONFIG.TAPROOT_DUST_LIMIT;
    const addedUtxos: UTXO[] = [];

    if (availableSats < replacementFees) {
      if (!hasChangeOutput(tx, wallet)) replacementTxSize += Math.ceil(addressOutputSize(wallet.paymentAddress.address));
      const currentTxFeeRate = Number((tx.fee / mempoolEntry.vsize).toFixed(2));
      const minReplacementTxFeeRate = Number((currentTxFeeRate + 0.05).toFixed(2));

      for (let index = 0; index < availableUtxos.length; index += 1) {
        const utxo = availableUtxos[index];
        addedUtxos.push(utxo);
        availableSats += utxo.value;
        replacementTxSize += Math.ceil(addressInputSize(wallet.paymentAddress.address));
        replacementFees = Math.ceil((restBatchSize + replacementTxSize) * desiredFeeRate) - restBatchFees;

        const replacementRate = Number((replacementFees / replacementTxSize).toFixed(2));
        if (replacementRate < minReplacementTxFeeRate) {
          replacementFees = Math.ceil(minReplacementTxFeeRate * replacementTxSize);
          if (replacementFees < tx.fee + replacementTxSize) replacementFees = tx.fee + replacementTxSize + 1;
        }

        availableUtxos.splice(index, 1);
        index -= 1;
        if (availableSats >= replacementFees) break;
      }
    }

    if (availableSats < replacementFees) {
      throw new Error(`余额不足：${short(tx.txid)} 没有足够的 UTXO 覆盖 RBF 费用。`);
    }

    result[tx.txid] = {
      bumpSatsRequired: BigInt(replacementFees - tx.fee),
      utxos: addedUtxos,
      adjustedFeeRate: desiredFeeRate,
    };
  }

  return result;
};

const hasChangeOutput = (tx: MempoolTx, wallet: WalletRuntime) =>
  Boolean(tx.vout[2] && tx.vout[2].scriptpubkey_address === wallet.paymentAddress.address);

const addOriginalInput = (replacement: Transaction, wallet: WalletRuntime, tx: MempoolTx, vinIndex: number) => {
  const vin = tx.vin[vinIndex];
  const address = vin.prevout.scriptpubkey_address;
  const walletAddress =
    address === wallet.ordinalAddress.address
      ? wallet.ordinalAddress
      : address === wallet.paymentAddress.address
        ? wallet.paymentAddress
        : null;
  if (!walletAddress) throw new Error(`交易 ${short(tx.txid)} 包含非当前钱包输入。`);
  const index = replacement.addInput({
    ...walletInput(walletAddress, {
      txid: vin.txid,
      vout: vin.vout,
      value: vin.prevout.value,
    }),
    sequence: RBF_SEQUENCE,
  });
  return { index, address };
};

const addRawOutput = (replacement: Transaction, tx: MempoolTx, outputIndex: number, amount?: bigint) => {
  const output = tx.vout[outputIndex];
  if (!output?.scriptpubkey) throw new Error(`交易 ${short(tx.txid)} 缺少输出 #${outputIndex}。`);
  replacement.addOutput({ script: hex.decode(output.scriptpubkey), amount: amount ?? sats(output.value) });
};

const changeOutputIndex = (tx: MempoolTx, wallet: WalletRuntime) => {
  for (let index = tx.vout.length - 1; index >= 0; index -= 1) {
    if (tx.vout[index]?.scriptpubkey_address === wallet.paymentAddress.address) return index;
  }
  return -1;
};

export const executeBulkRbf = async (
  wallet: WalletRuntime,
  selected: PendingMint[],
  walletUtxos: UTXO[]
): Promise<ExecuteBulkRbfResult> => {
  const details = calculateRbfCost(wallet, selected, walletUtxos);
  const psbts = selected.map((item) => {
    const detail = details[item.tx.txid];
    const replacement = new Transaction(TX_OPTS);
    const signInputs = new Map<string, number[]>();

    const pushSignInput = (address: string, index: number) => {
      signInputs.set(address, [...(signInputs.get(address) ?? []), index]);
    };

    item.tx.vin.forEach((_, vinIndex) => {
      const input = addOriginalInput(replacement, wallet, item.tx, vinIndex);
      pushSignInput(input.address, input.index);
    });

    for (const utxo of detail.utxos) {
      const index = replacement.addInput({
        ...walletInput(wallet.paymentAddress, utxo),
        sequence: RBF_SEQUENCE,
      });
      pushSignInput(wallet.paymentAddress.address, index);
    }

    const addedValue = detail.utxos.reduce((sum, utxo) => sum + sats(utxo.value), 0n);
    const changeIndex = changeOutputIndex(item.tx, wallet);

    if (changeIndex >= 0) {
      const newChange = sats(item.tx.vout[changeIndex].value) + addedValue - detail.bumpSatsRequired;
      if (newChange < 0n) throw new Error(`交易 ${short(item.tx.txid)} 的补费金额不足。`);

      item.tx.vout.forEach((_, outputIndex) => {
        if (outputIndex === changeIndex) {
          if (newChange >= BigInt(CONFIG.PADDING)) addRawOutput(replacement, item.tx, outputIndex, newChange);
          return;
        }
        addRawOutput(replacement, item.tx, outputIndex);
      });
    } else {
      if (addedValue < detail.bumpSatsRequired) throw new Error(`交易 ${short(item.tx.txid)} 的补费 UTXO 不足。`);
      item.tx.vout.forEach((_, outputIndex) => addRawOutput(replacement, item.tx, outputIndex));
      const changeAmount = addedValue - detail.bumpSatsRequired;
      if (changeAmount >= BigInt(CONFIG.PADDING)) {
        replacement.addOutputAddress(wallet.paymentAddress.address, changeAmount, NETWORK);
      }
    }

    return {
      psbtBase64: base64.encode(replacement.toPSBT(0)),
      inputsToSign: Array.from(signInputs.entries()).map(([address, signingIndexes]) => ({ address, signingIndexes })),
    };
  });

  const signed = await signMultiplePsbts(wallet, psbts);
  const transactions = signed.map((entry) => {
    const tx = Transaction.fromPSBT(base64.decode(entry.psbtBase64), TX_OPTS);
    finalizeInputs(
      tx,
      Array.from({ length: tx.inputsLength }, (_, index) => index)
    );
    ensureFinal(tx);
    return tx;
  });

  const broadcastResult = await api.pushTransactions(transactions.map((tx) => tx.hex));
  return {
    txids: transactions.map((tx) => tx.id),
    broadcastResult,
  };
};
