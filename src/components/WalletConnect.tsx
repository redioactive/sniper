import React, { useCallback, useState } from 'react';
import { message } from 'antd';
import {
  CheckCircleOutlined,
  CloseOutlined,
  DisconnectOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import {
  buildWalletRuntime,
  clearWalletProfile,
  inferAddressType,
  makeProfile,
  saveWalletProfile,
} from '../services/wallet';
import type { UnisatProvider, WalletAddress, WalletProviderId, WalletRuntime } from '../types';

interface WalletConnectProps {
  wallet: WalletRuntime | null;
  onWalletConnected: (wallet: WalletRuntime) => void;
  onWalletDisconnected: () => void;
}

interface WalletOption {
  id: WalletProviderId;
  name: string;
  description: string;
  detect: () => unknown;
}

interface TokenProvider {
  connect: (request: string) => Promise<TokenProviderResponse>;
}

interface TokenProviderAddress {
  address: string;
  publicKey?: string;
  purpose?: string;
  addressType?: string;
}

interface TokenProviderResponse {
  addresses?: TokenProviderAddress[];
  result?: {
    addresses?: TokenProviderAddress[];
  };
}

const NETWORK = { type: 'Mainnet' };

const walletOptions: WalletOption[] = [
  {
    id: 'xverse',
    name: 'Xverse',
    description: 'Xverse 比特币钱包',
    detect: () => window.XverseProviders?.BitcoinProvider ?? window.BitcoinProvider,
  },
  {
    id: 'unisat',
    name: 'Unisat',
    description: 'Unisat 浏览器插件',
    detect: () => window.unisat,
  },
  {
    id: 'magiceden',
    name: 'Magic Eden',
    description: 'Magic Eden 钱包',
    detect: () => window.magicEden?.bitcoin,
  },
  {
    id: 'oyl',
    name: 'Oyl',
    description: 'Oyl 钱包',
    detect: () => window.oyl,
  },
];

const isTokenProvider = (provider: unknown): provider is TokenProvider =>
  typeof (provider as { connect?: unknown })?.connect === 'function';

const encodeBase64Url = (value: unknown) => {
  const text = JSON.stringify(value);
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const createUnsecuredToken = (payload: unknown) =>
  `${encodeBase64Url({ typ: 'JWT', alg: 'none' })}.${encodeBase64Url(payload)}.`;

const connectProvider = async (provider: TokenProvider, messageText: string) => {
  const token = createUnsecuredToken({
    purposes: ['payment', 'ordinals'],
    message: messageText,
    network: NETWORK,
  });
  const response = await provider.connect(token);
  return response.addresses ?? response.result?.addresses ?? [];
};

const normalizeAddresses = (addresses: TokenProviderAddress[]): WalletAddress[] =>
  addresses.map((address) => ({
    purpose: address.purpose === 'ordinals' ? 'ordinals' : 'payment',
    type: address.addressType || inferAddressType(address.address),
    address: address.address,
    publicKey: address.publicKey || '',
  }));

const WalletConnect: React.FC<WalletConnectProps> = ({
  wallet,
  onWalletConnected,
  onWalletDisconnected,
}) => {
  const [showModal, setShowModal] = useState(false);
  const [connecting, setConnecting] = useState<WalletProviderId | null>(null);

  const finishConnection = useCallback(
    (provider: WalletProviderId, displayName: string, addresses: WalletAddress[]) => {
      const profile = makeProfile(provider, displayName, addresses);
      const runtime = buildWalletRuntime(profile);
      saveWalletProfile(profile);
      onWalletConnected(runtime);
      setShowModal(false);
      message.success(`已连接 ${displayName}: ${runtime.ordinalAddress.address.slice(0, 8)}...`);
    },
    [onWalletConnected]
  );

  const connectUnisat = useCallback(async () => {
    const unisat = window.unisat as UnisatProvider | undefined;
    if (!unisat) throw new Error('未检测到 Unisat 钱包。');
    const accounts = await unisat.requestAccounts();
    const address = accounts[0];
    if (!address) throw new Error('Unisat 没有返回可用账户。');
    const publicKey = await unisat.getPublicKey();
    const walletAddress: WalletAddress = {
      purpose: 'payment',
      type: inferAddressType(address),
      address,
      publicKey,
    };
    finishConnection('unisat', 'Unisat', [{ ...walletAddress }, { ...walletAddress, purpose: 'ordinals' }]);
  }, [finishConnection]);

  const connectOyl = useCallback(async () => {
    const oyl = window.oyl;
    if (!oyl?.getAddresses) throw new Error('未检测到 Oyl 钱包。');
    const response = await oyl.getAddresses();
    finishConnection('oyl', 'Oyl', [
      {
        purpose: 'payment',
        type: 'p2wpkh',
        address: response.nativeSegwit.address,
        publicKey: response.nativeSegwit.publicKey,
      },
      {
        purpose: 'ordinals',
        type: 'p2tr',
        address: response.taproot.address,
        publicKey: response.taproot.publicKey,
      },
    ]);
  }, [finishConnection]);

  const connectTokenProvider = useCallback(
    async (providerId: Extract<WalletProviderId, 'xverse' | 'magiceden'>) => {
      const option = walletOptions.find((walletOption) => walletOption.id === providerId);
      const provider = option?.detect();
      if (!isTokenProvider(provider)) throw new Error(`未检测到 ${option?.name ?? '钱包'}。`);
      const addresses = await connectProvider(provider, '符文狙击');
      finishConnection(providerId, option?.name ?? providerId, normalizeAddresses(addresses));
    },
    [finishConnection]
  );

  const connect = useCallback(
    async (provider: WalletProviderId) => {
      setConnecting(provider);
      try {
        if (provider === 'unisat') await connectUnisat();
        if (provider === 'oyl') await connectOyl();
        if (provider === 'xverse' || provider === 'magiceden') await connectTokenProvider(provider);
      } catch (err) {
        const messageText = err instanceof Error ? err.message : '连接钱包失败。';
        message.error(messageText);
      } finally {
        setConnecting(null);
      }
    },
    [connectOyl, connectTokenProvider, connectUnisat]
  );

  const disconnect = useCallback(() => {
    clearWalletProfile();
    onWalletDisconnected();
    message.info('钱包已断开连接。');
  }, [onWalletDisconnected]);

  if (wallet) {
    return (
      <div className="wallet-connected">
        <button className="wallet-chip" type="button" title={wallet.ordinalAddress.address}>
          <CheckCircleOutlined />
          <span>{wallet.profile.displayName}</span>
          <small>{`${wallet.ordinalAddress.address.slice(0, 6)}...${wallet.ordinalAddress.address.slice(-4)}`}</small>
        </button>
        <button className="icon-button" type="button" aria-label="断开钱包" onClick={disconnect}>
          <DisconnectOutlined />
        </button>
      </div>
    );
  }

  return (
    <>
      <button className="connect-wallet-btn" type="button" onClick={() => setShowModal(true)}>
        <WalletOutlined /> 连接钱包
      </button>

      <p className="connect-note">
        <cite>
          <a href="https://www.xverse.app/runes-wallet" target="_blank" rel="noreferrer">
            Xverse
          </a>
          ,{' '}
          <a href="https://unisat.io/" target="_blank" rel="noreferrer">
            Unisat
          </a>{' '}
          和{' '}
          <a href="https://wallet.magiceden.io/" target="_blank" rel="noreferrer">
            Magic Eden
          </a>{' '}
          钱包
        </cite>
      </p>

      {showModal ? (
        <div className="modal-shell" role="presentation" onMouseDown={() => setShowModal(false)}>
          <div
            className="wallet-modal"
            role="dialog"
            aria-modal="true"
            aria-label="连接钱包"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <strong>连接钱包</strong>
              <button className="icon-button" type="button" aria-label="关闭" onClick={() => setShowModal(false)}>
                <CloseOutlined />
              </button>
            </header>
            <div className="wallet-list">
              {walletOptions.map((option) => {
                const detected = Boolean(option.detect());
                return (
                  <button
                    className="wallet-option"
                    key={option.id}
                    type="button"
                    onClick={() => connect(option.id)}
                  >
                    <span className="wallet-avatar">{option.name.slice(0, 2)}</span>
                    <span>
                      <strong>{option.name}</strong>
                      <small>{option.description}</small>
                    </span>
                    <em className={detected ? 'detected' : ''}>
                      {connecting === option.id ? '连接中...' : detected ? '已检测到' : '未安装'}
                    </em>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
};

export default WalletConnect;
