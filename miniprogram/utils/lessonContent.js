const combineContentAndMastery = (taughtContent, masterySummary) => {
  const taught = String(taughtContent || "").trim();
  const mastery = String(masterySummary || "").trim();
  if (taught && mastery && taught !== mastery) return `${taught}\n${mastery}`;
  return taught || mastery;
};

module.exports = {
  combineContentAndMastery,
};
