import { defineConfig } from 'vite';

// Dev-only page that mounts the real overlay over a fake Docs layout, so the UI can be
// checked in a normal browser tab. Not part of the extension build.
export default defineConfig({
  root: 'playground',
  server: { port: 5179, strictPort: true },
});
