const combineContentAndMastery = (taughtContent, masterySummary) => {
  const taught = String(taughtContent || "").trim();
  const mastery = String(masterySummary || "").trim();
  if (taught && mastery && taught !== mastery) return `${taught}\n${mastery}`;
  return taught || mastery;
};

const mergeContentMasteryFormValue = (taughtContent, masterySummary) => {
  const taughtRaw = String(taughtContent || "");
  const masteryRaw = String(masterySummary || "");
  if (taughtRaw.trim() && masteryRaw.trim() && taughtRaw !== masteryRaw) {
    return `${taughtRaw.trim()}\n${masteryRaw.trim()}`;
  }
  return taughtRaw || masteryRaw;
};

module.exports = {
  combineContentAndMastery,
  mergeContentMasteryFormValue,
};
