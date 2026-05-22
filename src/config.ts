export const CONFIG = {
  // API Endpoints (using our proxy server)
  API_BASE_URL: '/api',
  MEMPOOL_API_PREFIX: '/api/mempool',
  ORD_API_URL: '/api/ord',
  MAGIC_EDEN_API_URL: '/api/magiceden',
  HOT_MINTS_API_URL: '/api/hot-mints',
  HOLDER_CREDITS_API_URL: '/api/holder-credits',
  PRICES_API_URL: '/api/prices',
  FEES_API_URL: '/api/fees',
  EXPLORER_TX_URL: 'https://mempool.space/tx',
  MAGIC_EDEN_ITEM_URL: 'https://magiceden.io/ordinals/item-details',
  MAGIC_EDEN_RUNE_URL: 'https://magiceden.io/runes',

  // BTC Network
  NETWORK: 'mainnet' as const,

  // Constants
  MIN_RUNE_LENGTH: 9,
  TAPROOT_DUST_LIMIT: 330,
  PADDING: 546,
  MIN_BUMP_UTXO_SIZE: 600,
  MAX_BUMP_UTXO_SIZE: 1200,
  BASE_TX_VSIZE: 10.5,
  UNCOMMON_GOODS_OP_RETURN: '6a5d0414011400',
  UNCOMMON_GOODS_MINT_FEE_RATE: 6,
  MAGIC_EDEN_FEE_ADDRESS: 'bc1qcq2uv5nk6hec6kvag3wyevp6574qmsm9scjxc2',
  MAGIC_POOL_FEE_ADDRESS: 'bc1qxma2dwmutht4vxyl6u395slew5ectfpn35ug9l',
  LEGACY_SERVICE_FEE_ADDRESSES: ['bc1qp8750dxutayx2883neunztwkq50nrvjvhcp65v'],

  // Service fees are intentionally disabled for this build.
  SERVICE_FEE_SATS: 0,
  SERVICE_FEE_PERCENT: 0,

  // Formatters
  NUMBER_FORMATTER: new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  }),
  CURRENCY_FORMATTER: new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }),
  UNIT_CURRENCY_FORMATTER: new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  }),
};
