import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
// Police Inter (variable, auto-hébergée : servie avec l'application, sans CDN tiers).
import "@fontsource-variable/inter/wght.css";
import "./styles/index.css";

const container = document.getElementById("root");
if (!container) throw new Error("Élément #root introuvable dans index.html.");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
