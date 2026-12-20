/** "Pearson Edexcel International GCSE" -> "IGCSE", "Cambridge International AS & A Level" -> "AS & A Level". */
export function qualLabel(name: string): string {
  const base = name.replace(/^(Cambridge International|Cambridge|Pearson Edexcel|Edexcel)\s+/i, "");
  if (/^International\s+GCSE$/i.test(base)) return "IGCSE";
  if (/^International Advanced Level$/i.test(base)) return "International A Level";
  return base.replace(/^International\s+/i, "Intl ");
}
