import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import {
  AimOutlined,
  DownloadOutlined,
  ShopOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { api } from '../services/api';
import { executeSnipePackage } from '../services/snipeTransactions';
import { CONFIG } from '../config';
import fallbackPreview from '../assets/hero.png';
import type {
  ExchangeRates,
  FeeRate,
  MempoolTx,
  OrdOutput,
  Outspend,
  UTXO,
  WalletRuntime,
} from '../types';

const HASH_RE = /^[0-9a-fA-F]{64}$/;

type SnipeKind = 'rune' | 'inscription';

interface PreviewData {
  kind: SnipeKind;
  inputValue: string;
  name: string;
  collection?: string;
  runeName?: string;
  runeSymbol?: string;
  runeAmount?: number;
  outputTxid: string;
  outputVout: number;
  outpoint: string;
  outspend: Outspend;
  originalTx: MempoolTx;
  relatedTxs: MempoolTx[];
  targetVin: number;
  snipeableIndexes: number[];
  previewUrl?: string;
  previewIsHtml: boolean;
  magicEdenUrl?: string;
  magicEdenBuyer: boolean;
  magicPoolSniper: boolean;
}

interface CostEstimate {
  minFeeRate: number;
  price: bigint;
  total: bigint;
  networkFees: bigint;
  isolationFees: bigint;
  mintFees: bigint;
  mintUnitCost?: bigint;
  effectiveUnitCost?: string;
  effectiveUnitCostUSD?: string;
  serviceFees: bigint;
  error?: string;
}

interface SnipeFormProps {
  wallet: WalletRuntime | null;
}

const short = (value: string, left = 8, right = 6) => {
  if (!value) return '';
  if (value.length <= left + right + 3) return value;
  return `${value.slice(0, left)}...${value.slice(-right)}`;
};

const satsToBtc = (sats: bigint | number) => Number(sats) / 100_000_000;

const formatBtc = (sats: bigint | number) => `${satsToBtc(sats).toFixed(8)} BTC`;

const formatUsd = (sats: bigint | number, rates: ExchangeRates | null) => {
  if (!rates) return '';
  return CONFIG.CURRENCY_FORMATTER.format(rates.USD * satsToBtc(sats));
};

const formatSats = (sats: bigint | number) => `${CONFIG.NUMBER_FORMATTER.format(Number(sats))} 聪`;

const formatFeeSummary = (sats: bigint | number, rates: ExchangeRates | null) => {
  const usd = formatUsd(sats, rates);
  return `${formatSats(sats)}${usd ? ` (${usd})` : ''}`;
};

const addressInputSize = (address?: string) => {
  if (!address) return 57.5;
  if (address.startsWith('1')) return 148;
  if (address.startsWith('3')) return 91;
  if (address.startsWith('bc1q')) return 67.75;
  if (address.startsWith('bc1p')) return 57.5;
  return 57.5;
};

const addressOutputSize = (address?: string) => {
  if (!address) return 43;
  if (address.startsWith('1')) return 34;
  if (address.startsWith('3')) return 32;
  if (address.startsWith('bc1q')) return 31;
  if (address.startsWith('bc1p')) return 43;
  return 43;
};

const isImageContent = (contentType?: string) => {
  if (!contentType) return false;
  return ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp', 'image/tiff', 'image/avif'].includes(
    contentType.toLowerCase()
  );
};

const isHtmlContent = (contentType?: string) => contentType?.toLowerCase().includes('text/html') ?? false;

const isSnipeableInput = (vin: MempoolTx['vin'][number]) => {
  const witness = vin.witness;
  return Boolean(witness?.length && witness[0].length > 128 && witness[0].endsWith('83'));
};

const parseOutpoint = (value: string) => {
  const [txid, voutRaw] = value.split(':').map((part) => part.trim());
  const vout = Number(voutRaw);
  if (!HASH_RE.test(txid) || !Number.isInteger(vout) || vout < 0) {
    throw new Error('UTXO 位置无效，请使用 txid:vout。');
  }
  return { txid, vout };
};

const findRuneEntry = (output: OrdOutput) => {
  const entries = Object.entries(output.runes ?? {});
  return entries.length ? entries[0] : null;
};

const normalizeRuneName = (name: string) => name.replace(/\u2022/g, '');

const activeIndexesFor = (preview: PreviewData, sweep: boolean) => {
  if (sweep && preview.snipeableIndexes.length > 1) return preview.snipeableIndexes;
  return [preview.targetVin];
};

