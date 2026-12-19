import sanitizeHtml from "sanitize-html";

/**
 * Sanitizes the HTML product descriptions coming from the Safka API before
 * they are rendered with dangerouslySetInnerHTML. Scripts, event handlers
 * and unsafe schemes are stripped; only trusted markup survives.
 */

const ALLOWED_TAGS = [
  "p",
  "br",
  "hr",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "div",
  "span",
  "blockquote",
  "a",
  "img",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
];

/**
 * Corrections for supplier descriptions that contradict the delivered
 * product or make absolute health claims. Applied at render and import
 * time so a Safka re-sync cannot bring the wrong text back.
 */
const DESCRIPTION_CORRECTIONS: Array<[string, string]> = [
  [
    "قاعدة خشبية قوية: مصنوعة من خشب الكونتر المتين لضمان الثبات والاستقرار أثناء الجلوس",
    "قاعدة معدنية قوية: أنابيب معدنية منحنية لضمان الثبات والاستقرار أثناء الجلوس",
  ],
  [
    "لأداء الصلاة بكل سهولة دون أي ألم أو تعب",
    "لأداء الصلاة براحة أكبر وتخفيف الضغط على الركبتين والظهر",
  ],
  [
    "لمساعدتك على أداء الصلاة بكل سهولة دون أي ألم أو تعب",
    "لمساعدتك على أداء الصلاة براحة أكبر وتخفيف الضغط على الركبتين والظهر",
  ],
];

export function sanitizeHtmlDescription(html?: string | null): string {
  if (!html) return "";
  const cleaned = sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ["href", "title", "rel"],
      img: ["src", "alt", "title"],
    },
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer" }),
    },
  });
  return DESCRIPTION_CORRECTIONS.reduce(
    (text, [wrong, right]) => text.split(wrong).join(right),
    cleaned,
  );
}