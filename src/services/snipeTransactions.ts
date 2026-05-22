import {
  Address,
  NETWORK,
  OutScript,
  Transaction,
  p2pkh,
  p2sh,
  p2tr,
  p2wpkh,
} from '@scure/btc-signer';
import { base64, hex } from '@scure/base';
import { CONFIG } from '../config';
import { api } from './api';
import type { MempoolTx, UTXO, WalletAddress, WalletRuntime } from '../types';

type SnipeKind = 'rune' | 'inscription';
export type SignInputs = Record<string, number[]>;

interface SnipePreviewLike {
  kind: SnipeKind;
  originalTx: MempoolTx;
  relatedTxs: MempoolTx[];
  targetVin: number;
  snipeableIndexes: number[];
  runeAmount?: number;
  outspend: {
    txid?: string;
  };
}

interface SnipeCostLike {
  minFeeRate: number;
  networkFees: bigint;
  isolationFees: bigint;
  mintFees: bigint;
}

interface ExecuteSnipePackageArgs {
  preview: SnipePreviewLike;
  wallet: WalletRuntime;
  walletUtxos: UTXO[];
  cost: SnipeCostLike;
  sweep: boolean;
  optimizeFees: boolean;
  desiredFeeRate: number;
  isolationFeeRate: number | null;
  mintAndSnipe: boolean;
  mintCount: number;
  mintFeeRate: number | null;
}

interface SnipePlan {
  indexes: number[];
  selectedUtxos: UTXO[];
  bumpUtxos: UTXO[];
  bumpValue: bigint;
  price: bigint;
  inputAvailable: bigint;
  snipeInputValue: bigint;
  satsRequired: bigint;
  networkFees: bigint;
  isolationFees: bigint;
  mintFees: bigint;
  feeRate: number;
}

export interface WalletScripts {
  script: Uint8Array;
  redeemScript?: Uint8Array;
  witnessScript?: Uint8Array;
  tapInternalKey?: Uint8Array;
}

export interface SignedPsbt {
  psbtBase64: string;
}

export interface PsbtToSign {
  psbtBase64: string;
  inputsToSign: Array<{ address: string; signingIndexes: number[] }>;
}

export interface SnipeExecutionResult {
  txids: string[];
  firstTxid: string;
  broadcastResult: unknown;
}

const RBF_SEQUENCE = 0xfffffffd;
export const TX_OPTS = {
  allowUnknownOutputs: true,
  allowUnknownInputs: true,
  allowLegacyWitnessUtxo: true,
};

const sats = (value: number | bigint | undefined) => BigInt(value ?? 0);

const asSats = (value: bigint | number | undefined) => BigInt(value ?? 0);

export const addressInputSize = (address?: string) => {
  if (!address) return 57.5;
  if (address.startsWith('1')) return 148;
  if (address.startsWith('3')) return 91;
  if (address.startsWith('bc1q')) return 67.75;
  if (address.startsWith('bc1p')) return 57.5;
  return 57.5;
};

export const addressOutputSize = (address?: string) => {
  if (!address) return 43;
  if (address.startsWith('1')) return 34;
  if (address.startsWith('3')) return 32;
  if (address.startsWith('bc1q')) return 31;
  if (address.startsWith('bc1p')) return 43;
  return 43;
};

const activeIndexesFor = (preview: SnipePreviewLike, sweep: boolean) => {
  if (sweep && preview.snipeableIndexes.length > 1) return preview.snipeableIndexes;
  return [preview.targetVin];
};

const sumOriginalPrice = (preview: SnipePreviewLike, indexes: number[]) =>
  indexes.reduce((sum, index) => sum + sats(preview.originalTx.vout[index]?.value), 0n);

const sumInputValue = (preview: SnipePreviewLike, indexes: number[]) =>
  indexes.reduce((sum, index) => sum + sats(preview.originalTx.vin[index]?.prevout?.value), 0n);

const outputAddressFor = (preview: SnipePreviewLike, index: number) => {
  const address = preview.originalTx.vout[index]?.scriptpubkey_address;
  if (!address) throw new Error(`原始输出 #${index} 缺少输出地址。`);
  return address;
};

