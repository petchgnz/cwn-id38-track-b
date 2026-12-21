/** ShopSnap · แปลงคำตอบโมเดลเป็น answer (DESIGN 2.4) · ตัวจริงอยู่ใน lib/rules.ts ที่เดียว */
export {
  parseModelOutput,
  parseModelOutputDetailed,
  parseAnswer,
  parseCompletion,
  codePointLength,
  type Answer,
  type ParsedOutput,
  type TokenLogprob,
  type LogprobsInput,
} from "./rules";
