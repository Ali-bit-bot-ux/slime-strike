const SOURCE = 'setInterval(() => postMessage(0), 16)'

/**
 * Такты, которые идут и в свёрнутой вкладке. Обычные таймеры браузер там замедляет до одного
 * в секунду, и матч у гостей замирал бы, стоит создателю переключиться на чат.
 */
export const startTicker = (tick: () => void): void => {
  try {
    const url = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }))
    const worker = new Worker(url)
    worker.onmessage = tick
    worker.onerror = () => window.setInterval(tick, 16)
  } catch {
    window.setInterval(tick, 16)
  }
}
