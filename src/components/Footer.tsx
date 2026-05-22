import React from 'react';

const AppFooter: React.FC = () => (
  <footer className="site-footer">
    <div className="container footer-nav">
      <div className="social-links">
        <a href="https://twitter.com/TheWizardsOfOrd" target="_blank" rel="noreferrer" aria-label="X">
          <svg aria-hidden="true">
            <use href="/icons.svg#x-icon" />
          </svg>
        </a>
        <a href="https://discord.gg/TheWizardsOfOrd" target="_blank" rel="noreferrer" aria-label="Discord">
          <svg aria-hidden="true">
            <use href="/icons.svg#discord-icon" />
          </svg>
        </a>
      </div>
      <span>
        由 <a href="https://twitter.com/TheWizardsOfOrd" target="_blank" rel="noreferrer">Ord 巫师</a> 提供支持
      </span>
    </div>
  </footer>
);

export default AppFooter;
