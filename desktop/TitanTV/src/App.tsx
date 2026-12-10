import { useEffect } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { AppLayout } from "@/components/layout/AppLayout";
import { Player } from "@/components/media/Player";
import { GlobalDetail } from "@/components/media/DetailSheet";
import { ParentalGate } from "@/components/ParentalGate";
import { SplashIntro } from "@/components/SplashIntro";
import { UpdateNotice } from "@/components/UpdateNotice";
import { useApp } from "@/stores/app";
import { installSpatialNav } from "@/lib/spatialNav";
import { initNet } from "@/lib/net";
import HomePage from "@/pages/HomePage";
import LivePage from "@/pages/LivePage";
import VodPage from "@/pages/VodPage";
import FavoritesPage from "@/pages/FavoritesPage";
import SearchPage from "@/pages/SearchPage";
import SourcesPage from "@/pages/SourcesPage";
import SettingsPage from "@/pages/SettingsPage";

export default function App() {
  const theme = useApp((s) => s.settings.theme);
  const activeId = useApp((s) => s.activeSourceId);

  useEffect(() => installSpatialNav(), []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  useEffect(() => {
    initNet().then(() => {
      if (activeId && !useApp.getState().catalog) useApp.getState().loadCatalog();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <HashRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="live" element={<LivePage />} />
          <Route path="movies" element={<VodPage kind="movie" />} />
          <Route path="series" element={<VodPage kind="series" />} />
          <Route path="favorites" element={<FavoritesPage />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="sources" element={<SourcesPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<HomePage />} />
        </Route>
      </Routes>
      <Player />
      <GlobalDetail />
      <ParentalGate />
      <UpdateNotice />
      <SplashIntro />
      <Toaster theme={theme} position="bottom-center" richColors offset={80} />
    </HashRouter>
  );
}