const sumOriginalPrice = (preview: PreviewData, indexes: number[]) =>
  indexes.reduce((sum, index) => sum + BigInt(preview.originalTx.vout[index]?.value ?? 0), 0n);

const sumInputValue = (preview: PreviewData, indexes: number[]) =>
  indexes.reduce((sum, index) => sum + BigInt(preview.originalTx.vin[index]?.prevout?.value ?? 0), 0n);

const outputAddressFor = (preview: PreviewData, index: number) => preview.originalTx.vout[index]?.scriptpubkey_address;

const inputAddressFor = (preview: PreviewData, index: number) => preview.originalTx.vin[index]?.prevout?.scriptpubkey_address;

const estimateBaseTxSize = (
  preview: PreviewData,
  sweep: boolean,
  optimizeFees: boolean,
  mintAndSnipe: boolean,
  wallet: WalletRuntime | null
) => {
  const indexes = activeIndexesFor(preview, sweep);
  const paymentAddress = wallet?.paymentAddress.address;
  const ordinalAddress = wallet?.ordinalAddress.address;
  const paymentInput = addressInputSize(paymentAddress);
  const paymentOutput = addressOutputSize(paymentAddress);
  const ordinalOutput = addressOutputSize(ordinalAddress);
  let size = CONFIG.BASE_TX_VSIZE;

  if (preview.kind === 'rune') {
    size += optimizeFees ? ordinalOutput : ordinalOutput + paymentOutput;
  } else if (optimizeFees) {
    size += paymentInput + ordinalOutput;
  } else {
    size += paymentInput * 2 + ordinalOutput + paymentOutput * 4;
    if (indexes.length > 1) {
      const extra = indexes.length - 1;
      size += paymentInput * extra + paymentOutput * extra + ordinalOutput * extra;
    }
  }

  if (mintAndSnipe && !optimizeFees) size += ordinalOutput;

  for (const index of indexes) {
    size += addressInputSize(inputAddressFor(preview, index)) + 0.25;
    size += addressOutputSize(outputAddressFor(preview, index));
  }

  return size;
};

const calculateMinimumFeeRate = (
  preview: PreviewData,
  sweep: boolean,
  optimizeFees: boolean,
  mintAndSnipe: boolean,
  wallet: WalletRuntime | null,
  walletUtxos: UTXO[]
) => {
  const baseTxSize = estimateBaseTxSize(preview, sweep, optimizeFees, mintAndSnipe, wallet);
  const feesInPackage = preview.relatedTxs.reduce((sum, tx) => sum + tx.fee, preview.originalTx.fee);
  const originalFeeRate = Math.ceil((preview.originalTx.fee / (preview.originalTx.weight / 4)) * 100) / 100;
  const paymentInput = addressInputSize(wallet?.paymentAddress.address);
  const price = sumOriginalPrice(preview, activeIndexesFor(preview, sweep));
  const inputAvailable = preview.kind === 'rune' ? sumInputValue(preview, activeIndexesFor(preview, sweep)) - 330n : 0n;
  const neededBeforeNetwork = price > inputAvailable ? price - inputAvailable : 0n;
  let selectedInputs = 1;

  if (walletUtxos.length) {
    let total = 0n;
    selectedInputs = 0;
    for (const utxo of walletUtxos.filter((utxo) => utxo.value > CONFIG.MAX_BUMP_UTXO_SIZE)) {
      selectedInputs += 1;
      total += BigInt(utxo.value);
      if (total >= neededBeforeNetwork) break;
    }
    if (!selectedInputs) selectedInputs = 1;
  }

  const minimumRequiredFees = feesInPackage + baseTxSize + paymentInput * selectedInputs + 10;
  let feeRate = originalFeeRate + 0.01;
  while (feeRate * (baseTxSize + paymentInput * selectedInputs) < minimumRequiredFees) {
    feeRate += 0.1;
  }
  return Math.round(feeRate * 10) / 10;
};

