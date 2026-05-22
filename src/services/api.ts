import { CONFIG } from '../config';
import type {
  RuneInfo,
  InscriptionInfo,
  MagicEdenToken,
  MagicEdenRune,
  UTXO,
  FeeRate,
  ExchangeRates,
  MempoolAddressStats,
  MempoolEntry,
  MempoolTx,
  OrdOutput,
  OrdTx,
  Outspend,
} from '../types';

async function fetchWithRetry<T>(url: string, retries = 2, timeout = 5000): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeoutId);
      if (!response.ok) throw new Error(`请求失败：HTTP ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;
      if (attempt === retries) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`请求失败：${url}`);
}

export const api = {
  // Fetch exchange rates
  async getExchangeRates(): Promise<ExchangeRates> {
    return fetchWithRetry<ExchangeRates>(`${CONFIG.PRICES_API_URL}`);
  },

  // Fetch recommended fees
  async getFees(): Promise<FeeRate> {
    return fetchWithRetry<FeeRate>(`${CONFIG.FEES_API_URL}`);
  },

  // Fetch rune info by name
  async getRuneInfo(runeName: string): Promise<RuneInfo> {
    return fetchWithRetry<RuneInfo>(`${CONFIG.ORD_API_URL}/rune/${encodeURIComponent(runeName.toUpperCase())}`);
  },

  // Fetch inscription info
  async getInscription(inscriptionId: string): Promise<InscriptionInfo> {
    return fetchWithRetry<InscriptionInfo>(`${CONFIG.ORD_API_URL}/inscription/${inscriptionId}`);
  },

  // Fetch output info (rune/inscription at a UTXO)
  async getOutput(txid: string, vout: number): Promise<OrdOutput> {
    return fetchWithRetry<OrdOutput>(`${CONFIG.ORD_API_URL}/output/${txid}:${vout}`);
  },

  // Fetch transaction from mempool
  async getTransaction(txid: string): Promise<MempoolTx> {
    return fetchWithRetry<MempoolTx>(`${CONFIG.MEMPOOL_API_PREFIX}/tx/${txid}`);
  },

  // Fetch raw transaction hex
  async getTransactionHex(txid: string): Promise<string> {
    const response = await fetch(`${CONFIG.MEMPOOL_API_PREFIX}/tx/${txid}/hex`);
    return await response.text();
  },

  // Fetch UTXOs for an address
  async getUTXOs(address: string): Promise<UTXO[]> {
    return fetchWithRetry<UTXO[]>(`${CONFIG.MEMPOOL_API_PREFIX}/address/${address}/utxo`);
  },

  async getAddressStats(address: string): Promise<MempoolAddressStats> {
    return fetchWithRetry<MempoolAddressStats>(`${CONFIG.MEMPOOL_API_PREFIX}/address/${address}`);
  },

  async getAddressMempoolTransactions(address: string, maxTxs = 2000): Promise<MempoolTx[]> {
    return fetchWithRetry<MempoolTx[]>(
      `${CONFIG.MEMPOOL_API_PREFIX}/address/${address}/txs/mempool?max_txs=${maxTxs}`
    );
  },

  async getAddressChainTransactions(address: string, afterTxid?: string, maxTxs = 1000): Promise<MempoolTx[]> {
    const cursor = afterTxid ? `/${afterTxid}` : '';
    return fetchWithRetry<MempoolTx[]>(
      `${CONFIG.MEMPOOL_API_PREFIX}/address/${address}/txs/chain${cursor}?max_txs=${maxTxs}`
    );
  },

  // Fetch outspend status
  async getOutspend(txid: string, vout: number): Promise<Outspend> {
    return fetchWithRetry<Outspend>(`${CONFIG.MEMPOOL_API_PREFIX}/tx/${txid}/outspend/${vout}`);
  },

  async getOutspends(txid: string): Promise<Outspend[]> {
    return fetchWithRetry<Outspend[]>(`${CONFIG.MEMPOOL_API_PREFIX}/tx/${txid}/outspends`);
  },

  async getOrdTransaction(txid: string): Promise<OrdTx> {
    return fetchWithRetry<OrdTx>(`${CONFIG.ORD_API_URL}/tx/${txid}`);
  },

  async getMempoolEntry(txid: string): Promise<MempoolEntry> {
    return fetchWithRetry<MempoolEntry>(`${CONFIG.ORD_API_URL}/tx/mempool/${txid}`);
  },

  // Fetch Magic Eden token data
  async getMagicEdenTokens(tokenIds: string): Promise<{ tokens: MagicEdenToken[] }> {
    return fetchWithRetry<{ tokens: MagicEdenToken[] }>(`${CONFIG.MAGIC_EDEN_API_URL}/tokens?tokenIds=${tokenIds}`);
  },

  // Fetch Magic Eden rune data
  async getMagicEdenRune(runeName: string): Promise<MagicEdenRune> {
    return fetchWithRetry<MagicEdenRune>(`${CONFIG.MAGIC_EDEN_API_URL}/rune/${runeName}`);
  },

  // Fetch hot mints
  async getHotMints(): Promise<unknown[]> {
    return fetchWithRetry<unknown[]>(`${CONFIG.HOT_MINTS_API_URL}`);
  },

  // Fetch holder credits
  async getHolderCredits(): Promise<Record<string, number>> {
    return fetchWithRetry<Record<string, number>>(`${CONFIG.HOLDER_CREDITS_API_URL}`);
  },

  // Post transaction to mempool
  async broadcastTransaction(txHex: string): Promise<string> {
    const response = await fetch(`${CONFIG.MEMPOOL_API_PREFIX}/tx`, {
      method: 'POST',
      body: txHex,
    });
    if (!response.ok) throw new Error(`广播失败：HTTP ${response.status}`);
    return await response.text();
  },

  async pushTransactions(txHexes: string[]): Promise<unknown> {
    const response = await fetch(`${CONFIG.ORD_API_URL}/pushtx`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        maxrate: 50_000,
        maxburn: 1,
        txs: txHexes,
      }),
    });
    if (!response.ok) {
      throw new Error(await response.text());
    }
    return response.json();
  },
};
