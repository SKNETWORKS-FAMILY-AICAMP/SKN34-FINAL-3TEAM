import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHUNK_RELOAD_KEY, loadWithReloadOnce } from '../src/presentation/common/chunkReload.ts'

function memoryStorage() {
  const map = new Map<string, string>()
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v) }, removeItem: (k: string) => { map.delete(k) }, map }
}

test('화면 파일 받기에 처음 실패하면 표시를 남기고 한 번만 새로고침한다', async () => {
  const storage = memoryStorage()
  let reloads = 0
  const pending = loadWithReloadOnce(() => Promise.reject(new Error('chunk')), storage, () => { reloads += 1 })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(reloads, 1)
  assert.equal(storage.getItem(CHUNK_RELOAD_KEY), '1')
  void pending
})

test('새로고침 뒤에도 실패하면 다시 새로고침하지 않고 오류를 넘긴다', async () => {
  const storage = memoryStorage()
  storage.setItem(CHUNK_RELOAD_KEY, '1')
  let reloads = 0
  await assert.rejects(loadWithReloadOnce(() => Promise.reject(new Error('chunk')), storage, () => { reloads += 1 }), /chunk/)
  assert.equal(reloads, 0)
})

test('받기에 성공하면 표시를 지워 다음 배포 때 다시 한 번 새로고침할 수 있다', async () => {
  const storage = memoryStorage()
  storage.setItem(CHUNK_RELOAD_KEY, '1')
  assert.equal(await loadWithReloadOnce(() => Promise.resolve('page'), storage, () => {}), 'page')
  assert.equal(storage.getItem(CHUNK_RELOAD_KEY), null)
})

test('sessionStorage를 쓸 수 없으면 새로고침하지 않고 오류를 넘긴다', async () => {
  let reloads = 0
  await assert.rejects(loadWithReloadOnce(() => Promise.reject(new Error('chunk')), null, () => { reloads += 1 }), /chunk/)
  assert.equal(reloads, 0)
})
