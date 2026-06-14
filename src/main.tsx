import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

Object.assign(document.documentElement.style, {
  height: '100%',
  overflow: 'hidden',
});

Object.assign(document.body.style, {
  margin: '0',
  height: '100%',
  overflow: 'hidden',
  background: '#111',
});

Object.assign(rootElement.style, {
  height: '100%',
  overflow: 'hidden',
});

createRoot(rootElement).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
