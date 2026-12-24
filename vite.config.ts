import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Относительные пути: сборка работает из любой подпапки (GitHub Pages, itch.io).
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Запас на занятый компьютер: сами проверки идут доли секунды.
    testTimeout: 180_000,
    coverage: {
      provider: 'v8',
      include: ['src/core/**', 'src/net/**'],
      exclude: ['src/net/peerTransport.ts'],
      thresholds: { lines: 80, functions: 80, statements: 80 },
    },
  },
})