const previousInputFor = (preview: SnipePreviewLike, index: number) => {
  const input = preview.originalTx.vin[index];
  if (!input?.prevout?.scriptpubkey) throw new Error(`输入 #${index} 缺少前序输出脚本。`);
  return input;
};

const estimateBaseTxSize = (
  preview: SnipePreviewLike,
  wallet: WalletRuntime,
  sweep: boolean,
  optimizeFees: boolean,
  mintAndSnipe: boolean
) => {
  const indexes = activeIndexesFor(preview, sweep);
  const paymentAddress = wallet.paymentAddress.address;
  const ordinalAddress = wallet.ordinalAddress.address;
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
    const inputAddress = preview.originalTx.vin[index]?.prevout?.scriptpubkey_address;
    const outputAddress = preview.originalTx.vout[index]?.scriptpubkey_address;
    size += addressInputSize(inputAddress) + 0.25;
    size += addressOutputSize(outputAddress);
  }

  return size;
};

const choosePlan = ({
  preview,
  wallet,
  walletUtxos,
  cost,
  sweep,
  optimizeFees,
  desiredFeeRate,
  mintAndSnipe,
}: ExecuteSnipePackageArgs): SnipePlan => {
  const indexes = activeIndexesFor(preview, sweep);
  const price = sumOriginalPrice(preview, indexes);
  const totalInputValue = sumInputValue(preview, indexes);
  const inputAvailable = preview.kind === 'rune' ? totalInputValue - BigInt(CONFIG.TAPROOT_DUST_LIMIT) : 0n;
  const requiredBumps =
    preview.kind === 'rune' ? 0 : optimizeFees ? 1 : indexes.length > 1 ? indexes.length + 1 : 2;
  const bumpUtxos = walletUtxos
    .filter((utxo) => utxo.value >= CONFIG.MIN_BUMP_UTXO_SIZE && utxo.value <= CONFIG.MAX_BUMP_UTXO_SIZE)
    .sort((a, b) => a.value - b.value)
    .slice(0, requiredBumps);

  if (requiredBumps > bumpUtxos.length) {
    throw new Error('缺少补费 UTXO。请尝试优化模式，或先在 MagicEden 准备钱包。');
  }

  const bumpValue = bumpUtxos.reduce((sum, utxo) => sum + sats(utxo.value), 0n);
  const feeRate = Math.max(desiredFeeRate || 0, cost.minFeeRate);
  const baseTxSize = estimateBaseTxSize(preview, wallet, sweep, optimizeFees, mintAndSnipe);
  const paymentInput = addressInputSize(wallet.paymentAddress.address);
  const baseSatsRequired =
    price - inputAvailable + cost.mintFees + cost.isolationFees + BigInt(CONFIG.SERVICE_FEE_SATS) + bumpValue;
  const selectedUtxos: UTXO[] = [];
  const spendableUtxos = walletUtxos
    .filter((utxo) => utxo.value > CONFIG.MAX_BUMP_UTXO_SIZE)
    .sort((a, b) => b.value - a.value);

  let selectedValue = 0n;
  let networkFees = 0n;
  let satsRequired = baseSatsRequired;
  for (const utxo of spendableUtxos) {
    selectedUtxos.push(utxo);
    selectedValue += sats(utxo.value);
    networkFees = BigInt(Math.ceil((baseTxSize + paymentInput * selectedUtxos.length) * feeRate));
    satsRequired = baseSatsRequired + networkFees;
    if (selectedValue >= satsRequired) break;
  }

  if (!selectedUtxos.length || selectedValue < satsRequired) {
    throw new Error('余额不足：没有足够的 UTXO 覆盖成本。');
  }

  return {
    indexes,
    selectedUtxos,
    bumpUtxos,
    bumpValue,
    price,
    inputAvailable,
    snipeInputValue: totalInputValue,
    satsRequired,
    networkFees,
    isolationFees: cost.isolationFees,
    mintFees: cost.mintFees,
    feeRate,
  };
};

const publicKeyBytes = (address: WalletAddress) => {
  if (!address.publicKey) throw new Error(`${address.address} 缺少公钥，请重新连接钱包。`);
  const bytes = hex.decode(address.publicKey);
  if (address.address.startsWith('bc1p') && bytes.length === 33) return bytes.slice(1);
  return bytes;
};

