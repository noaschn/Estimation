// vite.config.ts
import { defineConfig } from "file:///sessions/happy-nifty-ritchie/mnt/Haut%20de%20villa%20balet/estimation-web/node_modules/vite/dist/node/index.js";
import react from "file:///sessions/happy-nifty-ritchie/mnt/Haut%20de%20villa%20balet/estimation-web/node_modules/@vitejs/plugin-react/dist/index.js";
var vite_config_default = defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/extract-airdna": "http://localhost:5050",
      "/generate-description": "http://localhost:5050",
      "/geocode": "http://localhost:5050",
      "/market-research": "http://localhost:5050",
      "/recommendations": "http://localhost:5050",
      "/calculate": "http://localhost:5050"
    }
  },
  build: { outDir: "dist", emptyOutDir: false }
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcudHMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCIvc2Vzc2lvbnMvaGFwcHktbmlmdHktcml0Y2hpZS9tbnQvSGF1dCBkZSB2aWxsYSBiYWxldC9lc3RpbWF0aW9uLXdlYlwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiL3Nlc3Npb25zL2hhcHB5LW5pZnR5LXJpdGNoaWUvbW50L0hhdXQgZGUgdmlsbGEgYmFsZXQvZXN0aW1hdGlvbi13ZWIvdml0ZS5jb25maWcudHNcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfaW1wb3J0X21ldGFfdXJsID0gXCJmaWxlOi8vL3Nlc3Npb25zL2hhcHB5LW5pZnR5LXJpdGNoaWUvbW50L0hhdXQlMjBkZSUyMHZpbGxhJTIwYmFsZXQvZXN0aW1hdGlvbi13ZWIvdml0ZS5jb25maWcudHNcIjtpbXBvcnQgeyBkZWZpbmVDb25maWcgfSBmcm9tICd2aXRlJ1xuaW1wb3J0IHJlYWN0IGZyb20gJ0B2aXRlanMvcGx1Z2luLXJlYWN0J1xuXG5leHBvcnQgZGVmYXVsdCBkZWZpbmVDb25maWcoe1xuICBwbHVnaW5zOiBbcmVhY3QoKV0sXG4gIHNlcnZlcjoge1xuICAgIHBvcnQ6IDUxNzMsXG4gICAgcHJveHk6IHtcbiAgICAgICcvZXh0cmFjdC1haXJkbmEnOiAgICAnaHR0cDovL2xvY2FsaG9zdDo1MDUwJyxcbiAgICAgICcvZ2VuZXJhdGUtZGVzY3JpcHRpb24nOiAnaHR0cDovL2xvY2FsaG9zdDo1MDUwJyxcbiAgICAgICcvZ2VvY29kZSc6ICAgICAgICAgICAnaHR0cDovL2xvY2FsaG9zdDo1MDUwJyxcbiAgICAgICcvbWFya2V0LXJlc2VhcmNoJzogICAnaHR0cDovL2xvY2FsaG9zdDo1MDUwJyxcbiAgICAgICcvcmVjb21tZW5kYXRpb25zJzogICAnaHR0cDovL2xvY2FsaG9zdDo1MDUwJyxcbiAgICAgICcvY2FsY3VsYXRlJzogICAgICAgICAnaHR0cDovL2xvY2FsaG9zdDo1MDUwJyxcbiAgICB9LFxuICB9LFxuICBidWlsZDogeyBvdXREaXI6ICdkaXN0JywgZW1wdHlPdXREaXI6IGZhbHNlIH0sXG59KVxuIl0sCiAgIm1hcHBpbmdzIjogIjtBQUFvWSxTQUFTLG9CQUFvQjtBQUNqYSxPQUFPLFdBQVc7QUFFbEIsSUFBTyxzQkFBUSxhQUFhO0FBQUEsRUFDMUIsU0FBUyxDQUFDLE1BQU0sQ0FBQztBQUFBLEVBQ2pCLFFBQVE7QUFBQSxJQUNOLE1BQU07QUFBQSxJQUNOLE9BQU87QUFBQSxNQUNMLG1CQUFzQjtBQUFBLE1BQ3RCLHlCQUF5QjtBQUFBLE1BQ3pCLFlBQXNCO0FBQUEsTUFDdEIsb0JBQXNCO0FBQUEsTUFDdEIsb0JBQXNCO0FBQUEsTUFDdEIsY0FBc0I7QUFBQSxJQUN4QjtBQUFBLEVBQ0Y7QUFBQSxFQUNBLE9BQU8sRUFBRSxRQUFRLFFBQVEsYUFBYSxNQUFNO0FBQzlDLENBQUM7IiwKICAibmFtZXMiOiBbXQp9Cg==
