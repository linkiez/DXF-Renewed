import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'expect'

interface Manifest {
  main: string
  types: string
  files: string[]
  exports: Record<string, Record<string, string>>
}

const manifest = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as Manifest
const entries = [manifest.main, manifest.types, ...Object.values(manifest.exports).flatMap((target) => Object.values(target))]

describe('package entries', () => {
  it('declares only paths inside the published folders', () => {
    const outside = entries.filter((entry) => !manifest.files.includes(entry.split('/')[1]))

    expect(outside).toEqual([])
  })

  it('points at files that exist once the library is built', () => {
    if (!existsSync(join(process.cwd(), 'lib'))) return
    const missing = entries.filter((entry) => !existsSync(join(process.cwd(), entry)))

    expect(missing).toEqual([])
  })
})
