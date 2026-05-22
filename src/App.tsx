import React, { useCallback, useState } from 'react';
import AlertBox from './components/AlertBox';
import AppFooter from './components/Footer';
import AppHeader from './components/Header';
import SnipeForm from './components/SnipeForm';
import WalletConnect from './components/WalletConnect';
import { loadWalletProfile } from './services/wallet';
import type { WalletRuntime } from './types';

const App: React.FC = () => {
  const [wallet, setWallet] = useState<WalletRuntime | null>(() => loadWalletProfile());

  const handleWalletConnected = useCallback((runtime: WalletRuntime) => {
    setWallet(runtime);
    window.dispatchEvent(new CustomEvent('wallet:connected', { detail: runtime }));
  }, []);

  const handleWalletDisconnected = useCallback(() => {
    setWallet(null);
    window.dispatchEvent(new CustomEvent('wallet:disconnected'));
  }, []);

  return (
    <div className="app-shell">
      <AppHeader />
      <main className="container app-main">
        <section className="wallet-section">
          <WalletConnect
            wallet={wallet}
            onWalletConnected={handleWalletConnected}
            onWalletDisconnected={handleWalletDisconnected}
          />
        </section>
        <SnipeForm wallet={wallet} />
      </main>
      <AppFooter />
      <AlertBox />
    </div>
  );
};

export default App;
