const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');
const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// Configuration matching the original CONFIG
const CONFIG = {
  mempoolAPIPrefix: 'https://mempool.ord.net',
  mempoolSpaceAPIPrefix: 'https://mempool.space/api',
  mempoolSpaceAPIProxyPrefix: 'https://memproxy.inscribe.dev/api',
  ordApiURL: 'https://node.ord.net',
  backupOrdApiURL: 'https://node.ord.net',
  magicEdenApiURL: 'https://meapi.wizards.art',
  magicEdenRuneApiURL: 'https://rune-api-cache.runeblaster.io',
  hotMintsApiURL: 'https://storage.runeblaster.io/hot_mints.json',
  holderCreditsApiURL: 'https://storage.runeblaster.io/holder_credits.json',
};

// Helper: proxy requests to avoid CORS issues
async function proxyRequest(req, res, targetUrl) {
  try {
    const response = await fetch(targetUrl, {
      method: req.method,
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'RuneBlasterClone/1.0',
      },
      ...(req.method === 'POST' ? { body: JSON.stringify(req.body) } : {}),
    });

    const contentType = response.headers.get('content-type') || '';
    const status = response.status;

    // Forward response headers
    if (contentType.includes('application/json')) {
      const data = await response.json();
      res.status(status).json(data);
    } else {
      const text = await response.text();
      res.status(status).send(text);
    }
  } catch (error) {
    console.error(`Proxy error for ${targetUrl}:`, error.message);
    res.status(502).json({ error: `Failed to proxy request: ${error.message}` });
  }
}

// Exchange rates
app.get('/api/prices', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.mempoolSpaceAPIPrefix}/v1/prices`);
});

// Fees
app.get('/api/fees', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.mempoolSpaceAPIProxyPrefix}/v1/fees/recommended`);
});

// Mempool API endpoints
app.get('/api/mempool/tx/:txid', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.mempoolAPIPrefix}/tx/${req.params.txid}`);
});

app.get('/api/mempool/tx/:txid/hex', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.mempoolAPIPrefix}/tx/${req.params.txid}/hex`);
});

app.get('/api/mempool/tx/:txid/outspend/:vout', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.mempoolAPIPrefix}/tx/${req.params.txid}/outspend/${req.params.vout}`);
});

app.get('/api/mempool/tx/:txid/outspends', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.mempoolAPIPrefix}/tx/${req.params.txid}/outspends`);
});

app.get('/api/mempool/address/:address', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.mempoolAPIPrefix}/address/${req.params.address}`);
});

app.get('/api/mempool/address/:address/utxo', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.mempoolAPIPrefix}/address/${req.params.address}/utxo`);
});

app.get('/api/mempool/address/:address/txs/mempool', async (req, res) => {
  const maxTxs = req.query.max_txs || 50;
  await proxyRequest(req, res, `${CONFIG.mempoolAPIPrefix}/address/${req.params.address}/txs/mempool?max_txs=${maxTxs}`);
});

app.get('/api/mempool/address/:address/txs/chain', async (req, res) => {
  const maxTxs = req.query.max_txs || 50;
  await proxyRequest(req, res, `${CONFIG.mempoolAPIPrefix}/address/${req.params.address}/txs/chain?max_txs=${maxTxs}`);
});

app.get('/api/mempool/address/:address/txs/chain/:afterTxid', async (req, res) => {
  const maxTxs = req.query.max_txs || 50;
  await proxyRequest(
    req,
    res,
    `${CONFIG.mempoolAPIPrefix}/address/${req.params.address}/txs/chain/${req.params.afterTxid}?max_txs=${maxTxs}`
  );
});

app.post('/api/mempool/tx', async (req, res) => {
  try {
    // In production this would broadcast to mempool.space
    // For demo, respond with a mock txid
    const txHex = req.body;
    const response = await fetch(`${CONFIG.mempoolSpaceAPIPrefix}/tx`, {
      method: 'POST',
      body: txHex,
    });
    const result = await response.text();
    res.status(response.status).send(result);
  } catch (error) {
    // Mock response for local testing
    const mockTxId = 'mock_' + Math.random().toString(36).substring(2, 10);
    res.send(mockTxId);
  }
});

// Ord API endpoints
app.get('/api/ord/rune/:runeName', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.ordApiURL}/rune/${encodeURIComponent(req.params.runeName.toUpperCase())}`);
});

app.get('/api/ord/inscription/:id', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.ordApiURL}/inscription/${req.params.id}`);
});

app.get('/api/ord/output/:txid::vout', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.ordApiURL}/output/${req.params.txid}:${req.params.vout}`);
});

app.get('/api/ord/outputs/:address', async (req, res) => {
  const filterType = req.query.type || '';
  let url = `${CONFIG.ordApiURL}/outputs/${req.params.address}`;
  if (filterType) url += `?type=${filterType}`;
  await proxyRequest(req, res, url);
});

app.get('/api/ord/tx/:txid', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.ordApiURL}/tx/${req.params.txid}`);
});

app.get('/api/ord/tx/mempool/:txid', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.ordApiURL}/tx/mempool/${req.params.txid}`);
});

app.post('/api/ord/pushtx', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.ordApiURL}/pushtx`);
});

// Magic Eden API
app.get('/api/magiceden/tokens', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.magicEdenApiURL}/tokens?${new URLSearchParams(req.query).toString()}`);
});

app.get('/api/magiceden/rune/:runeName', async (req, res) => {
  await proxyRequest(req, res, `${CONFIG.magicEdenRuneApiURL}/${req.params.runeName}`);
});

// Hot mints
app.get('/api/hot-mints', async (req, res) => {
  await proxyRequest(req, res, CONFIG.hotMintsApiURL);
});

// Holder credits
app.get('/api/holder-credits', async (req, res) => {
  await proxyRequest(req, res, CONFIG.holderCreditsApiURL);
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`Rune Blaster API server running on http://localhost:${PORT}`);
});
