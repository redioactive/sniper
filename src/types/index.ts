// ---------- Unisat wallet types ----------
export interface UnisatProvider {
  requestAccounts: () => Promise<string[]>;
  getAccounts: () => Promise<string[]>;
  getPublicKey: () => Promise<string>;
  getBalance: () => Promise<{ confirmed: number; unconfirmed: number; total: number }>;
  getNetwork: () => Promise<string>;
  getBitcoinUtxos?: () => Promise<Array<{ txid: string; vout: number; satoshis: number }>>;
  on: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener: (event: string, handler: (...args: unknown[]) => void) => void;
  signPsbt?: (
    psbt: string,
    options?: {
      autoFinalized?: boolean;
      toSignInputs?: Array<{ index: number; address: string }>;
    }
  ) => Promise<string>;
  signPsbts?: (
    psbts: string[],
    options?: Array<{
      autoFinalized?: boolean;
      toSignInputs?: Array<{ index: number; address: string }>;
    }>
  ) => Promise<string[]>;
  pushPsbt: (psbtHex: string) => Promise<string>;
  sendBitcoin: (toAddress: string, satoshis: number) => Promise<string>;
  signMessage: (message: string) => Promise<string>;
}

declare global {
  interface Window {
    unisat?: UnisatProvider;
    magicEden?: {
      bitcoin?: {
        connect: (request: string) => Promise<{ addresses?: WalletAddress[] }>;
        request?: (method: string, params: unknown) => Promise<unknown>;
        signTransaction?: (request: string) => Promise<{ psbtBase64: string; txId?: string }>;
        signPsbt?: (request: string) => Promise<{ psbtBase64: string; txId?: string }>;
        signMultipleTransactions?: (request: string) => Promise<Array<{ psbtBase64: string; txId?: string }>>;
      };
    };
    XverseProviders?: {
      BitcoinProvider?: {
        connect: (request: string) => Promise<{ addresses?: WalletAddress[] }>;
        request?: (method: string, params: unknown) => Promise<unknown>;
        signTransaction?: (request: string) => Promise<{ psbtBase64: string; txId?: string }>;
        signPsbt?: (request: string) => Promise<{ psbtBase64: string; txId?: string }>;
        signMultipleTransactions?: (request: string) => Promise<Array<{ psbtBase64: string; txId?: string }>>;
      };
    };
    BitcoinProvider?: {
      connect: (request: string) => Promise<{ addresses?: WalletAddress[] }>;
      request?: (method: string, params: unknown) => Promise<unknown>;
      signTransaction?: (request: string) => Promise<{ psbtBase64: string; txId?: string }>;
      signPsbt?: (request: string) => Promise<{ psbtBase64: string; txId?: string }>;
      signMultipleTransactions?: (request: string) => Promise<Array<{ psbtBase64: string; txId?: string }>>;
    };
    oyl?: {
      getAddresses: () => Promise<{
        nativeSegwit: { address: string; publicKey: string };
        taproot: { address: string; publicKey: string };
      }>;
      signPsbt?: (options: { psbt: string; broadcast: boolean; finalize: boolean }) => Promise<{ psbt: string }>;
      signPsbts?: (
        psbts: Array<{ psbt: string; broadcast: boolean; finalize: boolean }>
      ) => Promise<Array<{ psbt: string }>>;
    };
  }
}

// ---------- Rune / Ordinals types ----------
export interface RuneInfo {
  number: number;
  spacedRune: string;
  rune: string;
  supply: string;
  premine: string;
  terms?: {
    amount: number;
    cap: number;
    heightStart: number;
    heightEnd: number;
    mintCount: number;
  };
  startBlock?: number;
  endBlock?: number;
  mintable?: boolean;
}

export interface InscriptionInfo {
  id: string;
  number: number;
  address: string;
  content_type: string;
  content_length: number;
  satpoint: string;
  timestamp: number;
}

