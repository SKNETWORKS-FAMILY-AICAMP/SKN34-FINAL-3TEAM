import faceCat from '../../../assets/theme-faces/face_cat.png'
import faceOwl from '../../../assets/theme-faces/face_owl.png'
import faceRab from '../../../assets/theme-faces/face_rab.png'
import faceSq from '../../../assets/theme-faces/face_sq.png'

/**
 * 단서 모음 후보 얼굴(#1110 clues): 후보 이름 → 얼굴 그림.
 * 목업 테마 시연용. 실제 테마는 테마 생성 파이프라인에 후보 그림 필드가 생기면 교체.
 * 표에 없는 이름은 null(화면은 이름 첫 글자 동그라미). domain·data·API 응답 모양은 바꾸지 않는다.
 */
const FACES: Record<string, string> = {
  '다람쥐 우체부': faceSq,
  '고양이 빵집 주인': faceCat,
  '부엉이 선생님': faceOwl,
  '토끼 정원사': faceRab,
}
export const candidateFace = (name: string): string | null => FACES[name] ?? null
/** 이름 첫 낱말(요일별 단서 아래 "다람쥐 아니었어" 알약) */
export const shortName = (name: string) => name.trim().split(/\s+/)[0] ?? name
