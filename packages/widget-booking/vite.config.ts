import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/embed.ts',
      name: 'FlowForgeBookingWidget',
      formats: ['iife'],
      fileName: () => 'widget-booking.js',
    },
    outDir: 'dist',
    emptyOutDir: true,
  },
});
