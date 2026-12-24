import "@fontsource-variable/inter-tight/wght.css";
import "./styles.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { queryClient } from "./api";
import { CrashScreen } from "./CrashScreen";

const root = document.getElementById("root");
if (!root) throw new Error("The page is missing its root element.");
createRoot(root).render(
  <StrictMode>
    <CrashScreen>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </CrashScreen>
  </StrictMode>,
);
