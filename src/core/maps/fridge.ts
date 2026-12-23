import type { MapPlan } from './build'
import { box, ramp } from './build'

const HZ = 10
const FIRST = 2.7
const SECOND = 5.3
const BOARD = 0.3

/**
 * «Холодильник»: длинный проход между двумя стеллажами в три этажа.
 * Дальние прострелы для снайперки, под полками можно обойти незаметно.
 */
export const FRIDGE: MapPlan = {
  id: 'fridge',
  halfX: 24,
  halfZ: HZ,
  floor: 'frost',
  wall: 'frost',
  wallHeight: 8,
  throne: { halfX: 5, halfZ: 3.4, crown: 5.2 },
  // Кусок масла посреди прохода.
  center: [box([-1.1, 1.1], [0, 1.15], [-0.8, 0.8], 'cheese')],
  half: [
    // Первая полка вдоль борта, с одной стороны подъём, с другой ступени.
    box([-14, 14], [FIRST - BOARD, FIRST], [-HZ, -5.6], 'glass', true),
    ramp([-20.4, -14], [0, FIRST], [-HZ, -7.4], 'x+', 'board'),
    box([-15.8, -14], [0, 1.8], [6.4, HZ], 'cheese', true),
    box([-17.6, -15.8], [0, 0.9], [6.4, HZ], 'cheese', true),
    // Вторая полка и подъём к ней по первой.
    box([-6, 7], [SECOND - BOARD, SECOND], [-HZ, -7], 'glass', true),
    ramp([-12, -6], [FIRST, SECOND], [-HZ, -8], 'x+', 'board'),
    // Мостик между стеллажами.
    box([-10.4, -8.4], [FIRST - BOARD, FIRST], [-5.6, 5.6], 'glass', true),
    // Опоры полок: за ними можно спрятаться внизу.
    box([-4.6, -3.4], [0, FIRST - BOARD], [-7, -5.8], 'choco'),
    box([6.4, 7.6], [0, FIRST - BOARD], [-7, -5.8], 'choco'),
    // Укрытия в проходе: сыр, пачка масла и пакет, который закрывает базу от прострела.
    box([-13.6, -11.6], [0, 1.4], [-3.4, -1], 'cheese'),
    box([-7.4, -6], [0, 1.2], [1.2, 3.4], 'cookie'),
    box([-17.2, -15.8], [0, 4.2], [0.8, 3], 'sugar'),
    // Укрытия на полках.
    box([-1.4, 0.2], [FIRST, FIRST + 1.05], [-6.6, -5.8], 'cookie'),
    box([10, 11], [FIRST, FIRST + 1.05], [-7.2, -5.8], 'cheese'),
    box([1.4, 2.4], [SECOND, SECOND + 1.05], [-8, -7], 'sugar'),
    // Щит перед базой.
    box([-20, -19.2], [0, 2.4], [-4.2, 4.2], 'choco'),
  ],
  base: { x: -22, z: [0, -3.6, 3.6] },
}
