import type { WalletAddress, WalletProfile, WalletProviderId, WalletRuntime } from '../types';

const STORAGE_KEY = 'walletProfileMainnet';

export const inferAddressType = (address: string) => {
  if (address.startsWith('bc1p')) return 'p2tr';
  if (address.startsWith('bc1q')) return 'p2wpkh';
  if (address.startsWith('3')) return 'p2sh';
  if (address.startsWith('1')) return 'p2pkh';
  return 'unknown';
};

export const normalizePublicKey = (address: string, publicKey: string) => {
  if (address.startsWith('bc1p') && publicKey.length === 66) return publicKey.slice(2);
  return publicKey;
};

export const buildWalletRuntime = (profile: WalletProfile): WalletRuntime => {
  const paymentAddress =
    profile.addresses.find((address) => address.purpose === 'payment') ?? profile.addresses[0];
  const ordinalAddress =
    profile.addresses.find((address) => address.purpose === 'ordinals') ?? profile.addresses[0];

  if (!paymentAddress || !ordinalAddress) {
    throw new Error('钱包没有返回可用的比特币地址。');
  }

  return {
    profile,
    paymentAddress,
    ordinalAddress,
  };
};

export const saveWalletProfile = (profile: WalletProfile) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  localStorage.setItem('provider', profile.provider);
  localStorage.setItem('walletAddress', profile.addresses[0]?.address ?? '');
  localStorage.setItem('walletAddressesMainnet', JSON.stringify(profile.addresses));
};

export const loadWalletProfile = () => {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;

  try {
    const profile = JSON.parse(raw) as WalletProfile;
    if (!profile.provider || !profile.addresses?.length) return null;
    return buildWalletRuntime(profile);
  } catch {
    return null;
  }
};

export const clearWalletProfile = () => {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem('provider');
  localStorage.removeItem('walletAddress');
  localStorage.removeItem('walletAddressesMainnet');
};

export const makeProfile = (
  provider: WalletProviderId,
  displayName: string,
  addresses: WalletAddress[]
): WalletProfile => ({
  provider,
  displayName,
  addresses: addresses.map((address) => ({
    ...address,
    type: address.type || inferAddressType(address.address),
    publicKey: normalizePublicKey(address.address, address.publicKey || ''),
  })),
});
