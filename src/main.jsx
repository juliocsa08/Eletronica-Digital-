import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';

// Pasta style separada e organizada
import './styles/variables.css';
import './styles/global.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/login.css';
import './styles/dashboard.css';
import './styles/forms.css';
import './styles/tables.css';
import './styles/details.css';
import './styles/financial.css';
import './styles/settings.css';
import './styles/tracking.css';
import './styles/print.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
