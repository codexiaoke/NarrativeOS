import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@narrativeos/ui/dsh.css';

import { App } from './app';
import './styles.css';

const rootElement = document.querySelector('#root');

if (rootElement === null) {
  throw new Error('Renderer root element is missing.');
}

document.body.setAttribute('data-ds-dark-theme', '');

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
