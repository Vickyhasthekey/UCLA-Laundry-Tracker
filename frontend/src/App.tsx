import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { apiMode } from './api';
import { DoneWatcher } from './components/DoneWatcher';
import { TabBar } from './components/TabBar';
import { ToastProvider } from './components/ui';
import { useSky } from './lib/sky';
import { AccountScreen } from './screens/Account';
import { MachineScreen } from './screens/Machine';
import { MyLoadsScreen } from './screens/MyLoads';
import { PicksScreen } from './screens/Picks';
import { ReportScreen } from './screens/Report';
import { HomeRoom, OtherRoom } from './screens/Room';
import { SetHomeScreen } from './screens/SetHome';
import { TimerScreen } from './screens/Timer';
import { TipsScreen } from './screens/Tips';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Shell() {
  useSky();
  const { pathname } = useLocation();
  const showTabs = pathname !== '/welcome';
  return (
    <div className="app">
      <div className="sky" aria-hidden="true">
        <span className="sky__drum" />
        <span className="sky__stars" />
      </div>
      {apiMode !== 'v2' && <div className="mockflag">{apiMode === 'mock' ? 'Fake data' : 'Demo API'}</div>}
      <main className="app__main">
        <Routes>
          <Route path="/" element={<HomeRoom />} />
          <Route path="/welcome" element={<SetHomeScreen />} />
          <Route path="/rooms/:roomId" element={<OtherRoom />} />
          <Route path="/picks" element={<PicksScreen />} />
          <Route path="/m/:machineId" element={<MachineScreen />} />
          <Route path="/m/:machineId/report" element={<ReportScreen />} />
          <Route path="/m/:machineId/tips" element={<TipsScreen />} />
          <Route path="/loads" element={<MyLoadsScreen />} />
          <Route path="/loads/:loadId" element={<TimerScreen />} />
          <Route path="/account" element={<AccountScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {showTabs && <TabBar />}
      <DoneWatcher />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <ScrollToTop />
        <Shell />
      </ToastProvider>
    </BrowserRouter>
  );
}
