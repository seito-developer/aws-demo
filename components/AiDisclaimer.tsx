// Always shown on Chat_Page (Requirement 6.5).
export const AI_DISCLAIMER_TEXT = "回答は AI が生成したものです。誤りを含む可能性があります。";

export function AiDisclaimer() {
  return <p className="ai-disclaimer">{AI_DISCLAIMER_TEXT}</p>;
}
