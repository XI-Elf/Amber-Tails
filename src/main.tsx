import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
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
createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
