import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 읽어 주기 단추 하나의 상태(#1179 DEF-11). 읽는 중에 같은 글을 다시 누르면 멈추고, 멈춘 뒤 누르면 처음부터 읽는다.
 * 다른 글을 누르면 읽던 것을 끊고 그 글을 읽는다. 화면을 떠나면 읽기를 멈춘다.
 * cancel()로 끊긴 앞 음성의 끝·오류 알림은 늦게 오므로, 지금 읽는 음성의 알림만 상태를 바꾼다.
 */
export function useSpeech() {
  const [speaking, setSpeaking] = useState<string | null>(null)
  const current = useRef<SpeechSynthesisUtterance | null>(null)
  useEffect(
    () => () => {
      current.current = null
      window.speechSynthesis?.cancel()
    },
    [],
  )
  const stop = useCallback(() => {
    current.current = null
    window.speechSynthesis?.cancel()
    setSpeaking(null)
  }, [])
  /** 읽기를 시작하거나 멈춘다. 이 브라우저에 읽어 주기가 없으면 false */
  const toggle = useCallback(
    (text: string) => {
      const synth = window.speechSynthesis
      if (!synth) return false
      if (speaking === text) {
        stop()
        return true
      }
      synth.cancel()
      const voice = new SpeechSynthesisUtterance(text)
      voice.lang = 'ko-KR'
      const done = () => {
        if (current.current !== voice) return
        current.current = null
        setSpeaking(null)
      }
      voice.onend = done
      voice.onerror = done
      current.current = voice
      setSpeaking(text)
      synth.speak(voice)
      return true
    },
    [speaking, stop],
  )
  return { speaking, toggle, stop }
}