export const scriptsForAddress = (address: WalletAddress): WalletScripts => {
  const pubKey = publicKeyBytes(address);
  if (address.address.startsWith('bc1p')) {
    const internalKey = pubKey.length === 33 ? pubKey.slice(1) : pubKey;
    const descriptor = p2tr(internalKey, undefined, NETWORK);
    return { script: descriptor.script, tapInternalKey: internalKey };
  }

  if (address.address.startsWith('bc1q')) {
    const descriptor = p2wpkh(pubKey, NETWORK);
    return { script: descriptor.script };
  }

  if (address.address.startsWith('3')) {
    const descriptor = p2sh(p2wpkh(pubKey, NETWORK), NETWORK);
    return {
      script: descriptor.script,
      redeemScript: descriptor.redeemScript,
    };
  }

  if (address.address.startsWith('1')) {
    const descriptor = p2pkh(pubKey, NETWORK);
    return { script: descriptor.script };
  }

  const decoded = Address(NETWORK).decode(address.address);
  if (!decoded) throw new Error(`不支持的地址：${address.address}。`);
  return { script: OutScript.encode(decoded) };
};

export const walletInput = (
  address: WalletAddress,
  utxo: { txid: string; vout: number; value: number | bigint }
) => {
  const scripts = scriptsForAddress(address);
  return {
    txid: utxo.txid,
    index: utxo.vout,
    witnessUtxo: { script: scripts.script, amount: sats(utxo.value) },
    redeemScript: scripts.redeemScript,
    witnessScript: scripts.witnessScript,
    tapInternalKey: scripts.tapInternalKey,
    sequence: RBF_SEQUENCE,
  };
};

export const addWalletInput = (
  tx: Transaction,
  address: WalletAddress,
  utxo: { txid: string; vout: number; value: number | bigint }
) => tx.addInput(walletInput(address, utxo));

const addSnipeInput = (
  tx: Transaction,
  preview: SnipePreviewLike,
  originalRaw: Transaction,
  originalIndex: number
) => {
  const input = previousInputFor(preview, originalIndex);
  const rawInput = originalRaw.getInput(originalIndex);
  return tx.addInput({
    txid: input.txid,
    index: rawInput.index ?? input.vout,
    witnessUtxo: {
      script: hex.decode(input.prevout.scriptpubkey),
      amount: sats(input.prevout.value),
    },
    sequence: rawInput.sequence ?? input.sequence,
  });
};

const buildSignInputs = (address: string, indexes: number[]): SignInputs => ({ [address]: indexes });

const toInputsToSign = (signInputs: SignInputs) =>
  Object.entries(signInputs).map(([address, signingIndexes]) => ({ address, signingIndexes }));

const toUnisatSignInputs = (signInputs: SignInputs) =>
  Object.entries(signInputs).flatMap(([address, indexes]) => indexes.map((index) => ({ index, address })));