export interface MagicEdenToken {
  id?: string;
  tokenId: string;
  listed: boolean;
  listedAt: number;
  price?: number;
  priceDecimal: number;
  rarityRanking?: number;
  collectionName?: string;
  collection?: {
    name?: string;
    symbol?: string;
    imageURI?: string;
  };
  contentType?: string;
  contentURI?: string;
  meta?: {
    name?: string;
  };
}

export interface MagicEdenRune {
  rune: string;
  spacing: string;
  number: number;
  icon: string;
  imageURI?: string;
  totalMints: number;
  mintProgress: string;
  holders: number;
  transactions: number;
  volume: number;
  priceChange: number;
  floorPrice: number;
}

export interface UTXO {
  txid: string;
  vout: number;
  value: number;
  status: {
    confirmed: boolean;
    block_height: number;
    block_hash: string;
    block_time: number;
  };
}

export interface MempoolPrevout {
  scriptpubkey: string;
  scriptpubkey_address: string;
  scriptpubkey_type: string;
  value: number;
}

export interface MempoolVin {
  txid: string;
  vout: number;
  prevout: MempoolPrevout;
  sequence: number;
  witness?: string[];
}

export interface MempoolVout {
  scriptpubkey: string;
  scriptpubkey_address?: string;
  scriptpubkey_type: string;
  value: number;
}

export interface MempoolTx {
  txid: string;
  fee: number;
  weight: number;
  status: {
    confirmed: boolean;
    block_height?: number;
    block_hash?: string;
    block_time?: number;
  };
  vin: MempoolVin[];
  vout: MempoolVout[];
}

export interface MempoolAddressStats {
  address: string;
  chain_stats: {
    funded_txo_count: number;
    funded_txo_sum: number;
    spent_txo_count: number;
    spent_txo_sum: number;
    tx_count: number;
  };
  mempool_stats: {
    funded_txo_count: number;
    funded_txo_sum: number;
    spent_txo_count: number;
    spent_txo_sum: number;
    tx_count: number;
  };
}

export interface MempoolEntry {
  txid?: string;
  vsize: number;
  ancestorsize: number;
  ancestorcount: number;
  fees: {
    base?: number;
    modified?: number;
    ancestor: number;
    descendant?: number;
  };
}

export interface Outspend {
  spent: boolean;
  txid?: string;
  vin?: number;
  status?: {
    confirmed: boolean;
    block_height?: number;
    block_hash?: string;
    block_time?: number;
  };
}

export interface OrdOutput {
  address?: string;
  indexed?: boolean;
  inscriptions?: string[];
  outpoint?: string;
  runes?: Record<string, { amount: number | string; divisibility: number; symbol?: string }>;
  sat_ranges?: number[][];
  spent?: boolean;
  transaction?: string;
  value: number;
}

export interface OrdTxInput {
  previous_output: string;
  witness?: string[];
}

export interface OrdTxOutput {
  address?: string;
  amount: number;
  script_pubkey?: string;
}

export interface OrdTx {
  transaction: {
    input: OrdTxInput[];
    output: OrdTxOutput[];
  };
}

export interface FeeRate {
  fastestFee: number;
  halfHourFee: number;
  hourFee: number;
  economyFee: number;
  minimumFee: number;
}

export interface ExchangeRates {
  USD: number;
}

export interface WalletAddress {
  type: string;
  address: string;
  publicKey: string;
  purpose?: 'payment' | 'ordinals';
}

export interface WalletProfile {
  provider: WalletProviderId;
  displayName: string;
  addresses: WalletAddress[];
}

export type WalletProviderId = 'unisat' | 'xverse' | 'magiceden' | 'oyl';

export interface WalletRuntime {
  profile: WalletProfile;
  paymentAddress: WalletAddress;
  ordinalAddress: WalletAddress;
}

export interface SnipeOutput {
  address: string;
  value: number;
  sats: number;
  runes?: Record<string, { amount: string }>;
  inscriptions?: string[];
}

export interface BatchInfo {
  minted: number;
  total: number;
  txids: string[];
}

export interface ConfirmationMessage {
  title: string;
  description: string;
  txid?: string;
}
