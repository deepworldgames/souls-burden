import { defineConfig } from "vite";

export default defineConfig(({ mode }) => {
  const isProd = mode === "production";

  return {
    base: "/souls-burden/",
    server: {
      host: true,
      port: 5173,
      strictPort: false,
    },
    preview: {
      host: true,
      port: 4173,
    },
    build: {
      target: "es2022",
      outDir: "dist",
      assetsDir: "assets",
      emptyOutDir: true,
      sourcemap: isProd ? "hidden" : true,
      manifest: true,
      cssCodeSplit: true,
      assetsInlineLimit: 4096,
      reportCompressedSize: true,
      chunkSizeWarningLimit: 2400,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: "babylon-vendor",
                test: /[\\/]node_modules[\\/]@babylonjs[\\/]/,
              },
              {
                name: "rapier-vendor",
                test: /[\\/]node_modules[\\/]@dimforge[\\/]/,
              },
            ],
          },
        },
      },
    },
  };
});
