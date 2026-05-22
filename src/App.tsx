import React, { useCallback, useState } from 'react';
import AlertBox from './components/AlertBox';
import AppFooter from './components/Footer';
import AppHeader from './components/Header';
import HistoryPage from './components/HistoryPage';
import PendingPage from './components/PendingPage';
import SnipeForm from './components/SnipeForm';
import ToolsPage from './components/ToolsPage';
import WalletConnect from './components/WalletConnect';
import { loadWalletProfile } from './services/wallet';
import type { WalletRuntime } from './types';

const App: React.FC = () => {
  const [wallet, setWallet] = useState<WalletRuntime | null>(() => loadWalletProfile());
  const route = window.location.pathname;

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
        {route.startsWith('/tools') ? (
          <ToolsPage />
        ) : route.startsWith('/mempool') ? (
          <PendingPage wallet={wallet} />
        ) : route.startsWith('/history') ? (
          <HistoryPage wallet={wallet} />
        ) : (
          <SnipeForm wallet={wallet} />
        )}
      </main>
      <AppFooter />
      <AlertBox />
    </div>
  );
};

export default App;
