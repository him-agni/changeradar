import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import App from './App';
import GraphModal, { asGraphModalContext } from './GraphModal';
import './styles.css';

// Load Atlassian design tokens so colours follow the user's light or dark theme.
view.theme.enable().catch(() => undefined);

const root = createRoot(document.getElementById('root')!);

// The same resource serves the issue panel and the full-screen graph modal; the modal's context says which.
view
  .getContext()
  .then((ctx) => (ctx.extension as { modal?: unknown }).modal)
  .catch(() => undefined)
  .then((modal) => root.render(<StrictMode>{modal ? <GraphModal context={asGraphModalContext(modal)} /> : <App />}</StrictMode>));
