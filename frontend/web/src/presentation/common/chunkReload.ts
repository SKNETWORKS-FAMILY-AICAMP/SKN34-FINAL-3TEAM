// 배포로 옛 화면 파일이 사라지면 동적 import가 실패한다. 새 index.html을 받도록 한 번만 새로고침하고,
// 그래도 실패하면 오류 화면으로 넘긴다(무한 새로고침 방지).
export const CHUNK_RELOAD_KEY = 'sagomungchi:chunk-reload'

type ReloadStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export async function loadWithReloadOnce<T>(
  load: () => Promise<T>,
  storage: ReloadStorage | null = sessionStorageOrNull(),
  reload: () => void = () => window.location.reload(),
): Promise<T> {
  try {
    const loaded = await load()
    storage?.removeItem(CHUNK_RELOAD_KEY)
    return loaded
  } catch (error) {
    if (!storage || storage.getItem(CHUNK_RELOAD_KEY)) throw error
    storage.setItem(CHUNK_RELOAD_KEY, '1')
    reload()
    // 새로고침 중에는 오류 화면을 잠깐이라도 그리지 않는다.
    return new Promise<T>(() => {})
  }
}

function sessionStorageOrNull(): ReloadStorage | null {
  try { return window.sessionStorage } catch { return null }
}