const calculateCost = ({
  preview,
  sweep,
  optimizeFees,
  isolationFeeRate,
  desiredFeeRate,
  mintAndSnipe,
  mintCount,
  mintFeeRate,
  wallet,
  walletUtxos,
  rates,
}: {
  preview: PreviewData;
  sweep: boolean;
  optimizeFees: boolean;
  isolationFeeRate: number | null;
  desiredFeeRate: number | null;
  mintAndSnipe: boolean;
  mintCount: number;
  mintFeeRate: number | null;
  wallet: WalletRuntime | null;
  walletUtxos: UTXO[];
  rates: ExchangeRates | null;
}): CostEstimate => {
  const indexes = activeIndexesFor(preview, sweep);
  const paymentAddress = wallet?.paymentAddress.address;
  const ordinalAddress = wallet?.ordinalAddress.address;
  const paymentInput = addressInputSize(paymentAddress);
  const paymentOutput = addressOutputSize(paymentAddress);
  const ordinalInput = addressInputSize(ordinalAddress);
  const ordinalOutput = addressOutputSize(ordinalAddress);
  const price = sumOriginalPrice(preview, indexes);
  const totalInputValue = sumInputValue(preview, indexes);
  const outputSize = preview.kind === 'rune' ? 330n : totalInputValue;
  const inputAvailable = preview.kind === 'rune' ? totalInputValue - 330n : 0n;
  const serviceFees = BigInt(CONFIG.SERVICE_FEE_SATS);
  const mintTxSize = 120 + CONFIG.UNCOMMON_GOODS_OP_RETURN.length / 2;
  const mintFees =
    mintAndSnipe && mintFeeRate
      ? BigInt(Math.ceil(mintFeeRate * mintCount * mintTxSize + CONFIG.TAPROOT_DUST_LIMIT))
      : 0n;

  let isolationFees = 0n;
  if (optimizeFees && isolationFeeRate) {
    let isolationSize = CONFIG.BASE_TX_VSIZE + ordinalInput + ordinalOutput + paymentOutput;
    if (preview.kind !== 'rune') isolationSize += paymentOutput;
    if (preview.kind !== 'rune' && indexes.length > 1) isolationSize += ordinalOutput * (indexes.length - 1);
    if (mintAndSnipe) isolationSize += ordinalOutput;
    isolationFees = BigInt(Math.ceil(isolationFeeRate * isolationSize));
  }

  const requiredBumps =
    preview.kind === 'rune' ? 0 : optimizeFees ? 1 : indexes.length > 1 ? indexes.length + 1 : 2;
  const bumpUtxos = walletUtxos
    .filter((utxo) => utxo.value >= CONFIG.MIN_BUMP_UTXO_SIZE && utxo.value <= CONFIG.MAX_BUMP_UTXO_SIZE)
    .sort((a, b) => a.value - b.value)
    .slice(0, requiredBumps);
  const bumpValue = bumpUtxos.reduce((sum, utxo) => sum + BigInt(utxo.value), 0n);
  const baseSatsRequired = price - inputAvailable + mintFees + isolationFees + serviceFees + bumpValue;
  const minFeeRate = calculateMinimumFeeRate(preview, sweep, optimizeFees, mintAndSnipe, wallet, walletUtxos);
  const feeRate = desiredFeeRate && desiredFeeRate >= minFeeRate ? desiredFeeRate : minFeeRate;
  const baseTxSize = estimateBaseTxSize(preview, sweep, optimizeFees, mintAndSnipe, wallet);
  let selectedInputs = wallet ? 0 : 1;
  let selectedValue = 0n;
  let networkFees = BigInt(Math.ceil((baseTxSize + paymentInput * selectedInputs) * feeRate));
  let satsRequired = baseSatsRequired + networkFees;

  if (wallet) {
    const spendableUtxos = walletUtxos.filter((utxo) => utxo.value > CONFIG.MAX_BUMP_UTXO_SIZE);
    for (const utxo of spendableUtxos) {
      selectedInputs += 1;
      selectedValue += BigInt(utxo.value);
      networkFees = BigInt(Math.ceil((baseTxSize + paymentInput * selectedInputs) * feeRate));
      satsRequired = baseSatsRequired + networkFees;
      if (selectedValue >= satsRequired) break;
    }
  }

  let error: string | undefined;
  if (wallet && requiredBumps > bumpUtxos.length) {
    error = '缺少补费 UTXO。请尝试优化模式，或先在 MagicEden 准备钱包。';
  } else if (wallet && selectedValue < satsRequired) {
    error = '余额不足：没有足够的 UTXO 覆盖成本。';
  }

  const total = satsRequired - outputSize - bumpValue;
  let effectiveUnitCost: string | undefined;
  let effectiveUnitCostUSD: string | undefined;

  if (preview.kind === 'rune' && preview.runeAmount && preview.runeAmount > 0) {
    const unit = Number(satsRequired - outputSize) / preview.runeAmount;
    effectiveUnitCost = `${unit.toFixed(6)} 聪/${preview.runeSymbol ?? '符文'}`;
    effectiveUnitCostUSD = CONFIG.UNIT_CURRENCY_FORMATTER.format((rates?.USD ?? 0) * (unit / 100_000_000));
  } else if (preview.kind === 'inscription' && indexes.length > 1) {
    const unit = total / BigInt(indexes.length);
    effectiveUnitCost = formatBtc(unit);
    effectiveUnitCostUSD = formatUsd(unit, rates);
  }

  return {
    minFeeRate,
    price,
    total: total > 0n ? total : 0n,
    networkFees,
    isolationFees,
    mintFees,
    mintUnitCost:
      mintFees > 330n && mintCount > 0 ? (mintFees - 330n) / BigInt(Math.max(1, mintCount)) : undefined,
    effectiveUnitCost,
    effectiveUnitCostUSD,
    serviceFees,
    error,
  };
};

