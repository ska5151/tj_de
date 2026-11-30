import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import InAppNotice from './components/InAppNotice';
import './styles.css';
import { initPwa } from './lib/pwa';
import { escapeInApp } from './lib/inapp';

escapeInApp(); // 카카오톡 등 앱 안 브라우저면 Chrome → Edge → 기본 브라우저로 넘김
initPwa();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <InAppNotice />
  </React.StrictMode>
);
