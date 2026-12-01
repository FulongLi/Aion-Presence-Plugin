import type { EyeExpression } from "../../core/eyes/expression";
import type { FigureGesture } from "../../core/figure/motion";

/**
 * The tone of a message, as one expression and at most one gesture (v0.28) — so Aion's face and its companions answer
 * what is being said: pleased when the user is, concerned when something failed, a nod with a yes, a shake of the
 * head with a no. Like the speaking time (speech.ts), the hook reduces the text to this on the spot, by the fixed
 * rules below: no model is asked and the text itself never leaves the hook. The rules are deliberately few and plain —
 * words, emoji and punctuation in English and Chinese; a message they do not recognise has no tone, and nothing is
 * shown for it. When the host itself calls `express` during a turn, that is what is shown instead.
 */
export interface Tone { expression?: EyeExpression; gesture?: FigureGesture }
/** What may travel from the hook to the hub. */
export const TONE_EXPRESSIONS = ["happy", "laughing", "curious", "concerned", "sad", "surprised", "attentive", "wink"] as const satisfies readonly EyeExpression[];
export const TONE_GESTURES = ["nod", "shrug", "wave", "jump", "surprise"] as const satisfies readonly FigureGesture[];

/** What is said, without what is not read aloud: code, links, markup. */
const spoken = (message: string) => message.slice(0, 20_000)
  .replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/`[^`\n]*`/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/[#>*_|[\]()]+/g, " ")
  .replace(/\s+/g, " ").trim().toLowerCase();
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

const LAUGH = /哈哈|嘿嘿|笑死|好笑|\blol\b|\blmao\b|\bhaha+\b|\bhehe\b|😂|🤣|😆|😄/g;
const GLAD = /谢谢|感谢|多谢|太好了|太棒了|真棒|很好|不错|完美|厉害|好极了|漂亮|喜欢|\bthanks?\b|\bthank you\b|\bgreat\b|\bawesome\b|\bperfect\b|\bnice\b|\blove (?:it|this)\b|\bwell done\b|\bgood job\b|\bamazing\b|\bexcellent\b|🎉|👍|😊|🙏|❤|🥳/g;
const GREET = /^(?:hi|hello|hey|yo|good (?:morning|afternoon|evening)|你好|您好|嗨|哈喽|早上好|早安|下午好|晚上好|在吗)(?:$|[\s,，!！.。~～])/;
const UPSET = /不行|不对|错了|又错|还是不|失败了|坏了|没用|没反应|为什么不|怎么还|怎么又|糟糕|烦死|气死|\bwrong\b|\bbroken\b|\bnot working\b|\bdoes(?:n't| not) work\b|\bstill (?:not|broken|failing|wrong)\b|\bugh\b|\bwtf\b|\bdamn\b|😡|😠|😤|🤬/g;
const SAD = /难过|伤心|好累|累了|郁闷|沮丧|可惜|遗憾|\bsad\b|\btired\b|\bexhausted\b|\bdepress(?:ed|ing)\b|\bunfortunately\b|😢|😭|😞|😔/g;
const WOW = /真的吗|真的假的|居然|竟然|天哪|我的天|哇|\bwow\b|\bwhoa\b|\bno way\b|\breally\?|\bomg\b|😮|😲|🤯/g;
// (No \b after Chinese: JavaScript's word boundary knows only ASCII letters.)
const ASK = /[?？]\s*$|^(?:为什么|为啥|怎么|怎样|如何|什么|哪|谁|能不能|可不可以|是不是|有没有)|^(?:what|why|how|which|who|where|when|can you|could you|is it|are there|do you|does it)\b/;

const DONE = /完成|搞定|已合并|已修复|修好了|通过了|全部通过|成功|没问题了|\bdone\b|\bfixed\b|\bmerged\b|\bpass(?:ed|es|ing)\b|\bsuccess(?:ful(?:ly)?)?\b|\bworks now\b|\ball set\b|✅|🎉/g;
const FAILED = /失败|抱歉|对不起|很遗憾|无法|没能|做不到|出错|报错|\bfail(?:ed|s|ure)?\b|\bsorry\b|\bapolog(?:y|ies|ize)\b|\bcouldn'?t\b|\bunable\b|\bcannot\b|\bcan'?t\b|\berror\b|❌|⚠/g;
const YES = /^(?:yes|yep|sure|of course|certainly|absolutely|right|exactly|好的|好|可以|没问题|当然|是的|对|嗯|行)(?:$|[\s,，!！.。:：])/;
const NO = /^(?:no|nope|sorry|unfortunately|i can'?t|i cannot|抱歉|对不起|不行|不能|不可以|很遗憾|恐怕不)(?:$|[\s,，!！.。:：])/;

/** The strongest of the tones a text carries; null when none stands out. */
function strongest(scores: [EyeExpression, number][]): EyeExpression | null {
  const [name, score] = scores.reduce((best, next) => next[1] > best[1] ? next : best);
  return score > 0 ? name : null;
}

/** The tone of what the user just wrote: how Aion's face meets it before it starts to think. */
export function userTone(message: unknown): Tone | null {
  if (typeof message !== "string") return null;
  const text = spoken(message);
  if (!text) return null;
  if (GREET.test(text)) return { expression: "happy", gesture: "wave" };
  const mood = strongest([["laughing", count(text, LAUGH) * 2], ["concerned", count(text, UPSET) * 1.5], ["sad", count(text, SAD) * 1.2], ["happy", count(text, GLAD)], ["surprised", count(text, WOW)]]);
  if (mood) return mood === "happy" ? { expression: "happy", gesture: "jump" } : { expression: mood };
  return ASK.test(text) ? { expression: "curious" } : { expression: "attentive", gesture: "nod" };
}

/** The tone of the answer that was just given: what Aion's face wears while it is said. */
export function answerTone(message: unknown): Tone | null {
  if (typeof message !== "string") return null;
  const text = spoken(message);
  if (!text) return null;
  const gesture: FigureGesture | undefined = YES.test(text) ? "nod" : NO.test(text) ? "shrug" : undefined;
  const good = count(text, DONE) + count(text, GLAD), bad = count(text, FAILED) + count(text, UPSET);
  const mood = strongest([["laughing", count(text, LAUGH) * 2], ["happy", good > bad ? good : 0], ["concerned", bad > good ? bad : 0], ["sad", count(text, SAD) > bad ? count(text, SAD) : 0], ["surprised", count(text, WOW)]]);
  if (mood) return { expression: mood, ...(gesture ? { gesture } : mood === "happy" ? { gesture: "jump" } : {}) };
  if (gesture) return { expression: gesture === "nod" ? "happy" : "concerned", gesture };
  // An answer that ends by asking something looks at the user and waits.
  return /[?？]\s*$/.test(text) ? { expression: "curious" } : null;
}
