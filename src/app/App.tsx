import { lazy } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router';
import { LazyMotion, domAnimation } from 'motion/react';
import { DataProvider } from './data';
import { BillsProvider } from './bills';
import { MotionPrefProvider } from './motion';
import { Shell } from './Shell';
import Landing from '../pages/Landing';

const BillPage = lazy(() => import('../pages/BillPage'));
const HistoryPage = lazy(() => import('../pages/HistoryPage'));
const PlanPage = lazy(() => import('../pages/PlanPage'));
const PotPage = lazy(() => import('../pages/PotPage'));
const ExitPage = lazy(() => import('../pages/ExitPage'));
const MethodPage = lazy(() => import('../pages/MethodPage'));
const NotFound = lazy(() => import('../pages/NotFound'));

function AppRoutes() {
  const location = useLocation();
  return (
    <Shell>
      <Routes location={location}>
        <Route path="/" element={<Landing />} />
        <Route path="/bill" element={<BillPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/plan" element={<PlanPage />} />
        <Route path="/pot" element={<PotPage />} />
        <Route path="/exit" element={<ExitPage />} />
        <Route path="/method" element={<MethodPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Shell>
  );
}

export function App() {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionPrefProvider>
        <DataProvider>
          <BillsProvider>
            <HashRouter>
              <AppRoutes />
            </HashRouter>
          </BillsProvider>
        </DataProvider>
      </MotionPrefProvider>
    </LazyMotion>
  );
}