const encodeBase64Url = (value: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const createUnsecuredToken = (payload: unknown) =>
  `${encodeBase64Url({ typ: 'JWT', alg: 'none' })}.${encodeBase64Url(payload)}.`;

const maybeHexToBase64 = (value: string) =>
  /^[0-9a-fA-F]+$/.test(value) && value.length % 2 === 0 ? base64.encode(hex.decode(value)) : value;

const getXverseProvider = () => window.XverseProviders?.BitcoinProvider ?? window.BitcoinProvider;

const normalizePsbtResponse = (response: unknown): SignedPsbt => {
  const data = response as {
    psbtBase64?: string;
    psbt?: string;
    result?: {
      psbtBase64?: string;
      psbt?: string;
    };
  };
  const psbt = data.psbtBase64 ?? data.psbt ?? data.result?.psbtBase64 ?? data.result?.psbt;
  if (!psbt) throw new Error('钱包没有返回已签名的 PSBT。');
  return { psbtBase64: maybeHexToBase64(psbt) };
};

const signPsbtWithTokenProvider = async (
  provider: {
    signTransaction?: (request: string) => Promise<unknown>;
    signPsbt?: (request: string) => Promise<unknown>;
  },
  psbt: Uint8Array,
  signInputs: SignInputs
) => {
  const payload = {
    network: { type: 'Mainnet' },
    psbtBase64: base64.encode(psbt),
    broadcast: false,
    inputsToSign: toInputsToSign(signInputs),
  };
  const request = createUnsecuredToken(payload);
  if (provider.signTransaction) return normalizePsbtResponse(await provider.signTransaction(request));
  if (provider.signPsbt) return normalizePsbtResponse(await provider.signPsbt(request));
  throw new Error('钱包没有提供 PSBT 签名方法。');
};

export const signPsbt = async (wallet: WalletRuntime, psbt: Uint8Array, signInputs: SignInputs): Promise<SignedPsbt> => {
  if (wallet.profile.provider === 'unisat') {
    const unisat = window.unisat;
    if (!unisat?.signPsbt) throw new Error('Unisat 的 signPsbt 不可用。');
    const signed = await unisat.signPsbt(hex.encode(psbt), {
      autoFinalized: false,
      toSignInputs: toUnisatSignInputs(signInputs),
    });
    return { psbtBase64: base64.encode(hex.decode(signed)) };
  }

  if (wallet.profile.provider === 'oyl') {
    const oyl = window.oyl;
    if (!oyl?.signPsbt) throw new Error('Oyl 的 signPsbt 不可用。');
    const signed = await oyl.signPsbt({ psbt: hex.encode(psbt), broadcast: false, finalize: false });
    return { psbtBase64: base64.encode(hex.decode(signed.psbt)) };
  }

  if (wallet.profile.provider === 'magiceden') {
    const provider = window.magicEden?.bitcoin;
    if (!provider) throw new Error('Magic Eden 钱包不可用。');
    return signPsbtWithTokenProvider(provider, psbt, signInputs);
  }

  const provider = getXverseProvider();
  if (!provider) throw new Error('Xverse 钱包不可用。');
  if (provider.request) {
    const response = await provider.request('signPsbt', {
      psbt: base64.encode(psbt),
      broadcast: false,
      signInputs,
    });
    return normalizePsbtResponse(response);
  }
  return signPsbtWithTokenProvider(provider, psbt, signInputs);
};

export const signMultiplePsbts = async (wallet: WalletRuntime, entries: PsbtToSign[]): Promise<SignedPsbt[]> => {
  if (!entries.length) return [];

  if (wallet.profile.provider === 'unisat' && window.unisat?.signPsbts) {
    const signed = await window.unisat.signPsbts(
      entries.map((entry) => hex.encode(base64.decode(entry.psbtBase64))),
      entries.map((entry) => ({
        autoFinalized: false,
        toSignInputs: toUnisatSignInputs(
          Object.fromEntries(entry.inputsToSign.map((input) => [input.address, input.signingIndexes]))
        ),
      }))
    );
    return signed.map((psbtHex) => ({ psbtBase64: base64.encode(hex.decode(psbtHex)) }));
  }

  if (wallet.profile.provider === 'oyl' && window.oyl?.signPsbts) {
    const signed = await window.oyl.signPsbts(
      entries.map((entry) => ({
        psbt: hex.encode(base64.decode(entry.psbtBase64)),
        broadcast: false,
        finalize: false,
      }))
    );
    return signed.map((item) => ({ psbtBase64: base64.encode(hex.decode(item.psbt)) }));
  }

  const provider = wallet.profile.provider === 'magiceden' ? window.magicEden?.bitcoin : getXverseProvider();
  if (provider?.signMultipleTransactions) {
    const request = createUnsecuredToken({
      network: { type: 'Mainnet' },
      message: `RUNE BLASTING ${entries.length} TXs`,
      psbts: entries,
    });
    const signed = await provider.signMultipleTransactions(request);
    return signed.map((item) => ({ psbtBase64: item.psbtBase64 }));
  }

  const signed: SignedPsbt[] = [];
  for (const entry of entries) {
    const signInputs = Object.fromEntries(entry.inputsToSign.map((input) => [input.address, input.signingIndexes]));
    signed.push(await signPsbt(wallet, base64.decode(entry.psbtBase64), signInputs));
  }
  return signed;
};

const isFinalInput = (input: ReturnType<Transaction['getInput']>) =>
  Boolean(input.finalScriptWitness?.length || input.finalScriptSig?.length);

export const finalizeInputs = (tx: Transaction, indexes: number[]) => {
  for (const index of indexes) {
    if (!isFinalInput(tx.getInput(index))) tx.finalizeIdx(index);
  }
};

const copyOriginalWitness = (
  signedTx: Transaction,
  signedInputIndex: number,
  originalRaw: Transaction,
  originalInputIndex: number
) => {
  const originalInput = originalRaw.getInput(originalInputIndex);
  if (!originalInput.finalScriptWitness?.length && !originalInput.finalScriptSig?.length) {
    throw new Error(`原始输入 #${originalInputIndex} 没有可复用的最终见证数据。`);
  }
  signedTx.updateInput(
    signedInputIndex,
    {
      finalScriptSig: originalInput.finalScriptSig,
      finalScriptWitness: originalInput.finalScriptWitness,
    },
    true
  );
};

export const ensureFinal = (tx: Transaction) => {
  if (!tx.isFinal) throw new Error('钱包返回的 PSBT 仍包含未完成签名的输入。');
};

const prepareRuneSnipe = async (
  preview: SnipePreviewLike,
  wallet: WalletRuntime,
  plan: SnipePlan,
  originalRaw: Transaction,
  optimizeFees: boolean,
  mintAndSnipe: boolean
) => {
  const tx = new Transaction(TX_OPTS);
  const paymentInputs: number[] = [];
  let inputValue = 0n;

  const firstInput = addWalletInput(tx, wallet.paymentAddress, plan.selectedUtxos[0]);
  paymentInputs.push(firstInput);
  inputValue += sats(plan.selectedUtxos[0].value);

  const snipeInputMap = plan.indexes.map((originalIndex) => ({
    originalIndex,
    signedIndex: addSnipeInput(tx, preview, originalRaw, originalIndex),
  }));

  for (const utxo of plan.selectedUtxos.slice(1)) {
    const inputIndex = addWalletInput(tx, wallet.paymentAddress, utxo);
    paymentInputs.push(inputIndex);
    inputValue += sats(utxo.value);
  }

  if (optimizeFees) {
    let combinedChangeAmount =
      inputValue + asSats(CONFIG.TAPROOT_DUST_LIMIT) - plan.satsRequired + plan.isolationFees;
    if (mintAndSnipe) combinedChangeAmount += plan.mintFees;
    tx.addOutputAddress(wallet.ordinalAddress.address, combinedChangeAmount, NETWORK);
    for (const index of plan.indexes) {
      tx.addOutputAddress(outputAddressFor(preview, index), asSats(preview.originalTx.vout[index]?.value), NETWORK);
    }
  } else {
    tx.addOutputAddress(wallet.ordinalAddress.address, asSats(CONFIG.TAPROOT_DUST_LIMIT), NETWORK);
    for (const index of plan.indexes) {
      tx.addOutputAddress(outputAddressFor(preview, index), asSats(preview.originalTx.vout[index]?.value), NETWORK);
    }
    const changeAmount = inputValue - plan.satsRequired;
    if (changeAmount >= BigInt(CONFIG.PADDING)) tx.addOutputAddress(wallet.paymentAddress.address, changeAmount, NETWORK);
    if (mintAndSnipe) tx.addOutputAddress(wallet.ordinalAddress.address, plan.mintFees, NETWORK);
  }

  const signed = await signPsbt(wallet, tx.toPSBT(0), buildSignInputs(wallet.paymentAddress.address, paymentInputs));
  const signedTx = Transaction.fromPSBT(base64.decode(signed.psbtBase64), TX_OPTS);
  for (const item of snipeInputMap) copyOriginalWitness(signedTx, item.signedIndex, originalRaw, item.originalIndex);
  finalizeInputs(signedTx, paymentInputs);
  ensureFinal(signedTx);
  return signedTx;
};

const prepareInscriptionSnipe = async (
  preview: SnipePreviewLike,
  wallet: WalletRuntime,
  plan: SnipePlan,
  originalRaw: Transaction,
  optimizeFees: boolean,
  mintAndSnipe: boolean
) => {
  const tx = new Transaction(TX_OPTS);
  const paymentInputs: number[] = [];
  let inputValue = 0n;

  for (const utxo of plan.bumpUtxos) {
    paymentInputs.push(addWalletInput(tx, wallet.paymentAddress, utxo));
  }

  const snipeInputMap = plan.indexes.map((originalIndex) => ({
    originalIndex,
    signedIndex: addSnipeInput(tx, preview, originalRaw, originalIndex),
  }));

  for (const utxo of plan.selectedUtxos) {
    const inputIndex = addWalletInput(tx, wallet.paymentAddress, utxo);
    paymentInputs.push(inputIndex);
    inputValue += sats(utxo.value);
  }

  if (optimizeFees) {
    const combinedChangeAmount =
      plan.bumpValue + inputValue + plan.snipeInputValue - plan.price - plan.networkFees;
    tx.addOutputAddress(wallet.ordinalAddress.address, combinedChangeAmount, NETWORK);
    for (const index of plan.indexes) {
      tx.addOutputAddress(outputAddressFor(preview, index), sats(preview.originalTx.vout[index]?.value), NETWORK);
    }
  } else {
    tx.addOutputAddress(wallet.paymentAddress.address, plan.bumpValue, NETWORK);
    for (const index of plan.indexes) {
      tx.addOutputAddress(wallet.ordinalAddress.address, sats(preview.originalTx.vin[index]?.prevout?.value), NETWORK);
    }
    for (const index of plan.indexes) {
      tx.addOutputAddress(outputAddressFor(preview, index), sats(preview.originalTx.vout[index]?.value), NETWORK);
    }
    for (const bump of plan.bumpUtxos) tx.addOutputAddress(wallet.paymentAddress.address, sats(bump.value), NETWORK);
    const changeAmount = inputValue - plan.satsRequired;
    if (changeAmount >= BigInt(CONFIG.PADDING)) tx.addOutputAddress(wallet.paymentAddress.address, changeAmount, NETWORK);
    if (mintAndSnipe) tx.addOutputAddress(wallet.ordinalAddress.address, plan.mintFees, NETWORK);
  }

  const signed = await signPsbt(wallet, tx.toPSBT(0), buildSignInputs(wallet.paymentAddress.address, paymentInputs));
  const signedTx = Transaction.fromPSBT(base64.decode(signed.psbtBase64), TX_OPTS);
  for (const item of snipeInputMap) copyOriginalWitness(signedTx, item.signedIndex, originalRaw, item.originalIndex);
  finalizeInputs(signedTx, paymentInputs);
  ensureFinal(signedTx);
  return signedTx;
};

const prepareIsolationTx = async (
  preview: SnipePreviewLike,
  wallet: WalletRuntime,
  plan: SnipePlan,
  firstTxSigned: Transaction,
  mintAndSnipe: boolean
) => {
  const tx = new Transaction(TX_OPTS);
  const firstOutput = firstTxSigned.getOutput(0);
  if (firstOutput.amount === undefined) throw new Error('隔离交易缺少输出金额。');
  addWalletInput(tx, wallet.ordinalAddress, {
    txid: firstTxSigned.id,
    vout: 0,
    value: firstOutput.amount,
  });

  if (preview.kind === 'rune') {
    tx.addOutputAddress(wallet.ordinalAddress.address, asSats(CONFIG.TAPROOT_DUST_LIMIT), NETWORK);
    const changeAmount =
      firstOutput.amount - asSats(CONFIG.TAPROOT_DUST_LIMIT) - plan.mintFees - plan.isolationFees;
    if (changeAmount >= BigInt(CONFIG.PADDING)) tx.addOutputAddress(wallet.paymentAddress.address, changeAmount, NETWORK);
    if (mintAndSnipe) tx.addOutputAddress(wallet.ordinalAddress.address, plan.mintFees, NETWORK);
  } else {
    tx.addOutputAddress(wallet.paymentAddress.address, plan.bumpValue, NETWORK);
    for (const index of plan.indexes) {
      tx.addOutputAddress(wallet.ordinalAddress.address, asSats(preview.originalTx.vin[index]?.prevout?.value), NETWORK);
    }
    const changeAmount = firstOutput.amount - plan.bumpValue - plan.snipeInputValue - plan.mintFees - plan.isolationFees;
    if (changeAmount >= BigInt(CONFIG.PADDING)) tx.addOutputAddress(wallet.paymentAddress.address, changeAmount, NETWORK);
    if (mintAndSnipe) tx.addOutputAddress(wallet.ordinalAddress.address, plan.mintFees, NETWORK);
  }

  const signed = await signPsbt(wallet, tx.toPSBT(0), buildSignInputs(wallet.ordinalAddress.address, [0]));
  const signedTx = Transaction.fromPSBT(base64.decode(signed.psbtBase64), TX_OPTS);
  finalizeInputs(signedTx, [0]);
  ensureFinal(signedTx);
  return signedTx;
};

const prepareMintTxs = async (
  wallet: WalletRuntime,
  fundingTx: Transaction,
  mintCount: number,
  mintFeeRate: number
) => {
  const psbts: PsbtToSign[] = [];
  let previousTxid = fundingTx.id;
  let previousVout = fundingTx.outputsLength - 1;
  let previousOutputValue = asSats(fundingTx.getOutput(previousVout).amount);

  for (let index = 0; index < mintCount; index += 1) {
    const tx = new Transaction(TX_OPTS);
    addWalletInput(tx, wallet.ordinalAddress, {
      txid: previousTxid,
      vout: previousVout,
      value: previousOutputValue,
    });
    const fee = BigInt(Math.ceil(mintFeeRate * 127));
    const outputValue = previousOutputValue - fee;
    if (outputValue < BigInt(CONFIG.TAPROOT_DUST_LIMIT)) {
      throw new Error('铸造链没有足够的聪支付请求的费率。');
    }
    tx.addOutput({ script: hex.decode(CONFIG.UNCOMMON_GOODS_OP_RETURN), amount: 0n });
    tx.addOutputAddress(
      wallet.ordinalAddress.address,
      index === mintCount - 1 ? asSats(CONFIG.TAPROOT_DUST_LIMIT) : outputValue,
      NETWORK
    );

    const unsignedId = tx.id;
    previousTxid = unsignedId;
    previousVout = 1;
    previousOutputValue = outputValue;
    psbts.push({
      psbtBase64: base64.encode(tx.toPSBT(0)),
      inputsToSign: [{ address: wallet.ordinalAddress.address, signingIndexes: [0] }],
    });
  }

  const signed = await signMultiplePsbts(wallet, psbts);
  return signed.map((entry) => {
    const tx = Transaction.fromPSBT(base64.decode(entry.psbtBase64), TX_OPTS);
    finalizeInputs(tx, [0]);
    ensureFinal(tx);
    return tx;
  });
};

export const executeSnipePackage = async (args: ExecuteSnipePackageArgs): Promise<SnipeExecutionResult> => {
  if (!args.preview.outspend.txid) throw new Error('找不到要替换的内存池交易。');
  if (CONFIG.SERVICE_FEE_SATS !== 0 || CONFIG.SERVICE_FEE_PERCENT !== 0) {
    throw new Error('当前版本必须保持零服务费。');
  }

  const plan = choosePlan(args);
  const originalHex = await api.getTransactionHex(args.preview.outspend.txid);
  const originalRaw = Transaction.fromRaw(hex.decode(originalHex), TX_OPTS);
  const signedTransactions: Transaction[] = [];

  const firstTx =
    args.preview.kind === 'rune'
      ? await prepareRuneSnipe(
          args.preview,
          args.wallet,
          plan,
          originalRaw,
          args.optimizeFees,
          args.mintAndSnipe
        )
      : await prepareInscriptionSnipe(
          args.preview,
          args.wallet,
          plan,
          originalRaw,
          args.optimizeFees,
          args.mintAndSnipe
        );
  signedTransactions.push(firstTx);

  let mintFundingTx = firstTx;
  if (args.optimizeFees) {
    mintFundingTx = await prepareIsolationTx(args.preview, args.wallet, plan, firstTx, args.mintAndSnipe);
    signedTransactions.push(mintFundingTx);
  }

  if (args.mintAndSnipe) {
    if (!args.mintFeeRate) throw new Error('缺少铸造费率。');
    signedTransactions.push(...(await prepareMintTxs(args.wallet, mintFundingTx, args.mintCount, args.mintFeeRate)));
  }

  const txHexes = signedTransactions.map((tx) => tx.hex);
  const broadcastResult = await api.pushTransactions(txHexes);
  const txids = signedTransactions.map((tx) => tx.id);
  return {
    txids,
    firstTxid: txids[0],
    broadcastResult,
  };
};
