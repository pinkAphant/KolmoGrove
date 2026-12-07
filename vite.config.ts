import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { KOLMO_SINGLETON_DEDUPE, kolmoMcpBridgePlugin } from "@pinkaphant/kolmo/vite";

/** Bridges `@khr3/body@0.2.1` HeldItem React imports to `@khr3/core@0.3.2` modular `@khr3/core/react`. */
function khrBodyCoreReactShim(): Plugin {
  return {
    name: "khr-body-core-react-shim",
    transform(code, id) {
      if (!id.includes("@khr3/body/dist/HeldItem.js")) return null;
      return code.replace(
        /import\s*\{\s*JointRegistryContext,\s*KhrCollider,\s*KhrValidationError,\s*claimBundleMount,\s*releaseBundleMount,?\s*\}\s*from\s*["']@khr3\/core["'];/,
        'import { JointRegistryContext, KhrCollider } from "@khr3/core/react";\nimport { KhrValidationError, claimBundleMount, releaseBundleMount } from "@khr3/core";',
      );
    },
  };
}

export default defineConfig({
  plugins: [khrBodyCoreReactShim(), react(), kolmoMcpBridgePlugin()],
  resolve: {
    dedupe: KOLMO_SINGLETON_DEDUPE,
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/parties": {
        target: "ws://127.0.0.1:8787",
        ws: true,
      },
    },
  },
});
