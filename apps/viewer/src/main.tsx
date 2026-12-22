import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { VIEWER_STYLES } from "./styles";

if (!document.getElementById("trail-viewer-styles")) {
  const style = document.createElement("style");
  style.id = "trail-viewer-styles";
  style.textContent = VIEWER_STYLES;
  document.head.appendChild(style);
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
