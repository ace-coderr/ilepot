import { lazy, useEffect } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router';
import { LazyMotion, domAnimation } from 'motion/react';
import { DataProvider } from './data';
import { BillsProvider } from './bills';
import { MotionPrefProvider } from './motion';
import { Shell } from './Shell';
import Landing from '../pages/Landing';

const load = {
  bill: () => import('../pages/BillPage'),
  history: () => import('../pages/HistoryPage'),
  plan: () => import('../pages/PlanPage'),
  pot: () => import('../pages/PotPage'),
  exit: () => import('../pages/ExitPage'),
  method: () => import('../pages/MethodPage'),
  notFound: () => import('../pages/NotFound'),
};
const BillPage = lazy(load.bill);
const HistoryPage = lazy(load.history);
const PlanPage = lazy(load.plan);
const PotPage = lazy(load.pot);
const ExitPage = lazy(load.exit);
const MethodPage = lazy(load.method);
const NotFound = lazy(load.notFound);

/**
 * Once the first page is up and the browser is idle, fetch the other route
 * chunks and the landing visuals, so later clicks never wait on a skeleton.
 * Failures are ignored here; a route that still fails shows its own reload card.
 */
function usePrefetch() {
  useEffect(() => {
    const run = () => {
      const all: Array<() => Promise<unknown>> = [
        ...Object.values(load),
        () => import('../visuals/ExampleDashboard'),
        () => import('../visuals/ExitHub'),
        () => import('../components/NairaPath'),
        () => import('../visuals/LandingFaq'),
        () => import('./NetworkControls'),
      ];
      void all.reduce<Promise<unknown>>((p, f) => p.then(() => f().catch(() => undefined)), Promise.resolve());
    };
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(run, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(run, 2500);
    return () => clearTimeout(t);
  }, []);
}

const TITLES: Record<string, string> = {
  '/': 'IléPot · Naira bill planner',
  '/bill': 'Your bill · IléPot',
  '/history': 'NGN price history · IléPot',
  '/plan': 'Your plan · IléPot',
  '/pot': 'Your pots · IléPot',
  '/exit': 'Exit to naira · IléPot',
  '/method': 'Method and limits · IléPot',
};

function AppRoutes() {
  const location = useLocation();
  usePrefetch();
  useEffect(() => {
    document.title = TITLES[location.pathname] ?? 'Page not found · IléPot';
  }, [location.pathname]);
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
