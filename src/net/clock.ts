/** Оценка часов создателя по снимкам. Самый быстрый снимок считается самым точным. */
export class HostClock {
  private offset: number | null = null

  sample(hostTime: number, localTime: number): void {
    const now = hostTime - localTime
    // Вперёд подстраиваемся сразу, назад — медленно: задержавшийся пакет не дёргает картинку.
    this.offset = this.offset === null || now > this.offset ? now : this.offset + (now - this.offset) * 0.02
  }

  at(localTime: number): number {
    return localTime + (this.offset ?? 0)
  }
}
