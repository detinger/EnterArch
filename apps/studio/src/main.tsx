import './settings-migration.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import '@hexarch/ui/styles.css';
import './shell/shell.css';
import './pages/pages.css';
import { useStudio } from './state/store.ts';

void useStudio.getState().init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
