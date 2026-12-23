const cleanWordDisplayLabel = (value) => String(value || "")
  .trim()
  .replace(/^\d+\s*·\s*(?=[A-Za-z])/, "")
  .trim();

module.exports = {
  cleanWordDisplayLabel,
};
