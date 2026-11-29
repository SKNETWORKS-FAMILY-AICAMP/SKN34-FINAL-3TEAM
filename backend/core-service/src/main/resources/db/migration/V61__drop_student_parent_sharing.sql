-- #1078 학생 원문 공개 설정(V21, #206) 삭제. #1061(V60)부터 앱이 읽고 쓰지 않으며, 그 릴리스(#1089)가 prod에 반영된 뒤 지운다(docs/README.md 변경 규칙).
ALTER TABLE student DROP COLUMN parent_sharing_enabled;
