import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/source-serif-4";
import "./index.css";
import App from "./App";

// Polyfill de détection pour anciens Android WebView (< Chrome 84) qui ignorent flex `gap`
if (typeof document !== "undefined") {
  const flex = document.createElement("div");
  flex.style.display = "flex";
  flex.style.flexDirection = "column";
  flex.style.rowGap = "1px";
  flex.appendChild(document.createElement("div"));
  flex.appendChild(document.createElement("div"));
  document.documentElement.appendChild(flex);
  const supported = flex.scrollHeight === 1;
  flex.parentNode?.removeChild(flex);
  if (!supported) {
    document.documentElement.classList.add("no-flex-gap");
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
