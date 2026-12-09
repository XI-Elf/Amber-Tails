import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { initMonitoring } from "./monitoring";
// self-hosted OFL fonts (Cyrillic subsets included): body, small caps labels, display titles
import "@fontsource/alegreya/400.css";
import "@fontsource/alegreya/400-italic.css";
import "@fontsource/alegreya/500.css";
import "@fontsource/alegreya/700.css";
import "@fontsource/alegreya-sc/500.css";
import "@fontsource/alegreya-sc/700.css";
import "@fontsource/oranienbaum/400.css";
import "./styles.css";
import "./parchment.css"; // unified parchment interface pass (overrides, must stay after styles.css)
import "./parchment-ui.css"; // calmer parchment UI pass (header grid, tabs, cards, lore, tables, mobile); must stay last
initMonitoring();
createRoot(document.getElementById("root")!).render(<React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>);
