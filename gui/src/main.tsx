import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// Inter is the practical Windows stand-in for SF Pro (near-identical geometry,
// and freely redistributable). Real SF Pro is preferred first in the CSS font
// stack, so Apple machines still render the genuine article.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
