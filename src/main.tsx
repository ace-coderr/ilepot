import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router';
import { DataStatus } from './web/DataStatus';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <Routes>
        <Route path="*" element={<DataStatus />} />
      </Routes>
    </HashRouter>
  </StrictMode>,
);
