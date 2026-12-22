/* Упаковывает dist/ в release/slime-strike-itch.zip. index.html лежит в корне архива: этого требует itch.io. */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const target = join(root, 'release', 'slime-strike-itch.zip')
/** Постоянная дата (1 января 2026): одинаковая сборка даёт одинаковый архив. */
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1
const UTF8 = 0x0800

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name))
  .sort()

if (!files.includes(join(dist, 'index.html'))) throw new Error('Нет dist/index.html: сначала выполните npm run build')

const header = (signature, name, data, packed, tail) => {
  const isCentral = signature === 0x02014b50
  const h = Buffer.alloc(isCentral ? 46 : 30)
  let at = h.writeUInt32LE(signature, 0)
  if (isCentral) at = h.writeUInt16LE(20, at)
  for (const v of [20, UTF8, 8, 0, DOS_DATE]) at = h.writeUInt16LE(v, at)
  for (const v of [crc32(data), packed.length, data.length]) at = h.writeUInt32LE(v, at)
  at = h.writeUInt16LE(name.length, at)
  if (isCentral) h.writeUInt32LE(tail, 42)
  return Buffer.concat([h, name])
}

const body = []
const central = []
let offset = 0
for (const file of files) {
  const name = Buffer.from(relative(dist, file).split(sep).join('/'))
  const data = readFileSync(file)
  const packed = deflateRawSync(data, { level: 9 })
  const local = header(0x04034b50, name, data, packed)
  body.push(local, packed)
  central.push(header(0x02014b50, name, data, packed, offset))
  offset += local.length + packed.length
}
const directory = Buffer.concat(central)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0)
end.writeUInt16LE(files.length, 8)
end.writeUInt16LE(files.length, 10)
end.writeUInt32LE(directory.length, 12)
end.writeUInt32LE(offset, 16)

mkdirSync(join(root, 'release'), { recursive: true })
const zip = Buffer.concat([...body, directory, end])
writeFileSync(target, zip)
process.stdout.write(`${relative(root, target)}: файлов ${files.length}, ${(zip.length / 1024).toFixed(0)} КБ\n`)
