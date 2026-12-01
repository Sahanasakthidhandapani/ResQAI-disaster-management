import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Tier 1 Google Maps Platform Quota & Auth Failure Defense
declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

const triggerGmpQuotaEvent = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

window.gm_authFailure = () => {
  triggerGmpQuotaEvent();
};

const originalConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const joined = args
    .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : String(a)))
    .join(' ');
  if (
    joined.includes('OverQuotaMapError') ||
    joined.includes('QuotaExceededError') ||
    joined.includes('OVER_QUERY_LIMIT') ||
    joined.includes('RESOURCE_EXHAUSTED')
  ) {
    triggerGmpQuotaEvent();
  }
  originalConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(<App />);
