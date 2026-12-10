// npx tsx scripts/check-schoolai.ts — SchoolAI 주소 검사(시험용 반 채팅 패널)
import assert from "node:assert";
import { schoolAiUrl } from "../src/lib/sandbox";

const ok = "https://student.schoolai.com/dot/spaces/db4174dc-72df-4625-bae2-f010b26d2f72/chats/5e622a51-5bd1-4063-b364-138ffe34f6ee";
assert.equal(schoolAiUrl(`  ${ok} `), ok);
assert.ok(schoolAiUrl("https://schoolai.com/x"));
for (const bad of ["http://student.schoolai.com/x", "https://schoolai.com.evil.io/x", "https://evilschoolai.com/", "javascript:alert(1)", "https://u:p@student.schoolai.com/", "student.schoolai.com", ""])
  assert.equal(schoolAiUrl(bad), null, bad);
console.log("schoolAiUrl ok");
