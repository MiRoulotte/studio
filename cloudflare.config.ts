import { defineConfig } from "cf/config";

export default defineConfig(({ mode }) => {
    const isDev = mode === "development";

    return {
        worker: {
            name: "mi-roulotte-studio",
            compatibilityDate: "2026-12-01",
            assets: {
                notFoundHandling: "single-page-application"
            },
            domains: isDev ? undefined : ["studio.miroulotte.es"]
        }
    };
});
