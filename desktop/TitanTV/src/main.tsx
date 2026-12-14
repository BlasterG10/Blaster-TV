import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { applyUiScale } from "./lib/screenFit";

applyUiScale();
// Errores de JavaScript a la consola con una etiqueta fija (en Android salen en logcat).
window.addEventListener("error", (e) => console.error("[TitanError]", e.message, e.filename, e.lineno));
window.addEventListener("unhandledrejection", (e) => console.error("[TitanError] promesa:", String(e.reason)));
window.addEventListener("resize", applyUiScale);

if (/Android/i.test(navigator.userAgent)) document.documentElement.classList.add("platform-android");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
