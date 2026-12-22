type ScoredItem = { total_score: number | string | null };

const generatedRemarks = [
  { minimum: 80, text: "Excellent performance. Keep up the outstanding work." },
  { minimum: 68, text: "Very good performance. Keep working hard to reach your full potential." },
  { minimum: 54, text: "Good progress. Continue practising to strengthen your understanding." },
  { minimum: 40, text: "You are making progress. More effort and regular practice will help you improve." },
  { minimum: 0, text: "You need to work harder and seek support to improve your performance." },
];

export function reportAverage(items: ScoredItem[]): number | null {
  const scores = items
    .map((item) => (item.total_score == null ? null : Number(item.total_score)))
    .filter((score): score is number => score !== null && Number.isFinite(score));
  return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
}

export function headteacherRemarkForAverage(average: number | null): string {
  if (average === null || !Number.isFinite(average)) return "";
  return generatedRemarks.find((remark) => average >= remark.minimum)?.text ?? "";
}

export function isGeneratedHeadteacherRemark(remark: string): boolean {
  return generatedRemarks.some((generated) => generated.text === remark);
}
