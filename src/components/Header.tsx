import React from 'react';

const AppHeader: React.FC = () => (
  <header className="site-header">
    <article className="browser-banner" hidden>
      <div className="container">
        <small>如果钱包弹窗没有出现，请暂时关闭浏览器的强拦截功能。</small>
      </div>
    </article>
    <div className="container">
      <nav className="top-nav">
        <a className="brand" href="/">
          <img src="/favicon.svg" alt="" />
          <span>符文狙击</span>
        </a>
        <ul>
          <li>
            <a href="/mempool">待确认</a>
          </li>
          <li>
            <a href="/tools">工具</a>
          </li>
        </ul>
      </nav>
    </div>
  </header>
);

export default AppHeader;
