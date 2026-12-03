import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './themes/index.css';
import App from './App';
import { registerWorker } from './lib/push';

registerWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