const kindLabel = (kind: SnipeKind) => (kind === 'rune' ? '符文' : '铭文');

const getRouteInput = () => {
  const match = window.location.pathname.match(/\/snipe\/([^/]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : '';
};

const SnipeForm: React.FC<SnipeFormProps> = ({ wallet }) => {
  const [output, setOutput] = useState(getRouteInput());
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [error, setError] = useState('');
  const [fees, setFees] = useState<FeeRate | null>(null);
  const [rates, setRates] = useState<ExchangeRates | null>(null);
  const [walletUtxos, setWalletUtxos] = useState<UTXO[]>([]);
  const [snipeSweep, setSnipeSweep] = useState(false);
  const [optimizeFees, setOptimizeFees] = useState(false);
  const [isolationFeeRate, setIsolationFeeRate] = useState<number | null>(null);
  const [desiredFeeRate, setDesiredFeeRate] = useState<number | null>(null);
  const [mintAndSnipe, setMintAndSnipe] = useState(false);
  const [mintCount, setMintCount] = useState(23);
  const [mintFeeRate, setMintFeeRate] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const routeAutoloaded = useRef(false);

  const ensureMarketData = useCallback(async () => {
    const [feeData, rateData] = await Promise.all([
      fees ? Promise.resolve(fees) : api.getFees(),
      rates ? Promise.resolve(rates) : api.getExchangeRates(),
    ]);
    setFees(feeData);
    setRates(rateData);
    return { feeData, rateData };
  }, [fees, rates]);

  const loadWalletUtxos = useCallback(async () => {
    if (!wallet) {
      setWalletUtxos([]);
      return [];
    }
    const utxos = await api.getUTXOs(wallet.paymentAddress.address);
    const confirmed = utxos.filter((utxo) => utxo.status?.confirmed).sort((a, b) => b.value - a.value);
    setWalletUtxos(confirmed);
    return confirmed;
  }, [wallet]);

  const resolveTxIdOnly = useCallback(async (txid: string) => {
    const ordTx = await api.getOrdTransaction(txid);
    const snipableInput = ordTx.transaction.input.find((input) => {
      const witness = input.witness;
      return Boolean(witness?.length && witness[0].length > 128 && witness[0].endsWith('83'));
    });
    if (!snipableInput?.previous_output) {
      throw new Error('这笔交易里没有可狙击的输入。');
    }
    const [prevTxid, prevVoutRaw] = snipableInput.previous_output.split(':');
    const previousOutput = await api.getOutput(prevTxid, Number(prevVoutRaw));
    if (previousOutput.inscriptions?.length) return previousOutput.inscriptions[0];
    return snipableInput.previous_output;
  }, []);

  const resolvePreview = useCallback(
    async (rawInput: string): Promise<PreviewData> => {
      let normalized = rawInput.trim();
      if (HASH_RE.test(normalized) && !normalized.includes(':')) {
        normalized = await resolveTxIdOnly(normalized);
      }

      let outputTxid = '';
      let outputVout = 0;
      let runeOutput: OrdOutput | null = null;
      let inscriptionId = '';
      let inscriptionNumber: number | null = null;
      let contentType = '';

      if (normalized.includes(':')) {
        const parsed = parseOutpoint(normalized);
        outputTxid = parsed.txid;
        outputVout = parsed.vout;
        const outputData = await api.getOutput(outputTxid, outputVout);
        if (outputData.inscriptions?.length) {
          inscriptionId = outputData.inscriptions[0];
        } else {
          runeOutput = outputData;
        }
      } else if (normalized.length > 64) {
        const inscription = await api.getInscription(normalized);
        inscriptionId = inscription.id;
        inscriptionNumber = inscription.number;
        contentType = inscription.content_type;
        const [satTxid, satVoutRaw] = inscription.satpoint.split(':');
        outputTxid = satTxid;
        outputVout = Number(satVoutRaw);
      } else {
        throw new Error('缺少铭文 ID 或 UTXO 位置。');
      }

      const outspend = await api.getOutspend(outputTxid, outputVout);
      if (!outspend.spent || outspend.status?.confirmed !== false || !outspend.txid) {
        throw new Error('该输出不在内存池中。');
      }

      const [originalTx, outspends] = await Promise.all([
        api.getTransaction(outspend.txid),
        api.getOutspends(outspend.txid).catch(() => []),
      ]);
      const descendantTxids = [...new Set(outspends.filter((item) => item.spent && item.txid).map((item) => item.txid as string))];
      const relatedTxs = (
        await Promise.all(descendantTxids.map((txid) => api.getTransaction(txid).catch(() => null)))
      ).filter((tx): tx is MempoolTx => Boolean(tx));
      const targetVin =
        outspend.vin ??
        originalTx.vin.findIndex((vin) => vin.txid === outputTxid && vin.vout === outputVout);
      if (targetVin < 0 || !originalTx.vin[targetVin]) throw new Error('找不到可狙击输入。');
      if (!isSnipeableInput(originalTx.vin[targetVin])) throw new Error('该输出不可狙击。');

      const snipeableIndexes = originalTx.vin
        .map((vin, index) => (isSnipeableInput(vin) ? index : -1))
        .filter((index) => index >= 0);
      const runeEntry = runeOutput ? findRuneEntry(runeOutput) : null;

      if (inscriptionId) {
        const [inscription, magic] = await Promise.all([
          inscriptionNumber === null ? api.getInscription(inscriptionId) : Promise.resolve(null),
          api.getMagicEdenTokens(inscriptionId).catch(() => ({ tokens: [] })),
        ]);
        const magicToken = magic.tokens?.[0] ?? null;
        inscriptionNumber = inscriptionNumber ?? inscription?.number ?? null;
        contentType = contentType || inscription?.content_type || magicToken?.contentType || '';
        const name = magicToken?.meta?.name || `铭文 #${inscriptionNumber ?? short(inscriptionId, 8, 4)}`;
        const collection = magicToken?.collection?.name;
        return {
          kind: 'inscription',
          inputValue: normalized,
          name,
          collection,
          outputTxid,
          outputVout,
          outpoint: `${outputTxid}:${outputVout}`,
          outspend,
          originalTx,
          relatedTxs,
          targetVin,
          snipeableIndexes,
          previewUrl: isHtmlContent(contentType)
            ? `https://ordinals.com/preview/${inscriptionId}`
            : isImageContent(contentType)
              ? magicToken?.contentURI || `https://ordinals.com/content/${inscriptionId}`
              : magicToken?.collection?.imageURI,
          previewIsHtml: isHtmlContent(contentType),
          magicEdenUrl: `https://magiceden.io/ordinals/item-details/${inscriptionId}`,
          magicEdenBuyer: originalTx.vout.some((vout) => vout.scriptpubkey_address === CONFIG.MAGIC_EDEN_FEE_ADDRESS),
          magicPoolSniper: originalTx.vout.some((vout) => vout.scriptpubkey_address === CONFIG.MAGIC_POOL_FEE_ADDRESS),
        };
      }

      if (!runeEntry) throw new Error('这个输出里没有找到符文或铭文。');
      const [runeName, runeData] = runeEntry;
      const runeAmount = Number(runeData.amount) / 10 ** Number(runeData.divisibility ?? 0);
      const magicRune = await api.getMagicEdenRune(normalizeRuneName(runeName)).catch(() => null);
      return {
        kind: 'rune',
        inputValue: normalized,
        name: `${runeData.symbol ?? '*'} ${CONFIG.NUMBER_FORMATTER.format(runeAmount)}`,
        collection: runeName,
        runeName,
        runeSymbol: runeData.symbol ?? '*',
        runeAmount,
        outputTxid,
        outputVout,
        outpoint: `${outputTxid}:${outputVout}`,
        outspend,
        originalTx,
        relatedTxs,
        targetVin,
        snipeableIndexes,
        previewUrl: magicRune?.imageURI || magicRune?.icon || fallbackPreview,
        previewIsHtml: false,
        magicEdenUrl: `${CONFIG.MAGIC_EDEN_RUNE_URL}/${runeName}`,
        magicEdenBuyer: originalTx.vout.some((vout) => vout.scriptpubkey_address === CONFIG.MAGIC_EDEN_FEE_ADDRESS),
        magicPoolSniper: originalTx.vout.some((vout) => vout.scriptpubkey_address === CONFIG.MAGIC_POOL_FEE_ADDRESS),
      };
    },
    [resolveTxIdOnly]
  );

  const handleLoadOutput = useCallback(
    async (value = output) => {
      if (!value.trim()) {
        message.warning('请输入铭文 ID 或符文 UTXO（txid:vout）。');
        return;
      }

      setLoading(true);
      setError('');
      setPreview(null);
      setConfirmation('');
      setSnipeSweep(false);

      try {
        const [{ feeData }, utxos, data] = await Promise.all([
          ensureMarketData(),
          loadWalletUtxos().catch(() => []),
          resolvePreview(value),
        ]);
        const minimum = calculateMinimumFeeRate(data, false, false, false, wallet, utxos);
        const initialFee = Math.max(minimum, feeData.fastestFee);
        setPreview(data);
        setDesiredFeeRate(initialFee);
        setIsolationFeeRate(feeData.fastestFee);
        setMintFeeRate(Math.min(CONFIG.UNCOMMON_GOODS_MINT_FEE_RATE, feeData.fastestFee));
        message.success(`已加载${kindLabel(data.kind)}：${data.name}`);
      } catch (err) {
        const messageText = err instanceof Error ? err.message : '加载输出失败。';
        setError(messageText);
        message.error(messageText);
      } finally {
        setLoading(false);
      }
    },
    [ensureMarketData, loadWalletUtxos, output, resolvePreview, wallet]
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    ensureMarketData().catch(() => undefined);
  }, [ensureMarketData]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wallet) loadWalletUtxos().catch(() => undefined);
  }, [loadWalletUtxos, wallet]);

  useEffect(() => {
    if (!wallet || routeAutoloaded.current || !output || preview || loading) return;
    routeAutoloaded.current = true;
    handleLoadOutput(output);
  }, [handleLoadOutput, loading, output, preview, wallet]);

  const cost = useMemo(() => {
    if (!preview) return null;
    return calculateCost({
      preview,
      sweep: snipeSweep,
      optimizeFees,
      isolationFeeRate,
      desiredFeeRate,
      mintAndSnipe,
      mintCount,
      mintFeeRate,
      wallet,
      walletUtxos,
      rates,
    });
  }, [
    desiredFeeRate,
    isolationFeeRate,
    mintAndSnipe,
    mintCount,
    mintFeeRate,
    optimizeFees,
    preview,
    rates,
    snipeSweep,
    wallet,
    walletUtxos,
  ]);

  const status = useMemo(() => {
    if (!preview || !wallet) return null;
    const winning = preview.originalTx.vout.some((vout) => vout.scriptpubkey_address === wallet.ordinalAddress.address);
    const label = preview.outspend.status?.confirmed
      ? winning
        ? '你赢了！'
        : '你输了。'
      : winning
        ? '你正在领先！'
        : '你正在落后...';
    return { label, winning };
  }, [preview, wallet]);

  const sweepItems = useMemo(() => {
    if (!preview || !snipeSweep) return [];
    return preview.snipeableIndexes.map((index) => ({
      id: index,
      label: preview.kind === 'rune' ? `${preview.runeSymbol ?? '*'} ${preview.runeName}` : `${preview.name} 输入 #${index}`,
      price: formatBtc(BigInt(preview.originalTx.vout[index]?.value ?? 0)),
    }));
  }, [preview, snipeSweep]);

  const submitLabel = cost?.error ? `重试：${cost.error}` : '狙击';

  const handleSubmit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (!preview) return;
      if (!wallet) {
        message.warning('请先连接钱包。');
        return;
      }
      const costEstimate = cost;
      if (!costEstimate) {
        message.error('成本估算尚未准备好。');
        return;
      }
      if (costEstimate.error) {
        message.error(costEstimate.error);
        return;
      }

      setIsSubmitting(true);
      try {
        const result = await executeSnipePackage({
          preview,
          wallet,
          walletUtxos,
          cost: costEstimate,
          sweep: snipeSweep,
          optimizeFees,
          desiredFeeRate: desiredFeeRate ?? costEstimate.minFeeRate,
          isolationFeeRate,
          mintAndSnipe,
          mintCount,
          mintFeeRate,
        });
        setConfirmation(
          `零服务费狙击交易包已广播。交易：${result.firstTxid}。共 ${result.txids.length} 笔交易。`
        );
        window.dispatchEvent(
          new CustomEvent('alert', {
            detail: {
              type: 'success',
              message: '零服务费狙击交易包已广播。',
            },
          })
        );
      } catch (err) {
        const messageText = err instanceof Error ? err.message : '准备狙击交易失败。';
        message.error(messageText);
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      cost,
      desiredFeeRate,
      isolationFeeRate,
      mintAndSnipe,
      mintCount,
      mintFeeRate,
      optimizeFees,
      preview,
      snipeSweep,
      wallet,
      walletUtxos,
    ]
  );

  return (
    <form className="snipe-form" onSubmit={handleSubmit}>
      <fieldset className="snipe-fieldset">
        <legend>你要狙击什么？</legend>
        <div className="input-group">
          <input
            name="output"
            required
            autoComplete="off"
            autoFocus
            placeholder="铭文 ID 或符文 UTXO txid:vout"
            value={output}
            onChange={(event) => setOutput(event.target.value)}
          />
          <button type="button" disabled={loading} onClick={() => handleLoadOutput()}>
            <DownloadOutlined /> {loading ? '加载中' : '加载'}
          </button>
        </div>

        <div className="warning-text">
          <WarningOutlined /> 警告：不要尝试狙击 Alkanes，它们会被烧毁。
        </div>

        {preview?.magicEdenBuyer && (
          <div className="notice-text fuchsia">
            <ShopOutlined /> MagicEden 买家 {snipeSweep ? <strong>扫货中</strong> : null}
          </div>
        )}

        {preview?.magicPoolSniper && (
          <div className="notice-text violet">
            <strong>MagicPool 狙击者</strong>
          </div>
        )}
      </fieldset>

      {error ? <mark className="input-error">{error}</mark> : null}

      {loading && !preview ? (
        <div className="loading-panel">
          <span className="spinner" />
          正在加载内存池输出...
        </div>
      ) : null}

      {preview ? (
        <>
          <fieldset className="snipe-preview">
            <div className="preview-content">
              <div>
                <h4>
                  {preview.magicEdenUrl ? (
                    <a href={preview.magicEdenUrl} target="_blank" rel="noreferrer">
                      {preview.name}
                    </a>
                  ) : (
                    preview.name
                  )}
                </h4>
                {preview.collection ? <span className="txt-xsmall">{preview.collection}</span> : null}
              </div>
              {status ? <span className={`snipe-status ${status.winning ? 'good' : 'bad'}`}>{status.label}</span> : null}
              <div className="links">
                <a href={`${CONFIG.EXPLORER_TX_URL}/${preview.outspend.txid}`} target="_blank" rel="noreferrer">
                  {short(preview.outspend.txid ?? preview.outputTxid)}
                </a>{' '}
                | <span>{cost ? formatBtc(cost.price) : '...'}</span>
              </div>
            </div>
            <div className="preview-media">
              {preview.previewIsHtml ? (
                <iframe title={preview.name} loading="lazy" src={preview.previewUrl} />
              ) : (
                <img src={preview.previewUrl || fallbackPreview} alt={preview.name} />
              )}
            </div>
          </fieldset>

          <span className="snipe-container">
            {preview.snipeableIndexes.length > 1 ? (
              <fieldset>
                <label>
                  <input
                    type="checkbox"
                    checked={snipeSweep}
                    onChange={(event) => setSnipeSweep(event.target.checked)}
                  />{' '}
                  狙击原始交易中的全部 <span className="green">{preview.kind === 'rune' ? preview.runeName : preview.collection || preview.name}</span>
                </label>
              </fieldset>
            ) : null}

            {sweepItems.length ? (
              <div className="gallery-container">
                <div className="grid">
                  {sweepItems.map((item) => (
                    <div className="mini-card" key={item.id}>
                      <p>
                        <span>{item.label}</span>
                        <br />
                        <small>{item.price}</small>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <fieldset>
              <label>
                <input
                  type="checkbox"
                  checked={optimizeFees}
                  onChange={(event) => {
                    setOptimizeFees(event.target.checked);
                    if (event.target.checked && fees) setIsolationFeeRate(fees.fastestFee);
                  }}
                />{' '}
                <ThunderboltOutlined /> 优化狙击交易费率
              </label>
            </fieldset>

            {optimizeFees ? (
              <span className="sub-options">
                <fieldset>
                  <legend>隔离交易费率</legend>
                  <input
                    type="number"
                    min={1}
                    step={0.1}
                    value={isolationFeeRate ?? ''}
                    onChange={(event) => setIsolationFeeRate(Number(event.target.value))}
                  />
                </fieldset>
                <div className="snipe-fee-summary">
                  <span>
                    <strong>网络费</strong>：<span className="yellow">{cost ? formatFeeSummary(cost.isolationFees, rates) : '...'}</span>
                  </span>
                  <span title="优化模式会先把资产合并到一个输出里，隔离交易会再把它拆分出来。">
                    这是什么？
                  </span>
                </div>
                <hr />
              </span>
            ) : null}

            <fieldset>
              <label>
                <input
                  type="checkbox"
                  checked={mintAndSnipe}
                  onChange={(event) => {
                    setMintAndSnipe(event.target.checked);
                    if (event.target.checked && fees) {
                      setMintFeeRate(Math.min(CONFIG.UNCOMMON_GOODS_MINT_FEE_RATE, fees.fastestFee));
                    }
                  }}
                />{' '}
                串联 <i><strong>UNCOMMON*GOODS</strong></i> 铸造
              </label>
            </fieldset>

            {mintAndSnipe ? (
              <span className="sub-options">
                <fieldset>
                  <legend>铸造多少次？</legend>
                  <input
                    type="number"
                    min={1}
                    max={23}
                    step={1}
                    value={mintCount}
                    onChange={(event) => setMintCount(Math.max(1, Number(event.target.value)))}
                  />
                </fieldset>
                <fieldset>
                  <legend>铸造费率</legend>
                  <input
                    type="number"
                    min={1}
                    step={0.1}
                    value={mintFeeRate ?? ''}
                    onChange={(event) => setMintFeeRate(Number(event.target.value))}
                  />
                </fieldset>
                <div className="snipe-fee-summary">
                  <span>
                    <strong>铸造成本</strong>：{' '}
                    <span className="yellow">
                      {cost ? formatFeeSummary(cost.mintFees > 330n ? cost.mintFees - 330n : 0n, rates) : '...'}
                    </span>
                  </span>
                  <span>{cost?.mintUnitCost ? `${formatSats(cost.mintUnitCost)}/次` : '...'}</span>
                </div>
                <hr />
              </span>
            ) : null}

            <fieldset>
              <legend>狙击费率</legend>
              <input
                type="number"
                min={cost?.minFeeRate ?? 1}
                step={0.1}
                value={desiredFeeRate ?? ''}
                onChange={(event) => setDesiredFeeRate(Number(event.target.value))}
              />
            </fieldset>

            <div className="snipe-fee-summary">
              <span>
                <strong>网络费</strong>：<span className="pale">{cost ? formatFeeSummary(cost.networkFees, rates) : '...'}</span>
              </span>
              <span>
                最低：<span className="orange">{cost?.minFeeRate ?? '...'} 聪/vB</span>
              </span>
            </div>

            <hr />

            <fieldset>
              <legend>汇总</legend>
              <table className="summary-table">
                <tbody>
                  {cost?.effectiveUnitCost ? (
                    <tr>
                      <th className="green">有效单价</th>
                      <td>
                        <span className="green">{cost.effectiveUnitCost}</span>
                        {cost.effectiveUnitCostUSD ? <small>{cost.effectiveUnitCostUSD}</small> : null}
                      </td>
                    </tr>
                  ) : null}
                  <tr>
                    <th>价格</th>
                    <td>
                      <strong>{cost ? formatBtc(cost.price) : '...'}</strong>
                      <small>{cost ? formatUsd(cost.price, rates) : ''}</small>
                    </td>
                  </tr>
                  <tr>
                    <th>
                      总计
                      <small className="purple">无服务费</small>
                    </th>
                    <td>
                      <strong className="orange">{cost ? formatBtc(cost.total) : '...'}</strong>
                      <small>{cost ? formatUsd(cost.total, rates) : ''}</small>
                    </td>
                  </tr>
                  <tr>
                    <th>服务费</th>
                    <td>
                      <strong className="green">{cost ? formatSats(cost.serviceFees) : '0 聪'}</strong>
                      <small>所有人免费</small>
                    </td>
                  </tr>
                </tbody>
              </table>
            </fieldset>

            <div className="warning-text low">
              <WarningOutlined /> 警告：不支持狙击 Alkanes
            </div>

            <button className="snipe-button" type="submit" disabled={Boolean(isSubmitting || cost?.error)}>
              <AimOutlined /> {isSubmitting ? '狙击中...' : submitLabel}
            </button>

            {mintAndSnipe || optimizeFees ? (
              <div className="txt-xsmall center">
                你会看到 2 个独立钱包弹窗。<strong>确认第 2 个弹窗后会发布全部交易。</strong>
              </div>
            ) : null}

            <div className="txt-xsmall center no-service">
              当前版本<span className="green">零服务费</span>，只计算链上网络费。
            </div>
          </span>

          {confirmation ? <div className="confirmation-message">{confirmation}</div> : null}
        </>
      ) : null}
    </form>
  );
};

export default SnipeForm;
